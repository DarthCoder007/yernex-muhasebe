import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { loginSchema, registerSchema } from "@/lib/validations/auth";
import type { SessionPayload } from "@/lib/auth/jwt";
import { z } from "zod";

function validationError(err: z.ZodError): ServiceError {
  const { fieldErrors } = z.flattenError(err);
  return new ServiceError("VALIDATION", "Lütfen formdaki hataları düzeltin.", fieldErrors as Record<string, string[]>);
}

/** Yeni kullanıcı kaydı. Oturum payload'unu döndürür; token üretimi çağıran katmandadır. */
export async function registerUser(input: unknown): Promise<SessionPayload> {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) throw validationError(parsed.error);
  const { name, email, password } = parsed.data;

  const exists = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (exists) {
    throw new ServiceError("CONFLICT", "Bu e-posta adresiyle kayıtlı bir hesap zaten var.", {
      email: ["Bu e-posta adresi kullanımda"],
    });
  }

  const user = await prisma.user.create({
    data: { name, email, passwordHash: await hashPassword(password) },
    select: { id: true, email: true, name: true },
  });
  return { sub: user.id, email: user.email, name: user.name };
}

// Kullanıcı yoksa da bcrypt karşılaştırması yaparak zamanlama farkıyla e-posta tespiti önlenir.
const DUMMY_HASH = "$2b$12$lsLQEQI8Zj0bKsmLZbUWUu0jHoVSK8czA7sXoORNElIfhzI4o0M0q";

export async function authenticateUser(input: unknown): Promise<SessionPayload> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) throw validationError(parsed.error);
  const { email, password } = parsed.data;

  const user = await prisma.user.findUnique({ where: { email } });
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) {
    throw new ServiceError("UNAUTHORIZED", "E-posta veya şifre hatalı.");
  }
  return { sub: user.id, email: user.email, name: user.name };
}

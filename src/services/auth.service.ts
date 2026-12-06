import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { changePasswordSchema, loginSchema, registerSchema } from "@/lib/validations/auth";
import type { SessionPayload } from "@/lib/auth/jwt";
import { z } from "zod";
import { DEMO_EMAIL, DEMO_LOCKED_MESSAGE, isDemoLock } from "@/lib/demo";

/**
 * .env → SUPER_ADMIN_EMAIL (virgülle birden fazla olabilir). Eşleşen kullanıcı kayıt/girişte
 * otomatik süper admin olur. Yalnızca yetki VERİR; geri almak Üstün Göz panelinden yapılır.
 */
export function isConfiguredSuperAdmin(email: string) {
  if (isDemoLock()) return false;
  const list = (process.env.SUPER_ADMIN_EMAIL ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.trim().toLowerCase());
}

function validationError(err: z.ZodError): ServiceError {
  const { fieldErrors } = z.flattenError(err);
  return new ServiceError("VALIDATION", "Lütfen formdaki hataları düzeltin.", fieldErrors as Record<string, string[]>);
}

/** Yeni kullanıcı kaydı. Oturum payload'unu döndürür; token üretimi çağıran katmandadır. */
export async function registerUser(input: unknown): Promise<SessionPayload> {
  if (isDemoLock()) throw new ServiceError("FORBIDDEN", "Demo sürümünde yeni hesap oluşturulamaz. Örnek şirket hesabıyla giriş yapın.");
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
    data: { name, email, passwordHash: await hashPassword(password), isSuperAdmin: isConfiguredSuperAdmin(email) },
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

  // Demo kilidinde yalnızca demo hesabı giriş yapabilir (diğerleri genel hata alır).
  const allowed = !isDemoLock() || email.trim().toLowerCase() === DEMO_EMAIL;
  const user = allowed ? await prisma.user.findUnique({ where: { email } }) : null;
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) {
    throw new ServiceError("UNAUTHORIZED", "E-posta veya şifre hatalı.");
  }
  // Askı durumu yalnızca doğru şifreden sonra açıklanır (hesap varlığı sızdırılmaz).
  if (!user.isActive) {
    throw new ServiceError("FORBIDDEN", "Hesabınız askıya alınmış. Lütfen sistem yöneticisiyle iletişime geçin.");
  }
  if (!user.isSuperAdmin && isConfiguredSuperAdmin(user.email)) {
    await prisma.user.update({ where: { id: user.id }, data: { isSuperAdmin: true } });
  }
  return { sub: user.id, email: user.email, name: user.name };
}

/**
 * Şifre değişimi (geçici şifre sonrası zorunlu akış dahil). passwordChangedAt güncellenir →
 * diğer cihazlardaki eski oturumlar geçersizleşir; çağıran yeni oturum başlatır.
 */
export async function changePassword(userId: string, input: unknown): Promise<SessionPayload> {
  if (isDemoLock()) throw new ServiceError("FORBIDDEN", `${DEMO_LOCKED_MESSAGE} Demo hesabının şifresi değiştirilemez.`);
  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) throw validationError(parsed.error);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) throw new ServiceError("UNAUTHORIZED", "Oturum açmanız gerekiyor.");
  if (!(await verifyPassword(parsed.data.currentPassword, user.passwordHash))) {
    throw new ServiceError("VALIDATION", "Mevcut şifre hatalı.", { currentPassword: ["Mevcut şifre hatalı"] });
  }
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(parsed.data.password), mustChangePassword: false, passwordChangedAt: new Date() },
  });
  return { sub: user.id, email: user.email, name: user.name };
}

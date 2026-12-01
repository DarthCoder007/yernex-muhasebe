import type { MemberRole } from "@prisma/client";
import { z } from "zod";
import { ServiceError } from "@/lib/errors";
import { assertMembership } from "./company.service";

/** Servis çağrısını yapan kullanıcı + aktif şirket. Web ve API katmanı bunu üretir. */
export type Actor = { userId: string; companyId: string };

const WRITE_ROLES: MemberRole[] = ["OWNER", "ADMIN", "ACCOUNTANT"];

/** Okuma: şirket üyesi olmak yeterli. Yazma: İzleyici (VIEWER) hariç tüm roller. */
export async function authorize(actor: Actor, mode: "read" | "write") {
  const member = await assertMembership(actor.userId, actor.companyId);
  if (mode === "write" && !WRITE_ROLES.includes(member.role)) {
    throw new ServiceError("FORBIDDEN", "Bu işlem için yetkiniz yok (salt okunur kullanıcı).");
  }
  return member;
}

/**
 * Zod hatalarını alan yoluna göre gruplar. İç içe alanlar noktalı yol alır:
 * `items.2.unitPrice` → ["Birim fiyat negatif olamaz"]. Kök hatalar `formErrors`'a düşer.
 */
export function issuesToFieldErrors(error: z.ZodError) {
  const fieldErrors: Record<string, string[]> = {};
  const formErrors: string[] = [];
  for (const issue of error.issues) {
    if (issue.path.length === 0) {
      formErrors.push(issue.message);
      continue;
    }
    const key = issue.path.map(String).join(".");
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return { fieldErrors, formErrors };
}

/** Zod sonucunu ServiceError'a çevirir. */
export function parseOrThrow<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const { fieldErrors, formErrors } = issuesToFieldErrors(parsed.error);
    throw new ServiceError("VALIDATION", formErrors[0] ?? "Lütfen formdaki hataları düzeltin.", fieldErrors);
  }
  return parsed.data;
}

import type { MemberRole } from "@prisma/client";
import { z } from "zod";
import { ServiceError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { assertMembership } from "./company.service";
import { isDemoLock } from "@/lib/demo";

/** Servis çağrısını yapan kullanıcı + aktif şirket. Web ve API katmanı bunu üretir. */
export type Actor = {
  userId: string;
  companyId: string;
  /**
   * Üstün Göz denetim görünümü: süper admin, üyesi olmadığı bir şirketi SALT OKUNUR inceler.
   * Yalnızca admin.service tarafından sunucuda üretilir; API/istemci girdisinden asla okunmaz.
   */
  audit?: true;
};

const WRITE_ROLES: MemberRole[] = ["OWNER", "ADMIN", "ACCOUNTANT"];

/** Okuma: şirket üyesi olmak yeterli. Yazma: İzleyici (VIEWER) hariç tüm roller. */
export async function authorize(actor: Actor, mode: "read" | "write") {
  if (actor.audit) {
    if (isDemoLock()) throw new ServiceError("FORBIDDEN", "Denetim görünümü demo sürümünde kapalıdır.");
    if (mode === "write") throw new ServiceError("FORBIDDEN", "Denetim görünümü salt okunurdur.");
    const u = await prisma.user.findUnique({ where: { id: actor.userId }, select: { isSuperAdmin: true, isActive: true } });
    if (!u?.isSuperAdmin || !u.isActive) throw new ServiceError("FORBIDDEN", "Bu alan yalnızca sistem yöneticilerine açıktır.");
    return { role: "VIEWER" as MemberRole };
  }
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

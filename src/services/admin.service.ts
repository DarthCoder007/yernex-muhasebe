/**
 * Üstün Göz — platform seviyesi yönetim (yalnızca isSuperAdmin).
 * Her işlem çağıranın süper admin olduğunu veritabanından yeniden doğrular ve
 * yazma işlemleri AdminAuditLog'a kaydedilir.
 */
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { hashPassword } from "@/lib/auth/password";
import { generateTempPassword } from "@/lib/auth/temp-password";

export { generateTempPassword };
import { COMPANY_TYPE_VALUES, type CompanyTypeValue } from "@/lib/company-types";
import { parseOrThrow, type Actor } from "./context";
import { getCompanyDetails } from "./company.service";
import { getDashboard } from "./report.service";
import { isDemoLock } from "@/lib/demo";

export async function requireSuperAdmin(userId: string) {
  if (isDemoLock()) throw new ServiceError("FORBIDDEN", "Üstün Göz demo sürümünde kapalıdır.");
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { isSuperAdmin: true, isActive: true } });
  if (!u?.isSuperAdmin || !u.isActive) {
    throw new ServiceError("FORBIDDEN", "Bu alan yalnızca sistem yöneticilerine (Üstün Göz) açıktır.");
  }
}

async function log(actorId: string, action: string, target: { userId?: string; companyId?: string } = {}) {
  await prisma.adminAuditLog.create({
    data: { actorId, action, targetUserId: target.userId ?? null, targetCompanyId: target.companyId ?? null },
  });
}

// -----------------------------------------------------------------------------
// Sistem özeti
// -----------------------------------------------------------------------------

export type AdminOverview = {
  users: { total: number; active: number; suspended: number; superAdmins: number };
  companies: { total: number; byType: Record<CompanyTypeValue, number> };
  invoices: { total: number };
  activeSessions24h: number;
  recentActions: { action: string; actorEmail: string | null; targetUserEmail: string | null; targetCompanyName: string | null; createdAt: string }[];
};

export async function getAdminOverview(userId: string): Promise<AdminOverview> {
  await requireSuperAdmin(userId);
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [total, suspended, superAdmins, byType, invoices, active, actions] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { isActive: false } }),
    prisma.user.count({ where: { isSuperAdmin: true } }),
    prisma.company.groupBy({ by: ["type"], _count: { _all: true } }),
    prisma.invoice.count(),
    prisma.user.count({ where: { lastSeenAt: { gte: since }, isActive: true } }),
    prisma.adminAuditLog.findMany({ orderBy: { createdAt: "desc" }, take: 8 }),
  ]);
  const ids = [...new Set(actions.flatMap((a) => [a.actorId, a.targetUserId].filter(Boolean) as string[]))];
  const cids = [...new Set(actions.map((a) => a.targetCompanyId).filter(Boolean) as string[])];
  const [people, companies] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } }),
    prisma.company.findMany({ where: { id: { in: cids } }, select: { id: true, name: true } }),
  ]);
  const email = new Map(people.map((p) => [p.id, p.email]));
  const cname = new Map(companies.map((c) => [c.id, c.name]));
  const counts = Object.fromEntries(COMPANY_TYPE_VALUES.map((t) => [t, 0])) as Record<CompanyTypeValue, number>;
  for (const g of byType) counts[g.type] = g._count._all;
  return {
    users: { total, active: total - suspended, suspended, superAdmins },
    companies: { total: Object.values(counts).reduce((a, b) => a + b, 0), byType: counts },
    invoices: { total: invoices },
    activeSessions24h: active,
    recentActions: actions.map((a) => ({
      action: a.action,
      actorEmail: email.get(a.actorId) ?? null,
      targetUserEmail: a.targetUserId ? (email.get(a.targetUserId) ?? null) : null,
      targetCompanyName: a.targetCompanyId ? (cname.get(a.targetCompanyId) ?? null) : null,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

// -----------------------------------------------------------------------------
// Kullanıcı & şirket tablosu
// -----------------------------------------------------------------------------

const listSchema = z.object({
  q: z.string().trim().max(100).optional().default(""),
  status: z.enum(["all", "active", "suspended", "admin"]).optional().default("all"),
  page: z.coerce.number().int().min(1).max(10_000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(25),
});

export type AdminUserRow = {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  isSuperAdmin: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  lastSeenAt: string | null;
  companies: { id: string; name: string; type: CompanyTypeValue; role: string }[];
};

export async function listAdminUsers(userId: string, query: unknown) {
  await requireSuperAdmin(userId);
  const q = parseOrThrow(listSchema, query);
  const where: Prisma.UserWhereInput = {
    ...(q.q
      ? {
          OR: [
            { name: { contains: q.q, mode: "insensitive" } },
            { email: { contains: q.q, mode: "insensitive" } },
            { memberships: { some: { company: { name: { contains: q.q, mode: "insensitive" } } } } },
            { memberships: { some: { company: { taxNumber: { contains: q.q } } } } },
          ],
        }
      : {}),
    ...(q.status === "active" ? { isActive: true } : q.status === "suspended" ? { isActive: false } : q.status === "admin" ? { isSuperAdmin: true } : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: [{ lastSeenAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      select: {
        id: true,
        name: true,
        email: true,
        isActive: true,
        isSuperAdmin: true,
        mustChangePassword: true,
        createdAt: true,
        lastSeenAt: true,
        memberships: { select: { role: true, company: { select: { id: true, name: true, type: true } } }, orderBy: { createdAt: "asc" } },
      },
    }),
  ]);
  const items: AdminUserRow[] = rows.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    isActive: u.isActive,
    isSuperAdmin: u.isSuperAdmin,
    mustChangePassword: u.mustChangePassword,
    createdAt: u.createdAt.toISOString(),
    lastSeenAt: u.lastSeenAt?.toISOString() ?? null,
    companies: u.memberships.map((m) => ({ ...m.company, role: m.role })),
  }));
  return { items, total, page: q.page, pageSize: q.pageSize };
}

// -----------------------------------------------------------------------------
// Yönetici aksiyonları
// -----------------------------------------------------------------------------

const updateSchema = z
  .object({ isActive: z.boolean().optional(), isSuperAdmin: z.boolean().optional() })
  .refine((d) => d.isActive !== undefined || d.isSuperAdmin !== undefined, "isActive veya isSuperAdmin gönderin");

export async function updateAdminUser(userId: string, targetId: string, input: unknown) {
  await requireSuperAdmin(userId);
  const d = parseOrThrow(updateSchema, input);
  if (targetId === userId) {
    throw new ServiceError("VALIDATION", "Kendi hesabınızı askıya alamaz veya yetkinizi kaldıramazsınız.");
  }
  const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true, isSuperAdmin: true } });
  if (!target) throw new ServiceError("NOT_FOUND", "Kullanıcı bulunamadı.");
  if (d.isSuperAdmin === false && target.isSuperAdmin) {
    const admins = await prisma.user.count({ where: { isSuperAdmin: true, isActive: true } });
    if (admins <= 1) throw new ServiceError("CONFLICT", "Sistemde en az bir aktif süper admin kalmalıdır.");
  }
  const updated = await prisma.user.update({
    where: { id: targetId },
    data: { ...(d.isActive !== undefined && { isActive: d.isActive }), ...(d.isSuperAdmin !== undefined && { isSuperAdmin: d.isSuperAdmin }) },
    select: { id: true, isActive: true, isSuperAdmin: true },
  });
  if (d.isActive !== undefined) await log(userId, d.isActive ? "USER_ACTIVATE" : "USER_SUSPEND", { userId: targetId });
  if (d.isSuperAdmin !== undefined) await log(userId, d.isSuperAdmin ? "SUPERADMIN_GRANT" : "SUPERADMIN_REVOKE", { userId: targetId });
  return updated;
}

/**
 * Geçici şifre üretir: mevcut oturumlar düşer (passwordChangedAt), kullanıcı ilk girişte
 * şifresini değiştirmek zorunda kalır. Şifre YALNIZCA bu yanıtta bir kez döner; saklanmaz.
 */
export async function resetUserPassword(userId: string, targetId: string) {
  await requireSuperAdmin(userId);
  const target = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true, email: true } });
  if (!target) throw new ServiceError("NOT_FOUND", "Kullanıcı bulunamadı.");
  const tempPassword = generateTempPassword();
  await prisma.user.update({
    where: { id: targetId },
    data: { passwordHash: await hashPassword(tempPassword), mustChangePassword: true, passwordChangedAt: new Date() },
  });
  await log(userId, "PASSWORD_RESET", { userId: targetId });
  return { userId: target.id, email: target.email, tempPassword };
}

// -----------------------------------------------------------------------------
// Şirketler & denetim görünümü
// -----------------------------------------------------------------------------

export async function listAdminCompanies(userId: string, query: unknown) {
  await requireSuperAdmin(userId);
  const q = parseOrThrow(listSchema.pick({ q: true, page: true, pageSize: true }), query);
  const where: Prisma.CompanyWhereInput = q.q
    ? { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { taxNumber: { contains: q.q } }] }
    : {};
  const [total, rows] = await Promise.all([
    prisma.company.count({ where }),
    prisma.company.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      select: {
        id: true,
        name: true,
        type: true,
        taxNumber: true,
        createdAt: true,
        _count: { select: { members: true, invoices: true, expenses: true } },
      },
    }),
  ]);
  return {
    items: rows.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      taxNumber: c.taxNumber,
      createdAt: c.createdAt.toISOString(),
      members: c._count.members,
      invoices: c._count.invoices,
      expenses: c._count.expenses,
    })),
    total,
    page: q.page,
    pageSize: q.pageSize,
  };
}

/** Bir şirketin genel özeti — salt okunur denetim aktörüyle (yazma denemeleri 403). */
export async function getCompanyAudit(userId: string, companyId: string) {
  await requireSuperAdmin(userId);
  const exists = await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } });
  if (!exists) throw new ServiceError("NOT_FOUND", "Şirket bulunamadı.");
  const actor: Actor = { userId, companyId, audit: true };
  const [company, dashboard, members] = await Promise.all([
    getCompanyDetails(companyId),
    getDashboard(actor),
    prisma.companyMember.findMany({
      where: { companyId },
      orderBy: { createdAt: "asc" },
      select: { role: true, createdAt: true, user: { select: { id: true, name: true, email: true, isActive: true, lastSeenAt: true } } },
    }),
  ]);
  await log(userId, "COMPANY_AUDIT_VIEW", { companyId });
  return {
    company,
    dashboard,
    members: members.map((m) => ({
      role: m.role,
      joinedAt: m.createdAt.toISOString(),
      ...m.user,
      lastSeenAt: m.user.lastSeenAt?.toISOString() ?? null,
    })),
  };
}

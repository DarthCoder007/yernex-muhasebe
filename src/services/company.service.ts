import { Prisma, type MemberRole } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { createCompanySchema } from "@/lib/validations/company";

/** Yeni şirket açılırken oluşturulan varsayılan gider kategorileri. */
const DEFAULT_EXPENSE_CATEGORIES: { name: string; isKkegDefault?: boolean }[] = [
  { name: "Kira" },
  { name: "Personel / Maaş" },
  { name: "Muhasebe & Müşavirlik" },
  { name: "Yazılım & Abonelik" },
  { name: "Telefon & İnternet" },
  { name: "Elektrik, Su, Doğalgaz" },
  { name: "Akaryakıt & Ulaşım" },
  { name: "Yemek & İkram" },
  { name: "Kırtasiye & Ofis" },
  { name: "Seyahat & Konaklama" },
  { name: "Reklam & Pazarlama" },
  { name: "Banka Masrafları" },
  { name: "Vergi Cezaları & Gecikme Faizleri", isKkegDefault: true },
  { name: "Diğer" },
];

export type CompanySummary = {
  id: string;
  name: string;
  type: "SAHIS" | "LTD" | "AS";
  taxNumber: string;
  role: MemberRole;
};

export async function listUserCompanies(userId: string): Promise<CompanySummary[]> {
  const memberships = await prisma.companyMember.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    select: {
      role: true,
      company: { select: { id: true, name: true, type: true, taxNumber: true } },
    },
  });
  return memberships.map((m) => ({ ...m.company, role: m.role }));
}

export type CompanyProfile = {
  id: string;
  name: string;
  type: "SAHIS" | "LTD" | "AS";
  taxIdType: "VKN" | "TCKN";
  taxNumber: string;
  taxOffice: string;
  tradeRegistryNo: string | null;
  mersisNo: string | null;
  isEInvoiceUser: boolean;
  email: string | null;
  phone: string | null;
  address: string | null;
  district: string | null;
  city: string | null;
};

/** Belge önizlemeleri için şirket kimlik bilgileri (üyelik kontrolü çağıran serviste). */
export async function getCompanyProfile(companyId: string): Promise<CompanyProfile> {
  const c = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  return {
    id: c.id,
    name: c.name,
    type: c.type,
    taxIdType: c.taxIdType,
    taxNumber: c.taxNumber,
    taxOffice: c.taxOffice,
    tradeRegistryNo: c.tradeRegistryNo,
    mersisNo: c.mersisNo,
    isEInvoiceUser: c.isEInvoiceUser,
    email: c.email,
    phone: c.phone,
    address: c.address,
    district: c.district,
    city: c.city,
  };
}

/** Kullanıcının şirkete üyeliğini doğrular; değilse FORBIDDEN fırlatır. */
export async function assertMembership(userId: string, companyId: string, roles?: MemberRole[]) {
  const member = await prisma.companyMember.findUnique({
    where: { userId_companyId: { userId, companyId } },
    select: { role: true },
  });
  if (!member || (roles && !roles.includes(member.role))) {
    throw new ServiceError("FORBIDDEN", "Bu şirkete erişim yetkiniz yok.");
  }
  return member;
}

/**
 * Şirketi oluşturur, kullanıcıyı OWNER olarak ekler, varsayılan gider
 * kategorilerini ve "Merkez Kasa" hesabını açar — tek transaction içinde.
 */
export async function createCompanyForUser(userId: string, input: unknown) {
  const parsed = createCompanySchema.safeParse(input);
  if (!parsed.success) {
    const { fieldErrors } = z.flattenError(parsed.error);
    throw new ServiceError("VALIDATION", "Lütfen formdaki hataları düzeltin.", fieldErrors as Record<string, string[]>);
  }
  const d = parsed.data;

  try {
    return await prisma.company.create({
      data: {
        name: d.name,
        type: d.type,
        taxIdType: d.taxIdType,
        taxNumber: d.taxNumber,
        taxOffice: d.taxOffice,
        tradeRegistryNo: d.tradeRegistryNo,
        mersisNo: d.mersisNo,
        isEInvoiceUser: d.isEInvoiceUser,
        members: { create: { userId, role: "OWNER" } },
        expenseCategories: { create: DEFAULT_EXPENSE_CATEGORIES },
        accounts: { create: { name: "Merkez Kasa", type: "KASA", currency: "TRY" } },
      },
      select: { id: true, name: true },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new ServiceError(
        "CONFLICT",
        "Bu VKN/TCKN ile kayıtlı bir şirket zaten var. Erişim için şirket sahibinden davet isteyin.",
        { taxNumber: ["Bu VKN/TCKN zaten kayıtlı"] },
      );
    }
    throw e;
  }
}

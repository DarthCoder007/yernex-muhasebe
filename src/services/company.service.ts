import { Prisma, type MemberRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { TYPE_EXPENSE_CATEGORIES, type CompanyTypeValue } from "@/lib/company-types";
import { createCompanySchema, updateCompanySchema, type PartnerData } from "@/lib/validations/company";
import { parseOrThrow } from "./context";
import { DEMO_COMPANY_TAX_NUMBER, isDemoLock } from "@/lib/demo";

/** Yeni şirket açılırken oluşturulan varsayılan gider kategorileri (tüm türler). */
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

export function defaultCategoriesFor(type: CompanyTypeValue) {
  return [...DEFAULT_EXPENSE_CATEGORIES, ...TYPE_EXPENSE_CATEGORIES[type].map((name) => ({ name }))];
}

export type CompanySummary = {
  id: string;
  name: string;
  type: CompanyTypeValue;
  taxNumber: string;
  role: MemberRole;
};

export async function listUserCompanies(userId: string): Promise<CompanySummary[]> {
  const memberships = await prisma.companyMember.findMany({
    // Demo kilidinde yalnızca demo şirketi listelenir.
    where: { userId, ...(isDemoLock() && { company: { taxNumber: DEMO_COMPANY_TAX_NUMBER } }) },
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
  type: CompanyTypeValue;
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

export type PartnerDTO = {
  id: string;
  kind: "ORTAK" | "YONETIM_KURULU";
  name: string;
  taxIdType: "VKN" | "TCKN" | null;
  taxNumber: string | null;
  sharePercent: string | null;
  title: string | null;
};

export type CompanyDetails = CompanyProfile & {
  capital: string | null;
  partners: PartnerDTO[];
  /** Mevzuata göre eksik zorunlu alanlar (eski kayıtlar için Ayarlar'da uyarı). */
  missing: string[];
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

const toPartnerDTO = (p: {
  id: string;
  kind: "ORTAK" | "YONETIM_KURULU";
  name: string;
  taxIdType: "VKN" | "TCKN" | null;
  taxNumber: string | null;
  sharePercent: Prisma.Decimal | null;
  title: string | null;
}): PartnerDTO => ({
  id: p.id,
  kind: p.kind,
  name: p.name,
  taxIdType: p.taxIdType,
  taxNumber: p.taxNumber,
  sharePercent: p.sharePercent ? p.sharePercent.toFixed(2) : null,
  title: p.title,
});

/** Şirket profili + ortaklar/yönetim kurulu + sermaye (üyelik kontrolü çağıranda). */
export async function getCompanyDetails(companyId: string): Promise<CompanyDetails> {
  const [profile, extra] = await Promise.all([
    getCompanyProfile(companyId),
    prisma.company.findUniqueOrThrow({
      where: { id: companyId },
      select: { capital: true, partners: { orderBy: [{ kind: "asc" }, { sortOrder: "asc" }] } },
    }),
  ]);
  const partners = extra.partners.map(toPartnerDTO);
  const missing: string[] = [];
  if (profile.type === "LIMITED" || profile.type === "ANONIM") {
    if (!profile.mersisNo) missing.push("MERSİS No");
    if (!profile.tradeRegistryNo) missing.push("Ticaret Sicil No");
  }
  if (profile.type === "ORTAKLIK" && partners.filter((p) => p.kind === "ORTAK").length < 2) missing.push("Ortaklar ve pay oranları");
  return { ...profile, capital: extra.capital ? extra.capital.toFixed(2) : null, partners, missing };
}

/** Kullanıcının şirkete üyeliğini doğrular; değilse FORBIDDEN fırlatır. */
export async function assertMembership(userId: string, companyId: string, roles?: MemberRole[]) {
  const member = await prisma.companyMember.findUnique({
    where: { userId_companyId: { userId, companyId } },
    select: { role: true, company: { select: { taxNumber: true } } },
  });
  const demoBlocked = isDemoLock() && member?.company.taxNumber !== DEMO_COMPANY_TAX_NUMBER;
  if (!member || demoBlocked || (roles && !roles.includes(member.role))) {
    throw new ServiceError("FORBIDDEN", "Bu şirkete erişim yetkiniz yok.");
  }
  return { role: member.role };
}

const partnerRows = (partners: PartnerData[]) =>
  partners.map((p, i) => ({
    kind: p.kind,
    name: p.name,
    taxIdType: p.taxIdType,
    taxNumber: p.taxNumber,
    sharePercent: p.sharePercent,
    title: p.title,
    sortOrder: i,
  }));

export const TAX_NUMBER_TAKEN_MESSAGE =
  "Bu VKN/TCKN ile kayıtlı bir şirket zaten mevcut. Erişim için şirket sahibinden davet isteyin.";

/**
 * Sihirbazın 2. adımı için ön kontrol: VKN/TCKN başka bir şirkette kayıtlı mı?
 * Yalnızca var/yok döner (şirket adı vb. sızdırılmaz); asıl güvence create'teki unique kısıtıdır.
 */
export async function isCompanyTaxNumberTaken(taxNumber: string) {
  if (!/^\d{10,11}$/.test(taxNumber)) return false;
  const found = await prisma.company.findUnique({ where: { taxNumber }, select: { id: true } });
  return found !== null;
}

/**
 * Şirketi oluşturur, kullanıcıyı OWNER olarak ekler, türe özel varsayılan gider
 * kategorilerini, ortakları ve "Merkez Kasa" hesabını açar — tek transaction içinde.
 */
export async function createCompanyForUser(userId: string, input: unknown) {
  if (isDemoLock()) throw new ServiceError("FORBIDDEN", "Demo sürümünde yeni şirket oluşturulamaz.");
  const d = parseOrThrow(createCompanySchema, input);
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
        capital: d.capital,
        members: { create: { userId, role: "OWNER" } },
        expenseCategories: { create: defaultCategoriesFor(d.type) },
        accounts: { create: { name: "Merkez Kasa", type: "KASA", currency: "TRY" } },
        partners: { create: partnerRows(d.partners) },
      },
      select: { id: true, name: true, type: true },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new ServiceError(
        "CONFLICT",
        TAX_NUMBER_TAKEN_MESSAGE,
        { taxNumber: ["Bu VKN/TCKN zaten kayıtlı"] },
      );
    }
    throw e;
  }
}

/**
 * Ayarlar → şirket bilgilerini günceller (yalnızca OWNER/ADMIN). Tür ve VKN/TCKN sabittir;
 * ortak listesi tamamen gönderilen listeyle değiştirilir.
 */
export async function updateCompany(actor: { userId: string; companyId: string }, input: unknown): Promise<CompanyDetails> {
  await assertMembership(actor.userId, actor.companyId, ["OWNER", "ADMIN"]).catch(() => {
    throw new ServiceError("FORBIDDEN", "Şirket bilgilerini yalnızca Sahip veya Yönetici değiştirebilir.");
  });
  const current = await prisma.company.findUniqueOrThrow({ where: { id: actor.companyId }, select: { type: true } });
  const raw = typeof input === "object" && input !== null ? input : {};
  const d = parseOrThrow(updateCompanySchema, { ...raw, type: current.type });
  await prisma.$transaction([
    prisma.company.update({
      where: { id: actor.companyId },
      data: {
        name: d.name,
        taxOffice: d.taxOffice,
        tradeRegistryNo: d.tradeRegistryNo,
        mersisNo: d.mersisNo,
        isEInvoiceUser: d.isEInvoiceUser,
        capital: d.capital,
        address: d.address,
        district: d.district,
        city: d.city,
        email: d.email,
        phone: d.phone,
      },
    }),
    prisma.companyPartner.deleteMany({ where: { companyId: actor.companyId } }),
    prisma.companyPartner.createMany({ data: partnerRows(d.partners).map((p) => ({ ...p, companyId: actor.companyId })) }),
  ]);
  return getCompanyDetails(actor.companyId);
}

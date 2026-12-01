import { z } from "zod";
import { Decimal } from "@/lib/money";
import { COMPANY_TYPE_META, COMPANY_TYPE_VALUES, normalizeCompanyType } from "@/lib/company-types";
import { isValidTckn, isValidVkn } from "./tax-id";
import { formBoolean, optionalText } from "./common";

export { COMPANY_TYPES } from "@/lib/company-types";

const companyTypeSchema = z.preprocess(normalizeCompanyType, z.enum(COMPANY_TYPE_VALUES, { error: "Şirket türü seçin" }));

/** Form (FormData) içinde JSON metni olarak gelen listeleri diziye çevirir. */
const jsonArray = (v: unknown) => {
  if (v === undefined || v === null || v === "") return [];
  if (typeof v === "string") {
    try {
      return JSON.parse(v);
    } catch {
      return v; // Zod "dizi bekleniyordu" hatası verir
    }
  }
  return v;
};

/** "%33,33" / "33.33" → "33.33"; boş → null */
const percentSchema = z.preprocess(
  (v) => (v === undefined || v === null || v === "" ? null : String(v).replace("%", "").replace(",", ".").trim()),
  z
    .string()
    .regex(/^\d{1,3}(\.\d{1,2})?$/, "Pay oranı 0–100 arası, en fazla 2 ondalık olmalıdır")
    .refine((s) => new Decimal(s).gt(0) && new Decimal(s).lte(100), "Pay oranı 0'dan büyük ve en fazla 100 olmalıdır")
    .nullable(),
);

export const partnerSchema = z
  .object({
    kind: z.enum(["ORTAK", "YONETIM_KURULU"]).default("ORTAK"),
    name: z.string().trim().min(2, "Ad soyad / ünvan zorunludur").max(200),
    taxNumber: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? v.replace(/\s/g, "") : null)),
    sharePercent: percentSchema.optional().transform((v) => v ?? null),
    title: optionalText(100),
  })
  .superRefine((p, ctx) => {
    const n = p.taxNumber;
    if (n !== null) {
      if (!/^\d{10,11}$/.test(n)) ctx.addIssue({ code: "custom", path: ["taxNumber"], message: "TCKN 11, VKN 10 haneli olmalıdır" });
      else if (n.length === 11 && !isValidTckn(n)) ctx.addIssue({ code: "custom", path: ["taxNumber"], message: "Geçersiz TCKN" });
      else if (n.length === 10 && !isValidVkn(n)) ctx.addIssue({ code: "custom", path: ["taxNumber"], message: "Geçersiz VKN" });
    }
  })
  .transform((p) => ({
    ...p,
    taxIdType: p.taxNumber === null ? null : p.taxNumber.length === 11 ? ("TCKN" as const) : ("VKN" as const),
  }));

export type PartnerInput = z.input<typeof partnerSchema>;
export type PartnerData = z.output<typeof partnerSchema>;

const capitalSchema = z.preprocess(
  (v) => (v === undefined || v === null || v === "" ? null : String(v).replace(/\./g, "").replace(",", ".").trim()),
  z
    .string()
    .regex(/^\d{1,13}(\.\d{1,2})?$/, "Geçerli bir sermaye tutarı girin")
    .nullable(),
);

/** Ortak ve tür alanları — oluşturma ve güncellemede ortak kurallar. */
const typeRules = (
  d: {
    type: (typeof COMPANY_TYPE_VALUES)[number];
    mersisNo: string | null;
    tradeRegistryNo: string | null;
    partners: PartnerData[];
  },
  ctx: z.RefinementCtx,
) => {
  const meta = COMPANY_TYPE_META[d.type];
  if (meta.requiresRegistry) {
    if (!d.mersisNo) ctx.addIssue({ code: "custom", path: ["mersisNo"], message: `${meta.short} için MERSİS No zorunludur` });
    if (!d.tradeRegistryNo)
      ctx.addIssue({ code: "custom", path: ["tradeRegistryNo"], message: `${meta.short} için Ticaret Sicil No zorunludur` });
  }
  const owners = d.partners.filter((p) => p.kind === "ORTAK");
  if (!meta.hasBoard && d.partners.some((p) => p.kind === "YONETIM_KURULU")) {
    ctx.addIssue({ code: "custom", path: ["partners"], message: "Yönetim kurulu yalnızca A.Ş. için tanımlanır" });
  }
  if (meta.requiresPartners && owners.length < 2) {
    ctx.addIssue({ code: "custom", path: ["partners"], message: "Ortaklık için en az 2 ortak tanımlayın" });
  }
  if (d.type === "ORTAKLIK") {
    owners.forEach((p, i) => {
      if (!p.taxNumber) ctx.addIssue({ code: "custom", path: ["partners", i, "taxNumber"], message: "Ortağın TCKN/VKN'si zorunludur" });
      if (!p.sharePercent) ctx.addIssue({ code: "custom", path: ["partners", i, "sharePercent"], message: "Kâr payı yüzdesi zorunludur" });
    });
  }
  // Pay oranı girilmiş ortakların toplamı tam %100 olmalı (kâr dağıtımı buna göre yapılır).
  const withShare = owners.filter((p) => p.sharePercent);
  if (withShare.length > 0) {
    const total = withShare.reduce((a, p) => a.plus(p.sharePercent!), new Decimal(0));
    if (withShare.length !== owners.length) {
      ctx.addIssue({ code: "custom", path: ["partners"], message: "Pay oranı ya tüm ortaklar için ya hiçbiri için girilmelidir" });
    } else if (!total.eq(100)) {
      ctx.addIssue({ code: "custom", path: ["partners"], message: `Ortak payları toplamı %100 olmalıdır (şu an %${total.toFixed(2).replace(".", ",")})` });
    }
  }
};

const mersisSchema = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v.replace(/\s/g, "") : null))
  .refine((v) => v === null || /^\d{16}$/.test(v), "MERSİS No 16 haneli olmalıdır");

const profileFields = {
  name: z.string().trim().min(2, "Şirket ünvanı en az 2 karakter olmalıdır").max(250),
  taxOffice: z.string().trim().min(2, "Vergi dairesi zorunludur").max(100),
  tradeRegistryNo: optionalText(30),
  mersisNo: mersisSchema,
  isEInvoiceUser: formBoolean.default(false),
  capital: capitalSchema.optional().transform((v) => v ?? null),
  partners: z.preprocess(jsonArray, z.array(partnerSchema, { error: "Ortak listesi geçersiz" }).max(50)).default([]),
};

export const createCompanySchema = z
  .object({
    ...profileFields,
    type: companyTypeSchema,
    taxNumber: z.string().trim().regex(/^\d{10,11}$/, "VKN 10, TCKN 11 haneli olmalıdır"),
  })
  .superRefine((d, ctx) => {
    const meta = COMPANY_TYPE_META[d.type];
    const n = d.taxNumber;
    if (meta.taxId === "TCKN") {
      if (n.length !== 11) ctx.addIssue({ code: "custom", path: ["taxNumber"], message: "Şahıs şirketi için 11 haneli TCKN girilmelidir" });
      else if (!isValidTckn(n)) ctx.addIssue({ code: "custom", path: ["taxNumber"], message: "Geçersiz TCKN (kontrol hanesi tutmuyor)" });
    } else if (n.length !== 10) {
      ctx.addIssue({ code: "custom", path: ["taxNumber"], message: `${meta.short} için 10 haneli VKN girilmelidir` });
    } else if (!isValidVkn(n)) {
      ctx.addIssue({ code: "custom", path: ["taxNumber"], message: "Geçersiz VKN (kontrol hanesi tutmuyor)" });
    }
    typeRules(d, ctx);
  })
  .transform((d) => ({
    ...d,
    taxIdType: d.taxNumber.length === 11 ? ("TCKN" as const) : ("VKN" as const),
  }));

export type CreateCompanyInput = z.input<typeof createCompanySchema>;
export type CreateCompanyData = z.output<typeof createCompanySchema>;

/**
 * Ayarlar → şirket bilgileri güncelleme. Tür ve VKN/TCKN değiştirilemez (kayıtlı belgeler buna bağlı);
 * kurallar mevcut türe göre uygulanır (`type` servis tarafından eklenir).
 */
export const updateCompanySchema = z
  .object({
    ...profileFields,
    type: z.enum(COMPANY_TYPE_VALUES),
    address: optionalText(500),
    district: optionalText(100),
    city: optionalText(100),
    email: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? v : null))
      .refine((v) => v === null || z.email().safeParse(v).success, "Geçerli bir e-posta girin"),
    phone: optionalText(30),
  })
  .superRefine(typeRules);

export type UpdateCompanyData = z.output<typeof updateCompanySchema>;

import { z } from "zod";
import { isValidTckn, isValidVkn } from "./tax-id";
import { currencySchema, formBoolean, optionalText } from "./common";

export const CONTACT_TYPES = [
  { value: "MUSTERI", label: "Müşteri" },
  { value: "TEDARIKCI", label: "Tedarikçi" },
  { value: "HER_IKISI", label: "Müşteri & Tedarikçi" },
] as const;

export type ContactTypeValue = (typeof CONTACT_TYPES)[number]["value"];

/** VKN/TCKN canlı doğrulama sonucu — form ipuçlarında kullanılır. */
export function describeTaxNumber(raw: string): { state: "empty" | "typing" | "valid" | "invalid"; label: string } {
  const v = raw.replace(/\s/g, "");
  if (!v) return { state: "empty", label: "10 haneli VKN veya 11 haneli TCKN" };
  if (!/^\d+$/.test(v)) return { state: "invalid", label: "Yalnızca rakam girin" };
  if (v.length < 10) return { state: "typing", label: `${v.length}/10 hane (VKN) · ${v.length}/11 hane (TCKN)` };
  if (v.length === 10) return isValidVkn(v) ? { state: "valid", label: "Geçerli VKN" } : { state: "invalid", label: "Geçersiz VKN — kontrol hanesi tutmuyor" };
  if (v.length === 11) return isValidTckn(v) ? { state: "valid", label: "Geçerli TCKN" } : { state: "invalid", label: "Geçersiz TCKN — kontrol hanesi tutmuyor" };
  return { state: "invalid", label: "En fazla 11 hane" };
}

export const contactSchema = z
  .object({
    type: z.enum(["MUSTERI", "TEDARIKCI", "HER_IKISI"], { error: "Cari tipi seçin" }),
    name: z.string().trim().min(2, "Unvan en az 2 karakter olmalıdır").max(250),
    taxNumber: z
      .string()
      .nullish()
      .transform((v) => (v ? v.replace(/\s/g, "") : null))
      .refine((v) => v === null || describeTaxNumber(v).state === "valid", "Geçersiz VKN/TCKN"),
    taxOffice: optionalText(100),
    isEInvoiceUser: formBoolean.default(false),
    email: z
      .string()
      .trim()
      .nullish()
      .transform((v) => (v ? v.toLowerCase() : null))
      .refine((v) => v === null || z.email().safeParse(v).success, "Geçerli bir e-posta girin"),
    phone: optionalText(30).refine((v) => v === null || /^\+?[\d\s()-]{7,20}$/.test(v), "Geçerli bir telefon girin"),
    address: optionalText(500),
    district: optionalText(100),
    city: optionalText(100),
    country: z
      .string()
      .trim()
      .max(100)
      .nullish()
      .transform((v) => v || "Türkiye"),
    postalCode: optionalText(10),
    notes: optionalText(1000),
    currency: currencySchema.default("TRY"),
  })
  .superRefine((d, ctx) => {
    if (d.isEInvoiceUser && !d.taxNumber) {
      ctx.addIssue({ code: "custom", path: ["taxNumber"], message: "e-Fatura mükellefi için VKN/TCKN zorunludur" });
    }
    if (d.isEInvoiceUser && !d.taxOffice) {
      ctx.addIssue({ code: "custom", path: ["taxOffice"], message: "e-Fatura mükellefi için vergi dairesi zorunludur" });
    }
  })
  .transform((d) => ({
    ...d,
    taxIdType: d.taxNumber ? (d.taxNumber.length === 11 ? ("TCKN" as const) : ("VKN" as const)) : null,
  }));

export type ContactInput = z.input<typeof contactSchema>;
export type ContactData = z.output<typeof contactSchema>;

/** Liste filtresi — URL (tip=musteri) ve API (type=MUSTERI) için ortak. */
export const contactListQuerySchema = z.object({
  type: z
    .string()
    .optional()
    .transform((v) => {
      const u = v?.toUpperCase();
      return u === "MUSTERI" || u === "TEDARIKCI" ? u : undefined;
    }),
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => v || undefined),
  page: z.coerce.number().int().min(1).catch(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).catch(25).default(25),
});

export type ContactListQuery = z.input<typeof contactListQuerySchema>;

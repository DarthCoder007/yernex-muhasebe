import { z } from "zod";
import {
  TEVKIFAT_CODES,
  UNIT_CODES,
  VAT_EXEMPTION_CODES,
  VAT_RATES,
  tevkifatRateForCode,
} from "@/services/tax-engine";
import { parseDecimalInput } from "@/lib/money";
import {
  currencySchema,
  dateOnlySchema,
  moneySchema,
  optionalMoneySchema,
  optionalRateSchema,
  optionalText,
  todayIstanbul,
} from "./common";

export const INVOICE_TYPES = [
  { value: "E_FATURA", label: "e-Fatura" },
  { value: "E_ARSIV", label: "e-Arşiv Fatura" },
  { value: "IHRACAT", label: "İhracat Faturası" },
  { value: "PROFORMA", label: "Proforma Fatura" },
] as const;
export type InvoiceTypeValue = (typeof INVOICE_TYPES)[number]["value"];

/** Satış faturası varsayılan seri önekleri (GİB: 3 karakter). */
export const DEFAULT_SERIES: Record<InvoiceTypeValue, string> = {
  E_FATURA: "FTR",
  E_ARSIV: "ARS",
  IHRACAT: "IHR",
  PROFORMA: "PRF",
};

/** GİB fatura numarası: 3 karakter seri + 4 hane yıl + 9 hane sıra = 16 karakter. */
export const GIB_INVOICE_NUMBER = /^[A-Z0-9]{3}\d{4}\d{9}$/;

const emptyToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);

/** Yüzde (0–100, en fazla 2 ondalık) → string. Boşsa "0". */
export const percentSchema = (label: string) =>
  z.preprocess(
    emptyToUndefined,
    z
      .unknown()
      .optional()
      .transform((v, ctx) => {
        if (v === undefined) return "0";
        const d = parseDecimalInput(v, "rate");
        if (!d || d.isNeg() || d.gt(100) || d.decimalPlaces() > 2) {
          ctx.addIssue({ code: "custom", message: `${label} %0–%100 arasında olmalıdır` });
          return z.NEVER;
        }
        return d.toFixed();
      }),
  );

/** Miktar: pozitif, en fazla 4 ondalık (Decimal(15,4)). */
export const quantitySchema = z.unknown().transform((v, ctx) => {
  const d = parseDecimalInput(v, "rate");
  if (!d || d.lte(0)) {
    ctx.addIssue({ code: "custom", message: "Miktar sıfırdan büyük olmalıdır" });
    return z.NEVER;
  }
  if (d.decimalPlaces() > 4 || d.gt("99999999999.9999")) {
    ctx.addIssue({ code: "custom", message: "Miktar en fazla 4 ondalık hane içerebilir" });
    return z.NEVER;
  }
  return d.toFixed();
});

export const vatRateSchema = z.coerce
  .number({ error: "KDV oranı seçin" })
  .refine((v) => (VAT_RATES as readonly number[]).includes(v), "KDV oranı %0, %1, %10 veya %20 olmalıdır");

const exemptionCodes = VAT_EXEMPTION_CODES.map((c) => c.code) as [string, ...string[]];
const tevkifatCodes = TEVKIFAT_CODES.map((c) => c.code) as [string, ...string[]];
const unitCodes = UNIT_CODES.map((c) => c.code) as [string, ...string[]];

export const invoiceLineSchema = z
  .object({
    name: z.string({ error: "Ürün/hizmet adı zorunludur" }).trim().min(1, "Ürün/hizmet adı zorunludur").max(300),
    description: optionalText(500),
    quantity: quantitySchema,
    unit: z.preprocess(emptyToUndefined, z.enum(unitCodes).default("C62")),
    unitPrice: moneySchema({ allowZero: true, label: "Birim fiyat" }),
    discountRate: percentSchema("İskonto"),
    vatRate: vatRateSchema,
    vatExemptionCode: z.preprocess(emptyToUndefined, z.enum(exemptionCodes, { error: "Geçersiz istisna kodu" }).optional()),
    tevkifatCode: z.preprocess(emptyToUndefined, z.enum(tevkifatCodes, { error: "Geçersiz tevkifat kodu" }).optional()),
  })
  .superRefine((l, ctx) => {
    if (l.vatRate === 0 && !l.vatExemptionCode) {
      ctx.addIssue({ code: "custom", path: ["vatExemptionCode"], message: "%0 KDV için GİB istisna kodu seçin" });
    }
    if (l.vatRate === 0 && l.tevkifatCode) {
      ctx.addIssue({ code: "custom", path: ["tevkifatCode"], message: "KDV'siz satırda tevkifat uygulanamaz" });
    }
  })
  .transform((l) => ({
    ...l,
    vatExemptionCode: l.vatRate === 0 ? (l.vatExemptionCode ?? null) : null,
    tevkifatCode: l.tevkifatCode ?? null,
    tevkifatRate: l.tevkifatCode ? tevkifatRateForCode(l.tevkifatCode)!.toFixed() : "0",
  }));

export const invoiceSchema = z
  .object({
    direction: z.enum(["SATIS", "ALIS"], { error: "Fatura yönü seçin" }),
    type: z.enum(["E_FATURA", "E_ARSIV", "IHRACAT", "PROFORMA"], { error: "Fatura tipi seçin" }),
    contactId: z.string({ error: "Cari seçin" }).min(1, "Cari seçin"),
    series: z.preprocess(
      (v) => (typeof v === "string" ? v.trim().toUpperCase() || undefined : (v ?? undefined)),
      z.string().regex(/^[A-Z0-9]{3}$/, "Seri 3 karakter olmalıdır (A-Z, 0-9)").optional(),
    ),
    invoiceNumber: z.preprocess(
      (v) => (typeof v === "string" ? v.trim().toUpperCase() || undefined : (v ?? undefined)),
      z.string().max(16, "Fatura numarası en fazla 16 karakter olabilir").optional(),
    ),
    issueDate: z.preprocess((v) => v || todayIstanbul(), dateOnlySchema),
    dueDate: z.preprocess(emptyToUndefined, dateOnlySchema.optional()),
    currency: currencySchema.default("TRY"),
    exchangeRate: optionalRateSchema,
    stopajRate: percentSchema("Stopaj oranı"),
    notes: optionalText(1000),
    /** V3 · opsiyonel proje bağlantısı (proje kârlılığı) */
    projectId: z.preprocess(emptyToUndefined, z.string().max(40).optional()).transform((v) => v ?? null),
    items: z.array(invoiceLineSchema, { error: "En az bir satır ekleyin" }).min(1, "En az bir satır ekleyin").max(200),
  })
  .superRefine((d, ctx) => {
    if (d.dueDate && d.dueDate < d.issueDate) {
      ctx.addIssue({ code: "custom", path: ["dueDate"], message: "Vade tarihi fatura tarihinden önce olamaz" });
    }
    if (d.currency !== "TRY" && !d.exchangeRate) {
      ctx.addIssue({ code: "custom", path: ["exchangeRate"], message: "Dövizli faturada kur zorunludur" });
    }
    if (d.direction === "ALIS") {
      if (!d.invoiceNumber) {
        ctx.addIssue({ code: "custom", path: ["invoiceNumber"], message: "Tedarikçinin fatura numarasını girin" });
      }
      if (d.type === "PROFORMA" || d.type === "IHRACAT") {
        ctx.addIssue({ code: "custom", path: ["type"], message: "Alış faturası e-Fatura veya e-Arşiv olmalıdır" });
      }
    }
    if (d.direction === "SATIS" && d.invoiceNumber) {
      ctx.addIssue({ code: "custom", path: ["invoiceNumber"], message: "Satış faturası numarası onayda otomatik atanır" });
    }
    if (d.type === "IHRACAT") {
      d.items.forEach((l, i) => {
        if (l.vatRate !== 0) {
          ctx.addIssue({ code: "custom", path: ["items", i, "vatRate"], message: "İhracat faturasında KDV %0 olmalıdır" });
        }
      });
    }
  })
  .transform((d) => ({
    ...d,
    exchangeRate: d.currency === "TRY" ? "1" : d.exchangeRate!,
    series: d.direction === "SATIS" ? (d.series ?? DEFAULT_SERIES[d.type]) : null,
    invoiceNumber: d.direction === "ALIS" ? d.invoiceNumber! : null,
    dueDate: d.dueDate ?? null,
  }));

export type InvoiceInput = z.input<typeof invoiceSchema>;
export type InvoiceData = z.output<typeof invoiceSchema>;

export const invoiceStatusSchema = z.object({
  status: z.enum(["ONAYLANDI", "IPTAL"], { error: "Durum ONAYLANDI veya IPTAL olmalıdır" }),
});

export const invoiceListQuerySchema = z.object({
  direction: z
    .string()
    .optional()
    .transform((v) => (v?.toUpperCase() === "ALIS" ? ("ALIS" as const) : ("SATIS" as const))),
  status: z
    .string()
    .optional()
    .transform((v) => {
      const u = v?.toUpperCase();
      return u === "TASLAK" || u === "ONAYLANDI" || u === "KISMI_ODENDI" || u === "ODENDI" || u === "IPTAL" || u === "ACIK" || u === "GECIKMIS"
        ? u
        : undefined;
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
export type InvoiceListQuery = z.input<typeof invoiceListQuerySchema>;

/** Tahsilat / ödeme kaydı (fatura ve gider için ortak). */
export const paymentSchema = z.object({
  accountId: z.string({ error: "Hesap seçin" }).min(1, "Hesap seçin"),
  /** Belge para biriminde kapatılan tutar. */
  amount: moneySchema({ label: "Tutar" }),
  /** Hesabın para birimi belgeden farklıysa hesaba giren/çıkan tutar. */
  accountAmount: optionalMoneySchema(null, { label: "Hesap tutarı" }),
  transactionDate: z.preprocess((v) => v || todayIstanbul(), dateOnlySchema),
  description: optionalText(500),
  referenceNo: optionalText(100),
});
export type PaymentInput = z.input<typeof paymentSchema>;

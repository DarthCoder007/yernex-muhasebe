import { z } from "zod";
import { currencySchema, dateOnlySchema, formBoolean, optionalText } from "./common";
import { invoiceLineSchema } from "./invoice";
import { RECURRING_FREQUENCIES } from "@/lib/recurring/schedule";

const emptyToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);

/** API'de SALE / PURCHASE de kabul edilir; veritabanında mevcut InvoiceDirection (SATIS / ALIS) kullanılır. */
const directionSchema = z.preprocess(
  (v) => (v === "SALE" ? "SATIS" : v === "PURCHASE" ? "ALIS" : v),
  z.enum(["SATIS", "ALIS"], { error: "Fatura yönü seçin" }),
);

/** Kalemler `invoiceLineSchema` ile doğrulanır ama ham girdi saklanır; üretimde createInvoice yeniden doğrular. */
const rawLineSchema = z.object({
  name: z.unknown(),
  description: z.unknown().optional(),
  quantity: z.unknown(),
  unit: z.unknown().optional(),
  unitPrice: z.unknown(),
  discountRate: z.unknown().optional(),
  vatRate: z.unknown(),
  vatExemptionCode: z.unknown().optional(),
  tevkifatCode: z.unknown().optional(),
});

export const recurringInvoiceSchema = z
  .object({
    name: z.string({ error: "Şablon adı zorunludur" }).trim().min(2, "Şablon adı zorunludur").max(120),
    contactId: z.string({ error: "Cari seçin" }).min(1, "Cari seçin"),
    direction: directionSchema,
    invoiceType: z.enum(["E_FATURA", "E_ARSIV", "IHRACAT"], { error: "Fatura tipi seçin" }),
    currency: currencySchema.default("TRY"),
    frequency: z.enum(RECURRING_FREQUENCIES, { error: "Sıklık seçin" }),
    /** İlk kesim tarihi; kesim günü buradan alınır */
    startDate: dateOnlySchema,
    endDate: z.preprocess(emptyToUndefined, dateOnlySchema.optional()).transform((v) => v ?? null),
    dueDays: z.preprocess(emptyToUndefined, z.coerce.number().int("Vade gün sayısı tam sayı olmalı").min(0).max(365).optional()).transform((v) => v ?? null),
    autoApprove: formBoolean.default(false),
    notes: optionalText(500),
    items: z.array(rawLineSchema, { error: "En az bir kalem ekleyin" }).min(1, "En az bir kalem ekleyin").max(50),
  })
  .superRefine((d, ctx) => {
    if (d.endDate && d.endDate < d.startDate) {
      ctx.addIssue({ code: "custom", path: ["endDate"], message: "Bitiş tarihi ilk kesim tarihinden önce olamaz" });
    }
    if (d.direction === "ALIS" && d.invoiceType === "IHRACAT") {
      ctx.addIssue({ code: "custom", path: ["invoiceType"], message: "Alış faturası e-Fatura veya e-Arşiv olmalıdır" });
    }
    d.items.forEach((line, i) => {
      const r = invoiceLineSchema.safeParse(line);
      if (!r.success) for (const issue of r.error.issues) ctx.addIssue({ ...issue, path: ["items", i, ...issue.path] } as never);
    });
  });

export type RecurringInvoiceInput = z.input<typeof recurringInvoiceSchema>;

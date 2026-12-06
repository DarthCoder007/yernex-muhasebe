import { z } from "zod";
import { invoiceLineSchema } from "./invoice";
import { currencySchema, dateOnlySchema, optionalRateSchema, optionalText, todayIstanbul } from "./common";

const emptyToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);
const optionalId = z.preprocess(emptyToUndefined, z.string().max(40).optional()).transform((v) => v ?? null);

/** Teklif kalemleri fatura satırı kurallarıyla doğrulanır → faturaya kayıpsız dönüşür. */
export const proposalSchema = z
  .object({
    contactId: z.string({ error: "Müşteri seçin" }).min(1, "Müşteri seçin"),
    projectId: optionalId,
    title: z.string({ error: "Teklif başlığı girin" }).trim().min(2, "Teklif başlığı girin").max(200),
    issueDate: z.preprocess((v) => v || todayIstanbul(), dateOnlySchema),
    validUntil: z.preprocess(emptyToUndefined, dateOnlySchema.optional()),
    currency: currencySchema.default("TRY"),
    exchangeRate: optionalRateSchema,
    notes: optionalText(2000),
    items: z.array(invoiceLineSchema, { error: "En az bir kalem ekleyin" }).min(1, "En az bir kalem ekleyin").max(100),
  })
  .superRefine((d, ctx) => {
    if (d.validUntil && d.validUntil < d.issueDate) {
      ctx.addIssue({ code: "custom", path: ["validUntil"], message: "Geçerlilik tarihi teklif tarihinden önce olamaz" });
    }
    if (d.currency !== "TRY" && !d.exchangeRate) {
      ctx.addIssue({ code: "custom", path: ["exchangeRate"], message: "Dövizli teklifte kur zorunludur" });
    }
  })
  .transform((d) => {
    // Geçerlilik verilmezse 30 gün.
    const fallback = new Date(`${d.issueDate}T00:00:00Z`);
    fallback.setUTCDate(fallback.getUTCDate() + 30);
    return {
      ...d,
      validUntil: d.validUntil ?? fallback.toISOString().slice(0, 10),
      exchangeRate: d.currency === "TRY" ? "1" : d.exchangeRate!,
    };
  });
export type ProposalInput = z.input<typeof proposalSchema>;

export const proposalStatusSchema = z.object({
  status: z.enum(["SENT", "ACCEPTED", "REJECTED"], { error: "Durum SENT, ACCEPTED veya REJECTED olmalıdır" }),
});

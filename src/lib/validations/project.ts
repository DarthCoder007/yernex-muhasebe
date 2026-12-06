import { z } from "zod";
import { PROJECT_STATUSES } from "@/lib/projects/profitability";
import { currencySchema, dateOnlySchema, moneySchema, optionalText } from "./common";

const emptyToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);

export const projectSchema = z
  .object({
    name: z.string({ error: "Proje adı girin" }).trim().min(2, "Proje adı girin").max(120),
    contactId: z.preprocess(emptyToUndefined, z.string().max(40).optional()).transform((v) => v ?? null),
    status: z.preprocess(emptyToUndefined, z.enum(PROJECT_STATUSES, { error: "Geçersiz proje durumu" }).default("PLANNING")),
    budgetAmount: z.preprocess(emptyToUndefined, moneySchema({ label: "Bütçe" }).optional()).transform((v) => v ?? null),
    currency: currencySchema.default("TRY"),
    startDate: z.preprocess(emptyToUndefined, dateOnlySchema.optional()).transform((v) => v ?? null),
    dueDate: z.preprocess(emptyToUndefined, dateOnlySchema.optional()).transform((v) => v ?? null),
    notes: optionalText(2000),
  })
  .superRefine((d, ctx) => {
    if (d.startDate && d.dueDate && d.dueDate < d.startDate) {
      ctx.addIssue({ code: "custom", path: ["dueDate"], message: "Bitiş tarihi başlangıçtan önce olamaz" });
    }
  });
export type ProjectInput = z.input<typeof projectSchema>;

export const projectStatusSchema = z.object({
  status: z.enum(PROJECT_STATUSES, { error: "Durum PLANNING, ACTIVE, ON_HOLD veya COMPLETED olmalıdır" }),
});

/** Mevcut fatura / gideri projeye bağlama (null → bağlantıyı kaldır) */
export const projectLinkSchema = z.object({
  projectId: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().max(40).nullable()),
});

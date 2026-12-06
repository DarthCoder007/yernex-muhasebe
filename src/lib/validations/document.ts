import { z } from "zod";
import { DOCUMENT_CATEGORIES } from "@/lib/documents/expiry";
import { dateOnlySchema, optionalText } from "./common";

const emptyToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);

export const documentSchema = z
  .object({
    title: z.string({ error: "Evrak adı girin" }).trim().min(2, "Evrak adı girin").max(200),
    category: z.enum(DOCUMENT_CATEGORIES, { error: "Kategori seçin" }),
    contactId: z.preprocess(emptyToUndefined, z.string().max(40).optional()).transform((v) => v ?? null),
    /** Dosya yüklenmezse harici (https) bağlantı verilebilir. */
    fileUrl: z
      .preprocess(emptyToUndefined, z.url({ protocol: /^https$/, error: "Geçerli bir https bağlantısı girin" }).max(1000).optional())
      .transform((v) => v ?? null),
    issueDate: z.preprocess(emptyToUndefined, dateOnlySchema.optional()).transform((v) => v ?? null),
    expiryDate: z.preprocess(emptyToUndefined, dateOnlySchema.optional()).transform((v) => v ?? null),
    notes: optionalText(2000),
  })
  .superRefine((d, ctx) => {
    if (d.issueDate && d.expiryDate && d.expiryDate < d.issueDate) {
      ctx.addIssue({ code: "custom", path: ["expiryDate"], message: "Bitiş tarihi düzenleme tarihinden önce olamaz" });
    }
  });
export type DocumentInput = z.input<typeof documentSchema>;

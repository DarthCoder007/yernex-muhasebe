import { z } from "zod";
import {
  currencySchema,
  dateOnlySchema,
  formBoolean,
  moneySchema,
  optionalRateSchema,
  optionalText,
  todayIstanbul,
} from "./common";
import { percentSchema, vatRateSchema } from "./invoice";

const emptyToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);

/** Gönderilmezse `undefined` kalan boolean (kategori varsayılanı kullanılır). */
const optionalBoolean = z.preprocess(
  (v) => (v === undefined || v === null || v === "" ? undefined : v === true || v === "true" || v === "on"),
  z.boolean().optional(),
);

export const expenseSchema = z
  .object({
    categoryId: z.string({ error: "Kategori seçin" }).min(1, "Kategori seçin"),
    contactId: z.preprocess(emptyToUndefined, z.string().optional()).transform((v) => v ?? null),
    /** V3 · opsiyonel proje bağlantısı (proje kârlılığı) */
    projectId: z.preprocess(emptyToUndefined, z.string().max(40).optional()).transform((v) => v ?? null),
    documentNumber: optionalText(50),
    expenseDate: z.preprocess((v) => v || todayIstanbul(), dateOnlySchema),
    dueDate: z.preprocess(emptyToUndefined, dateOnlySchema.optional()).transform((v) => v ?? null),
    description: optionalText(500),
    currency: currencySchema.default("TRY"),
    exchangeRate: optionalRateSchema,
    netAmount: moneySchema({ label: "Net tutar" }),
    vatRate: vatRateSchema,
    stopajRate: percentSchema("Stopaj oranı"),
    /** Gönderilmezse kategorinin varsayılan KKEG durumu kullanılır. */
    isKkeg: optionalBoolean,
    receiptImageUrl: z
      .preprocess(emptyToUndefined, z.url({ protocol: /^https?$/, error: "Geçerli bir http(s) bağlantısı girin" }).max(1000).optional())
      .transform((v) => v ?? null),
    /** "Peşin ödendi": gider kaydıyla birlikte seçilen hesaptan ödeme düşülür. */
    paidNow: formBoolean.default(false),
    paymentAccountId: z.preprocess(emptyToUndefined, z.string().optional()).transform((v) => v ?? null),
  })
  .superRefine((d, ctx) => {
    if (d.paidNow && !d.paymentAccountId) {
      ctx.addIssue({ code: "custom", path: ["paymentAccountId"], message: "Ödemenin yapıldığı hesabı seçin" });
    }
    if (d.currency !== "TRY" && !d.exchangeRate) {
      ctx.addIssue({ code: "custom", path: ["exchangeRate"], message: "Dövizli giderde kur zorunludur" });
    }
    if (d.dueDate && d.dueDate < d.expenseDate) {
      ctx.addIssue({ code: "custom", path: ["dueDate"], message: "Vade tarihi gider tarihinden önce olamaz" });
    }
  })
  .transform((d) => ({ ...d, exchangeRate: d.currency === "TRY" ? "1" : d.exchangeRate! }));

export type ExpenseInput = z.input<typeof expenseSchema>;

export const expenseListQuerySchema = z.object({
  categoryId: z.string().optional().transform((v) => v || undefined),
  kkeg: z
    .string()
    .optional()
    .transform((v) => (v === "1" || v === "true" ? true : undefined)),
  status: z
    .string()
    .optional()
    .transform((v) => {
      const u = v?.toUpperCase();
      return u === "ODENMEDI" || u === "KISMI_ODENDI" || u === "ODENDI" ? u : undefined;
    }),
  q: z.string().trim().max(100).optional().transform((v) => v || undefined),
  page: z.coerce.number().int().min(1).catch(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).catch(25).default(25),
});
export type ExpenseListQuery = z.input<typeof expenseListQuerySchema>;

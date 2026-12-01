import { z } from "zod";
import { isValidTrIban, normalizeIban } from "./iban";
import {
  currencySchema,
  dateOnlySchema,
  moneySchema,
  optionalMoneySchema,
  optionalRateSchema,
  optionalText,
  todayIstanbul,
} from "./common";

export const ACCOUNT_TYPES = [
  { value: "KASA", label: "Kasa" },
  { value: "BANKA", label: "Banka Hesabı" },
  { value: "KREDI_KARTI", label: "Şirket Kredi Kartı" },
  { value: "POS", label: "POS Hesabı" },
] as const;

export type AccountTypeValue = (typeof ACCOUNT_TYPES)[number]["value"];

export const CURRENCY_OPTIONS = [
  { value: "TRY", label: "Türk Lirası (TRY)" },
  { value: "USD", label: "ABD Doları (USD)" },
  { value: "EUR", label: "Euro (EUR)" },
] as const;

export const accountSchema = z
  .object({
    name: z.string().trim().min(2, "Hesap adı en az 2 karakter olmalıdır").max(100),
    type: z.enum(["KASA", "BANKA", "KREDI_KARTI", "POS"], { error: "Hesap türü seçin" }),
    currency: currencySchema.default("TRY"),
    bankName: optionalText(100),
    iban: z
      .string()
      .nullish()
      .transform((v) => (v ? normalizeIban(v) : null))
      .refine((v) => v === null || isValidTrIban(v), "Geçersiz IBAN (TR ile başlayan 26 karakter olmalı)"),
    // İşaretli: kredi kartı borcu negatif girilir. Boşsa 0.
    openingBalance: optionalMoneySchema("0.00", { allowZero: true, allowNegative: true, label: "Açılış bakiyesi" }),
  })
  .superRefine((d, ctx) => {
    if (d.type === "BANKA" && !d.iban) {
      ctx.addIssue({ code: "custom", path: ["iban"], message: "Banka hesabı için IBAN zorunludur" });
    }
    if (d.type === "BANKA" && !d.bankName) {
      ctx.addIssue({ code: "custom", path: ["bankName"], message: "Banka adı zorunludur" });
    }
    if (d.type === "KASA" && d.openingBalance.startsWith("-")) {
      ctx.addIssue({ code: "custom", path: ["openingBalance"], message: "Kasa bakiyesi negatif olamaz" });
    }
  })
  .transform((d) => ({
    ...d,
    // IBAN yalnızca banka ve POS hesaplarında anlamlıdır.
    iban: d.type === "BANKA" || d.type === "POS" ? d.iban : null,
  }));

export type AccountInput = z.input<typeof accountSchema>;

export const transferSchema = z
  .object({
    sourceAccountId: z.string({ error: "Kaynak hesap seçin" }).min(1, "Kaynak hesap seçin"),
    targetAccountId: z.string({ error: "Hedef hesap seçin" }).min(1, "Hedef hesap seçin"),
    amount: moneySchema({ label: "Tutar" }),
    // Farklı para birimli hesaplarda: hedef tutar veya parite kuru (en az biri) gerekir.
    targetAmount: optionalMoneySchema(null, { label: "Hedef tutar" }),
    exchangeRate: optionalRateSchema,
    fee: optionalMoneySchema("0.00", { allowZero: true, label: "Masraf" }),
    transactionDate: z.preprocess((v) => (v ? v : todayIstanbul()), dateOnlySchema),
    description: optionalText(500),
    referenceNo: optionalText(100),
  })
  .refine((d) => d.sourceAccountId !== d.targetAccountId, {
    path: ["targetAccountId"],
    message: "Kaynak ve hedef hesap aynı olamaz",
  });

export type TransferInput = z.input<typeof transferSchema>;

export const transactionListQuerySchema = z.object({
  accountId: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).catch(50).default(50),
});

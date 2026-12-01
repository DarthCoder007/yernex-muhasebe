/**
 * YERNEX AI — istemci ve sunucu arasında paylaşılan tipler.
 * Kural tabanlı ayrıştırıcı ve LLM aynı `ParsedIntent` şeklini üretir; servis bunu
 * şirket verisiyle eşleştirip istemciye `AiResponse` döner.
 */
import { z } from "zod";
import type { CurrencyCode } from "@/lib/money";

export const AI_INTENTS = ["CREATE_INVOICE", "ADD_EXPENSE", "ADD_CONTACT", "RECORD_TRANSFER", "QUERY_FINANCIALS", "UNKNOWN"] as const;
export type AiIntent = (typeof AI_INTENTS)[number];

/** Canlı veriyle yanıtlanan sorgular + kısa vergi mevzuatı soruları. */
export const AI_QUERIES = ["VAT", "OVERDUE", "CASHFLOW", "RUNWAY", "KKEG", "CASH", "TAX_QA"] as const;
export type AiQuery = (typeof AI_QUERIES)[number];

/** Paneldeki hızlı komutlar (doğrudan sorguya gider, ayrıştırma yapılmaz). */
export const AI_COMMANDS = ["VAT", "OVERDUE", "CASHFLOW", "KKEG"] as const;
export type AiCommand = (typeof AI_COMMANDS)[number];

/**
 * Ayrıştırma çıktısı (düz şema: LLM structured output ile birebir aynı).
 * Tutarlar "1234.50" biçiminde ondalık metin; bilinmeyen alanlar null.
 */
export const parsedIntentSchema = z.object({
  intent: z.enum(AI_INTENTS),
  query: z.enum(AI_QUERIES).nullable(),
  contactName: z.string().nullable(),
  contactType: z.enum(["MUSTERI", "TEDARIKCI", "HER_IKISI"]).nullable(),
  taxNumber: z.string().nullable(),
  direction: z.enum(["SATIS", "ALIS"]).nullable(),
  description: z.string().nullable(),
  quantity: z.string().nullable(),
  amount: z.string().nullable(),
  currency: z.enum(["TRY", "USD", "EUR"]).nullable(),
  vatRate: z.number().nullable(),
  vatIncluded: z.boolean().nullable(),
  categoryName: z.string().nullable(),
  kkegHint: z.boolean().nullable(),
  paidNow: z.boolean().nullable(),
  sourceAccount: z.string().nullable(),
  targetAccount: z.string().nullable(),
  answer: z.string().nullable(),
});
export type ParsedIntent = z.infer<typeof parsedIntentSchema>;

export function emptyIntent(intent: AiIntent = "UNKNOWN"): ParsedIntent {
  return {
    intent,
    query: null,
    contactName: null,
    contactType: null,
    taxNumber: null,
    direction: null,
    description: null,
    quantity: null,
    amount: null,
    currency: null,
    vatRate: null,
    vatIncluded: null,
    categoryName: null,
    kkegHint: null,
    paidNow: null,
    sourceAccount: null,
    targetAccount: null,
    answer: null,
  };
}

// -----------------------------------------------------------------------------
// Form ön doldurma (istemci formları bu alanları okur; tutarlar TR girişi "1234,50")
// -----------------------------------------------------------------------------

export type InvoicePrefill = {
  direction: "SATIS" | "ALIS";
  contactId?: string;
  itemName?: string;
  quantity?: string;
  unitPrice?: string;
  currency?: CurrencyCode;
  vatRate?: string;
};

export type ExpensePrefill = {
  categoryId?: string;
  description?: string;
  netAmount?: string;
  currency?: CurrencyCode;
  vatRate?: string;
  isKkeg?: boolean;
  paidNow?: boolean;
};

export type ContactPrefill = {
  name?: string;
  type?: "MUSTERI" | "TEDARIKCI" | "HER_IKISI";
  taxNumber?: string;
};

export type TransferPrefill = {
  amount?: string;
  sourceAccountId?: string;
  targetAccountId?: string;
  description?: string;
};

export type AiFormAction =
  | { kind: "invoice"; route: string; prefill: InvoicePrefill }
  | { kind: "expense"; route: "/giderler"; prefill: ExpensePrefill }
  | { kind: "contact"; route: "/cariler"; prefill: ContactPrefill }
  | { kind: "transfer"; route: "/kasa-banka"; prefill: TransferPrefill };

/** Yazma aksiyonları otomatik yönlendirir; `navigate` yalnızca "Ekranı aç" bağlantısıdır. */
export type AiAction = (AiFormAction & { auto: true }) | { kind: "navigate"; route: string; label: string; auto: false };

export type AiResponse = {
  intent: AiIntent;
  query: AiQuery | null;
  source: "llm" | "rules";
  reply: string;
  /** Sohbet balonundaki en fazla 3 kısa madde */
  steps: string[];
  action: AiAction | null;
  /** Sorgu sonuçlarının ham değerleri (TL, "1234.50") — test ve istemci için */
  data?: Record<string, string | number | null>;
  /** İzleyici rolündeki kullanıcının yazma isteği reddedildi */
  denied?: boolean;
};

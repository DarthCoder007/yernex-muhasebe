/**
 * YERNEX AI — LLM modu (ANTHROPIC_API_KEY tanımlıysa).
 *
 * Claude, mesajı structured output ile `ParsedIntent` şemasına çevirir; şirketin
 * cari / kategori / hesap adları bağlam olarak verilir. Rakam üretmez: finansal
 * sorgular servis katmanında report.service ile canlı veriden yanıtlanır.
 * Hata, ret veya geçersiz çıktıda null döner → kural tabanlı ayrıştırıcıya düşülür.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { parsedIntentSchema, type ParsedIntent } from "@/lib/ai/types";
import type { ParseContext } from "@/lib/ai/intent-parser";

/**
 * Varsayılan model Claude Sonnet 5.5 (AI_MODEL ile değiştirilebilir).
 * Not: claude-sonnet-4-20250514 15.06.2026'da emekliye ayrıldı; o kimlik artık hata döndürür.
 */
export const AI_MODEL = process.env.AI_MODEL?.trim() || "claude-sonnet-5-5";

/** Sunucu taraflı yedek model (server-side fallback) yalnızca bu ailelerde destekleniyor. */
export function supportsServerFallback(model: string) {
  return /^claude-(opus-5|fable-5|mythos-5)/.test(model);
}

/**
 * YERNEX_AI_OFFLINE=true → Anthropic'e hiç istek atılmaz; YERNEX AI deterministik Türkçe
 * ayrıştırıcıyla (kural tabanlı) yanıt verir. Demo/test oturumlarında bakiye harcamamak için.
 */
export function llmEnabled() {
  if (/^(1|true|yes)$/i.test(process.env.YERNEX_AI_OFFLINE?.trim() ?? "")) return false;
  return !!process.env.ANTHROPIC_API_KEY?.trim();
}

const SYSTEM_PROMPT = `Sen YERNEX AI'sın: Türkiye'deki startup ve KOBİ'ler için ön muhasebe uygulaması YERNEX'in finans asistanısın.
Görevin, kullanıcının Türkçe mesajını tek bir niyete ve form alanlarına çevirmek. Uygulama bu çıktıyla ilgili formu açıp ön dolduracak; kullanıcı kaydetmeden önce kontrol edecek.

Niyetler:
- CREATE_INVOICE: fatura kesme/oluşturma. direction: satış için SATIS, alış/gelen fatura için ALIS. description = kalem adı (ör. "Danışmanlık hizmeti"). amount = birim fiyat, quantity = miktar.
- ADD_EXPENSE: gider/fiş/harcama kaydı. categoryName listeden seçilir. kkegHint: vergi cezası, gecikme zammı, bağış gibi kanunen kabul edilmeyen giderse true. paidNow: ödendiyse true, vadeli/borçsa false, belirsizse null.
- ADD_CONTACT: yeni müşteri/tedarikçi kartı. contactName = unvan (kullanıcının yazdığı gibi), contactType, taxNumber (10 haneli VKN veya 11 haneli TCKN).
- RECORD_TRANSFER: hesaplar arası virman. sourceAccount / targetAccount listeden.
- QUERY_FINANCIALS: soru. query: VAT (bu ayki KDV), OVERDUE (vadesi geçen alacaklar), CASHFLOW (nakit akışı tahmini), RUNWAY (burn/runway), KKEG (KKEG toplamı), CASH (nakit/bakiye), TAX_QA (genel vergi mevzuatı sorusu).
- UNKNOWN: hiçbiri değilse.

Kurallar:
- Şirkete ait rakam UYDURMA; canlı rakamları uygulama hesaplar. Yalnızca TAX_QA için "answer" alanına en fazla 3 cümlelik, güncel Türk vergi mevzuatına uygun kısa bir Türkçe yanıt yaz; emin değilsen mali müşavire yönlendir.
- contactName (fatura/gider için), categoryName, sourceAccount, targetAccount değerleri verilen listelerdeki adlarla birebir aynı olmalı; eşleşme yoksa null (ADD_CONTACT hariç).
- amount ve quantity nokta ondalıklı düz sayı metni: "15000.00", "2". "5 bin" = "5000.00".
- vatRate yalnızca 0, 1, 10 veya 20. vatIncluded: "KDV dahil" ise true, "+KDV / KDV hariç" ise false, belirtilmemişse null.
- currency: TRY, USD veya EUR; belirtilmemişse null.
- İlgisiz alanlar null.`;

type LlmClient = Pick<Anthropic, "beta">;

let cached: Anthropic | null = null;
function defaultClient() {
  cached ??= new Anthropic({ timeout: 30_000, maxRetries: 1 });
  return cached;
}

/** Canlı şirket özeti (ai-assistant.service'te üretilir) — ikinci sistem bloğu olarak eklenir. */
function buildSystem(companyContext?: string) {
  const blocks: { type: "text"; text: string; cache_control?: { type: "ephemeral" } }[] = [
    { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
  ];
  if (companyContext?.trim()) {
    blocks.push({
      type: "text",
      text: `Şirketin canlı finansal özeti (uygulama tarafından hesaplandı; TAX_QA yanıtlarında şirkete özel bağlam için kullanabilirsin, yeni rakam uydurma):
<canli_ozet>
${companyContext}
</canli_ozet>`,
    });
  }
  return blocks;
}

function buildUserContent(message: string, ctx: ParseContext, today: string) {
  const context = {
    bugun: today,
    cariler: ctx.contacts.slice(0, 200).map((c) => ({ ad: c.name, tip: c.type })),
    giderKategorileri: ctx.categories.map((c) => c.name),
    hesaplar: ctx.accounts.map((a) => ({ ad: a.name, tur: a.type })),
  };
  return `<sirket_baglami>\n${JSON.stringify(context)}\n</sirket_baglami>\n\n<kullanici_mesaji>\n${message}\n</kullanici_mesaji>`;
}

/** LLM çıktısını savunmacı biçimde temizler (geçersiz oran/tutar → null). */
export function sanitizeLlmIntent(p: ParsedIntent): ParsedIntent {
  const num = (v: string | null) => (v && /^\d+(\.\d+)?$/.test(v.trim()) ? v.trim() : null);
  return {
    ...p,
    amount: num(p.amount),
    quantity: num(p.quantity),
    vatRate: p.vatRate !== null && [0, 1, 10, 20].includes(p.vatRate) ? p.vatRate : null,
    taxNumber: p.taxNumber && /^\d{10,11}$/.test(p.taxNumber.replace(/\s/g, "")) ? p.taxNumber.replace(/\s/g, "") : null,
    answer: p.answer?.slice(0, 800) ?? null,
  };
}

export async function parseWithLlm(
  message: string,
  ctx: ParseContext,
  today: string,
  client: LlmClient = defaultClient(),
  options: { companyContext?: string; model?: string } = {},
): Promise<ParsedIntent | null> {
  const model = options.model ?? AI_MODEL;
  try {
    const res = await client.beta.messages.parse({
      model,
      max_tokens: 4096,
      // Güvenlik sınıflandırıcısı reddederse istek sunucu tarafında yedek modelle tekrarlanır (destekleyen modellerde).
      ...(supportsServerFallback(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      output_config: { effort: "low", format: betaZodOutputFormat(parsedIntentSchema) },
      system: buildSystem(options.companyContext),
      messages: [{ role: "user", content: buildUserContent(message, ctx, today) }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) return null;
    return sanitizeLlmIntent(res.parsed_output);
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) console.error("[ai] ANTHROPIC_API_KEY geçersiz; kural tabanlı moda düşülüyor.");
    else if (err instanceof Anthropic.RateLimitError) console.warn("[ai] Hız sınırı; kural tabanlı moda düşülüyor.");
    else if (err instanceof Anthropic.APIError) console.error(`[ai] API hatası ${err.status}; kural tabanlı moda düşülüyor.`);
    else console.error("[ai] LLM çağrısı başarısız; kural tabanlı moda düşülüyor.", err);
    return null;
  }
}

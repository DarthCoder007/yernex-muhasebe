/**
 * YERNEX AI — Claude Vision ile fiş / fatura okuma (V2.1-B1).
 *
 * Görsel (JPG/PNG/WEBP) `image`, PDF `document` bloğu olarak gönderilir; çıktı yapılandırılmış
 * şemadır (`receiptExtractionSchema`). Hata, ret veya geçersiz çıktıda null döner; çağıran servis
 * kullanıcıya düzenli bir uyarı gösterir ve form elle doldurulur.
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { receiptExtractionSchema, type ReceiptExtraction } from "@/lib/receipt/receipt-parse";
import { AI_MODEL } from "./ai-llm";

type VisionClient = { messages: Pick<Anthropic["messages"], "parse"> };

export type VisionMime = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";

let cached: Anthropic | null = null;
function defaultClient() {
  cached ??= new Anthropic({ timeout: 60_000, maxRetries: 1 });
  return cached;
}

const RECEIPT_SYSTEM = `Sen YERNEX'in belge okuma uzmanısın. Türkiye'deki yazar kasa fişlerini, e-Arşiv / e-Fatura çıktılarını, gider pusulalarını ve serbest meslek makbuzlarını okursun.

Kurallar:
- Yalnızca belgede GÖRDÜĞÜN değerleri yaz; okunamayan alanı null bırak, tahmin etme.
- Tutarlar nokta ondalıklı sayı: "1.250,50" → 1250.5. Para birimi belirtilmemişse TRY.
- netAmount = KDV hariç toplam (matrah), vatAmount = toplam KDV ("TOPKDV", "KDV TUTARI"), totalAmount = genel toplam ("TOPLAM", "ÖDENECEK").
- Fişte yalnızca KDV dahil tutar ve oran varsa netAmount'u null bırakabilirsin; uygulama hesaplar.
- vatRate: belgede yazan oranı yaz (güncel oranlar 0, 1, 10, 20); uygulama geçerliliğini tutarlarla doğrular.
- Birden fazla KDV oranı varsa en yüksek tutarlı oranı vatRate'e yaz ve hasMultipleVatRates = true.
- date: belgedeki düzenleme tarihi, YYYY-MM-DD.
- taxId: SATICININ VKN'si (10 hane) veya TCKN'si (11 hane). Alıcının numarasını yazma.
- suggestedCategory: verilen kategori listesinden birebir bir ad veya null.
- isKkegLikely: trafik/vergi cezası, gecikme zammı, bağış, kişisel harcama (giyim, kozmetik, market alışverişi gibi şirket faaliyetiyle ilgisiz) ise true; kkegReason'a kısa Türkçe gerekçe yaz.
- PDF'te birden fazla sayfa varsa yalnızca ilk sayfadaki belgeyi oku.
- confidence: görüntü kalitesi ve alanların okunabilirliğine göre 0–1.`;

export async function extractReceiptWithClaude(
  file: { data: Buffer; mime: VisionMime },
  ctx: { categories: string[]; today: string },
  client: VisionClient = defaultClient(),
  options: { model?: string } = {},
): Promise<ReceiptExtraction | null> {
  const data = file.data.toString("base64");
  const docBlock =
    file.mime === "application/pdf"
      ? ({ type: "document", source: { type: "base64", media_type: "application/pdf", data } } as const)
      : ({ type: "image", source: { type: "base64", media_type: file.mime, data } } as const);
  try {
    const res = await client.messages.parse({
      model: options.model ?? AI_MODEL,
      max_tokens: 2_000,
      system: RECEIPT_SYSTEM,
      output_config: { effort: "low", format: zodOutputFormat(receiptExtractionSchema) },
      messages: [
        {
          role: "user",
          content: [
            docBlock,
            {
              type: "text",
              text: `<baglam>\nBugün: ${ctx.today}\nŞirketin gider kategorileri: ${ctx.categories.join(" | ")}\n</baglam>\nBu belgeyi oku ve alanları doldur.`,
            },
          ],
        },
      ],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) return null;
    return res.parsed_output;
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) console.error("[ai:receipt] ANTHROPIC_API_KEY geçersiz.");
    else if (err instanceof Anthropic.APIError) console.error(`[ai:receipt] API hatası ${err.status}.`);
    else console.error("[ai:receipt] çağrı başarısız.", err);
    return null;
  }
}

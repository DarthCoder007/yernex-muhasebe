/**
 * YERNEX AI — karar destek çağrıları (V2.1): pazar & rakip analizi ve risk raporu yorumu.
 *
 * Her iki çağrı da yapılandırılmış çıktı (Zod şeması) kullanır ve hata / ret / geçersiz çıktıda
 * null döner; çağıran servis çevrimdışı şablona veya deterministik sonuca düşer.
 * Anahtar ve çevrimdışı anahtarı `llmEnabled()` (ai-llm.ts) belirler.
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { marketAnalysisResultSchema, type MarketAnalysisInput, type MarketAnalysisResult, type MarketSource } from "@/lib/market/market-analysis";
import { AI_MODEL } from "./ai-llm";

type StrategyClient = { messages: Pick<Anthropic["messages"], "parse"> };

let cached: Anthropic | null = null;
function defaultClient() {
  // Web araması birkaç tur sürebilir: tek istek için 3 dk, 1 yeniden deneme.
  cached ??= new Anthropic({ timeout: 180_000, maxRetries: 1 });
  return cached;
}

function logAiError(scope: string, err: unknown) {
  if (err instanceof Anthropic.AuthenticationError) console.error(`[ai:${scope}] ANTHROPIC_API_KEY geçersiz; çevrimdışı sonuca düşülüyor.`);
  else if (err instanceof Anthropic.RateLimitError) console.warn(`[ai:${scope}] Hız sınırı; çevrimdışı sonuca düşülüyor.`);
  else if (err instanceof Anthropic.APIError) console.error(`[ai:${scope}] API hatası ${err.status}; çevrimdışı sonuca düşülüyor.`);
  else console.error(`[ai:${scope}] çağrı başarısız; çevrimdışı sonuca düşülüyor.`, err);
}

// -----------------------------------------------------------------------------
// Pazar & rakip analizi
// -----------------------------------------------------------------------------

const MARKET_SYSTEM = `Sen YERNEX'in pazar araştırması uzmanısın. Türkiye'deki KOBİ ve startup sahiplerine, sundukları hizmet/ürün için rakip ve fiyat analizi hazırlarsın.

Görev:
1. Hedef pazarda bu hizmeti/ürünü sunan GERÇEK, güncel rakipleri bul (4–8 şirket). Web arama aracın varsa mutlaka kullan: şirket siteleri, fiyat sayfaları, pazar yerleri, sektör haberleri.
2. Her rakip için: ad, resmî web adresi, konum, hizmet içeriği, fiyatlandırma modeli (abonelik / proje / paket / saatlik), bilinen veya tahmini fiyat aralığı, güçlü ve zayıf yön.
3. Pazardaki minimum, ortalama ve premium fiyat bandını hedef pazarın para biriminde (Türkiye için TRY, KDV hariç) özetle.
4. Kullanıcının pazarda ayrışması için TAM OLARAK 3 somut aksiyon öner (fiyat, kanal, paket, hedef müşteri içersin).

Kurallar:
- Şirket, web adresi veya fiyat UYDURMA. Fiyat herkese açık değilse priceRange "Fiyat açıklanmıyor" yaz ve tahminini "(tahmini)" diye işaretle; band tutarını bilmiyorsan null bırak.
- Gerçek şirket bulamadığın yerde örnek/arketip kullanacaksan isExample = true ve adı "Örnek …" ile başlasın.
- Web araması yapamıyorsan bilgilerin bilgi kesim tarihine dayandığını summary'de belirt.
- Tüm metinler Türkçe, kısa ve iş sahibinin anlayacağı dilde olsun.`;

function marketUserPrompt(input: MarketAnalysisInput, today: string) {
  return `<analiz_talebi>
Bugün: ${today}
Hizmet / ürün: ${input.sectorOrService}
Hedef pazar: ${input.targetRegion}
</analiz_talebi>
Yukarıdaki hizmet/ürün için hedef pazardaki rakip ve fiyat analizini hazırla.`;
}

type AnyBlock = { type: string; [k: string]: unknown };

/** Web arama sonuç bloklarından kaynak listesi (tekilleştirilmiş, en fazla 12). */
export function extractSources(content: AnyBlock[]): MarketSource[] {
  const seen = new Set<string>();
  const out: MarketSource[] = [];
  for (const b of content) {
    if (b.type !== "web_search_tool_result" || !Array.isArray(b.content)) continue;
    for (const r of b.content as AnyBlock[]) {
      const url = typeof r.url === "string" ? r.url : null;
      if (r.type !== "web_search_result" || !url || seen.has(url)) continue;
      seen.add(url);
      out.push({ url, title: typeof r.title === "string" && r.title.trim() ? r.title.trim().slice(0, 200) : url });
      if (out.length >= 12) return out;
    }
  }
  return out;
}

/** Yanıt içeriğini bir sonraki isteğe asistan mesajı olarak geri gönderilebilir hale getirir. */
function toParam(block: AnyBlock) {
  const { parsed_output: _ignored, ...rest } = block as AnyBlock & { parsed_output?: unknown };
  void _ignored;
  return rest;
}

const MAX_CONTINUATIONS = 3;

async function runMarketRequest(client: StrategyClient, input: MarketAnalysisInput, today: string, model: string, withWebSearch: boolean) {
  const messages: { role: "user" | "assistant"; content: unknown }[] = [{ role: "user", content: marketUserPrompt(input, today) }];
  const collected: AnyBlock[] = [];
  for (let turn = 0; turn <= MAX_CONTINUATIONS; turn++) {
    const res = await client.messages.parse({
      model,
      max_tokens: 12_000,
      system: MARKET_SYSTEM,
      ...(withWebSearch
        ? { tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 6, user_location: { type: "approximate", country: "TR", timezone: "Europe/Istanbul" } }] }
        : {}),
      output_config: { effort: "medium", format: zodOutputFormat(marketAnalysisResultSchema) },
      messages,
    } as Parameters<StrategyClient["messages"]["parse"]>[0]);
    const content = (res.content ?? []) as unknown as AnyBlock[];
    collected.push(...content);
    // Sunucu araç döngüsü sınıra ulaştıysa (pause_turn) yanıtı geri gönderip devam ettir.
    if (res.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: content.map(toParam) });
      continue;
    }
    if (res.stop_reason === "refusal" || !res.parsed_output) return null;
    return { result: res.parsed_output as MarketAnalysisResult, sources: extractSources(collected) };
  }
  return null;
}

/**
 * Claude ile pazar analizi. Önce web aramasıyla dener; araç bu hesapta/modelde kullanılamıyorsa
 * (400) aramasız tekrar dener. Başka her hata/ret/geçersiz çıktıda null.
 */
export async function analyzeMarketWithClaude(
  input: MarketAnalysisInput,
  today: string,
  client: StrategyClient = defaultClient(),
  options: { model?: string; webSearch?: boolean } = {},
): Promise<{ result: MarketAnalysisResult; sources: MarketSource[]; mode: "AI_WEB" | "AI" } | null> {
  const model = options.model ?? AI_MODEL;
  if (options.webSearch !== false) {
    try {
      const r = await runMarketRequest(client, input, today, model, true);
      if (r) return { ...r, mode: r.sources.length ? "AI_WEB" : "AI" };
      return null;
    } catch (err) {
      if (!(err instanceof Anthropic.BadRequestError)) {
        logAiError("market", err);
        return null;
      }
      console.warn("[ai:market] web araması kullanılamadı; aramasız analiz deneniyor.");
    }
  }
  try {
    const r = await runMarketRequest(client, input, today, model, false);
    return r ? { result: r.result, sources: [], mode: "AI" } : null;
  } catch (err) {
    logAiError("market", err);
    return null;
  }
}

// -----------------------------------------------------------------------------
// Risk raporu yorumu
// -----------------------------------------------------------------------------

const riskNoteSchema = z.object({
  note: z.string().describe("En fazla 4 cümlelik Türkçe yönetici yorumu"),
});

const RISK_SYSTEM = `Sen YERNEX'in finans danışmanısın. Sana bir şirketin uygulama tarafından hesaplanmış finansal risk metrikleri verilecek.
Şirket sahibine en fazla 4 cümlelik, somut ve sakin bir Türkçe yönetici yorumu yaz: en önemli riski, sebebini ve ilk yapılacak işi söyle.
Kurallar: Yalnızca verilen rakamları kullan, yeni rakam UYDURMA. Kesin vergi/hukuk tavsiyesi verme; gerekiyorsa mali müşavire yönlendir.`;

export async function commentRiskWithClaude(
  payload: unknown,
  client: StrategyClient = new Anthropic({ timeout: 30_000, maxRetries: 1 }),
  options: { model?: string } = {},
): Promise<string | null> {
  try {
    const res = await client.messages.parse({
      model: options.model ?? AI_MODEL,
      max_tokens: 2_000,
      system: RISK_SYSTEM,
      output_config: { effort: "low", format: zodOutputFormat(riskNoteSchema) },
      messages: [{ role: "user", content: `<risk_metrikleri>\n${JSON.stringify(payload)}\n</risk_metrikleri>` }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) return null;
    return res.parsed_output.note.trim().slice(0, 900) || null;
  } catch (err) {
    logAiError("risk", err);
    return null;
  }
}

// -----------------------------------------------------------------------------
// V3-5 · What-If senaryo yorumu
// -----------------------------------------------------------------------------

const SCENARIO_SYSTEM = `Sen YERNEX'in finans danışmanısın. Sana bir şirketin gerçek verilerden hesaplanmış nakit tabanı (baseline) ve kullanıcının denediği "What-If" senaryosunun sonucu verilecek.
Şirket sahibine en fazla 5 cümlelik, somut ve sakin bir Türkçe yorum yaz: senaryonun nakit ömrüne etkisini, en büyük kaldıracı ve nakdi korumak için ilk yapılacak işi söyle.
Kurallar: Yalnızca verilen rakamları kullan, yeni rakam UYDURMA. Kesin vergi/hukuk tavsiyesi verme; personel maliyetlerinin tahmini olduğunu unutma.`;

export async function commentScenarioWithClaude(
  payload: unknown,
  client: StrategyClient = new Anthropic({ timeout: 30_000, maxRetries: 1 }),
  options: { model?: string } = {},
): Promise<string | null> {
  try {
    const res = await client.messages.parse({
      model: options.model ?? AI_MODEL,
      max_tokens: 2_000,
      system: SCENARIO_SYSTEM,
      output_config: { effort: "low", format: zodOutputFormat(riskNoteSchema) },
      messages: [{ role: "user", content: `<senaryo>\n${JSON.stringify(payload)}\n</senaryo>` }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) return null;
    return res.parsed_output.note.trim().slice(0, 1200) || null;
  } catch (err) {
    logAiError("scenario", err);
    return null;
  }
}

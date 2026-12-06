import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import {
  buildTemplateAnalysis,
  detectSector,
  marketAnalysisInputSchema,
  normalizeAnalysis,
  safeUrl,
  type MarketAnalysisResult,
} from "@/lib/market/market-analysis";
import { analyzeMarketWithClaude, commentRiskWithClaude, extractSources } from "@/services/ai-strategy";

const input = { sectorOrService: "KOBİ'lere aylık abonelikli ön muhasebe yazılımı", targetRegion: "Türkiye" };

const aiResult: MarketAnalysisResult = {
  summary: "Türkiye'de ön muhasebe yazılımı pazarı rekabetçi.",
  competitors: [
    {
      name: "Rakip Yazılım A.Ş.",
      website: "rakip.example.com",
      location: "İstanbul",
      services: "Bulut ön muhasebe, e-Fatura",
      pricingModel: "Aylık abonelik",
      priceRange: "500 – 1.500 ₺ / ay",
      strengths: "Entegrasyonlar",
      weaknesses: "Destek yavaş",
      isExample: false,
    },
  ],
  pricing: {
    currency: "TRY",
    unit: "aylık abonelik",
    minimum: { amount: 400, label: "Giriş" },
    average: { amount: 1200, label: "Orta" },
    premium: { amount: 4000, label: "Kurumsal" },
    positioning: "Orta bant kalabalık.",
  },
  strategy: [
    { title: "A", detail: "a", horizon: "0–30 gün" },
    { title: "B", detail: "b", horizon: "1–3 ay" },
    { title: "C", detail: "c", horizon: "1–3 ay" },
  ],
};

const webContent = [
  { type: "server_tool_use", id: "srv_1", name: "web_search", input: { query: "ön muhasebe yazılımı fiyat" } },
  {
    type: "web_search_tool_result",
    tool_use_id: "srv_1",
    content: [
      { type: "web_search_result", url: "https://rakip.example.com/fiyat", title: "Fiyatlar" },
      { type: "web_search_result", url: "https://rakip.example.com/fiyat", title: "Tekrar" },
      { type: "web_search_result", url: "https://diger.example.com", title: "" },
    ],
  },
  { type: "text", text: "{}", parsed_output: aiResult },
];

const fakeClient = (...responses: unknown[]) => {
  const parse = vi.fn();
  for (const r of responses) {
    if (r instanceof Error) parse.mockRejectedValueOnce(r);
    else parse.mockResolvedValueOnce(r);
  }
  return { client: { messages: { parse } }, parse };
};

describe("giriş doğrulama", () => {
  it("hedef pazar boşsa Türkiye; kısa tanım reddedilir", () => {
    expect(marketAnalysisInputSchema.parse({ sectorOrService: "  web tasarım  ", targetRegion: "" })).toEqual({
      sectorOrService: "web tasarım",
      targetRegion: "Türkiye",
    });
    expect(marketAnalysisInputSchema.parse({ sectorOrService: "web tasarım" }).targetRegion).toBe("Türkiye");
    expect(marketAnalysisInputSchema.safeParse({ sectorOrService: "ab" }).success).toBe(false);
  });
});

describe("sektör tespiti", () => {
  it("anahtar kelimeye göre profil", () => {
    expect(detectSector(input.sectorOrService).key).toBe("SAAS");
    expect(detectSector("Butik restoran ve kafe").key).toBe("FOOD");
    expect(detectSector("Hukuk danışmanlığı").key).toBe("CONSULTING");
    expect(detectSector("Sosyal medya ajansı").key).toBe("AGENCY");
    expect(detectSector("Özel ders ve kurs").key).toBe("EDUCATION");
    expect(detectSector("zzz").key).toBe("GENERAL");
    // "Butik" içindeki "ik" İK (insan kaynakları) kısaltması sanılmamalı
    expect(detectSector("Butik otel").key).toBe("GENERAL");
    expect(detectSector("İK danışmanlığı").key).toBe("CONSULTING");
    // Ünsüz yumuşaması: içerik → içeriği, koçluk → koçluğu
    expect(detectSector("Instagram içeriği üretimi").key).toBe("AGENCY");
    expect(detectSector("Kariyer koçluğu").key).toBe("EDUCATION");
  });
});

describe("çevrimdışı şablon analiz", () => {
  const t = buildTemplateAnalysis(input);
  it("3 bölümün hepsi dolu: rakipler, fiyat bandı, 3 strateji", () => {
    expect(t.competitors.length).toBeGreaterThanOrEqual(3);
    expect(t.pricing.minimum.amount).not.toBeNull();
    expect(t.strategy).toHaveLength(3);
    expect(t.summary).toContain("Türkiye");
  });
  it("rakipler gerçek şirket gibi sunulmaz: hepsi 'Örnek', web adresi yok", () => {
    expect(t.competitors.every((c) => c.isExample && c.name.startsWith("Örnek") && c.website === null)).toBe(true);
  });
  it("fiyat bantları minimum ≤ ortalama ≤ premium, TRY", () => {
    const { minimum, average, premium, currency } = t.pricing;
    expect(currency).toBe("TRY");
    expect(minimum.amount!).toBeLessThan(average.amount!);
    expect(average.amount!).toBeLessThan(premium.amount!);
  });
  it("şablon kendi normalizasyonundan değişmeden geçer", () => {
    expect(normalizeAnalysis(t, t)).toEqual(t);
  });
});

describe("normalizeAnalysis (LLM çıktısı savunması)", () => {
  const fb = buildTemplateAnalysis(input);
  it("eksik stratejiyi şablonun en öncelikli maddeleriyle 3'e tamamlar, fazlasını keser", () => {
    expect(normalizeAnalysis({ ...aiResult, strategy: aiResult.strategy.slice(0, 1) }, fb).strategy.map((s) => s.title)).toEqual([
      "A",
      fb.strategy[0].title,
      fb.strategy[1].title,
    ]);
    const many = [...aiResult.strategy, { title: "D", detail: "d", horizon: "x" }];
    expect(normalizeAnalysis({ ...aiResult, strategy: many }, fb).strategy).toHaveLength(3);
  });
  it("URL: şemasız alan adı https'e çevrilir; javascript: reddedilir", () => {
    expect(safeUrl("rakip.example.com")).toBe("https://rakip.example.com/");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("ftp://x.com")).toBeNull();
    const c = normalizeAnalysis({ ...aiResult, competitors: [{ ...aiResult.competitors[0], website: "javascript:alert(1)" }] }, fb).competitors[0];
    expect(c.website).toBeNull();
  });
  it("ters sıralı bantları düzeltir; negatif tutar null olur", () => {
    const bad = { ...aiResult.pricing, minimum: { amount: 9000, label: "x" }, average: { amount: 5000, label: "y" }, premium: { amount: 1000, label: "z" } };
    const p = normalizeAnalysis({ ...aiResult, pricing: bad }, fb).pricing;
    expect([p.minimum.amount, p.average.amount, p.premium.amount]).toEqual([1000, 5000, 9000]);
    const neg = normalizeAnalysis({ ...aiResult, pricing: { ...aiResult.pricing, minimum: { amount: -5, label: "" } } }, fb).pricing;
    expect(neg.minimum.amount).toBeNull();
    expect(neg.minimum.label).toBe(fb.pricing.minimum.label);
  });
  it("rakip yoksa şablon rakipleri, 8'den fazlaysa ilk 8", () => {
    expect(normalizeAnalysis({ ...aiResult, competitors: [] }, fb).competitors).toEqual(fb.competitors);
    const ten = Array.from({ length: 10 }, (_, i) => ({ ...aiResult.competitors[0], name: `R${i}` }));
    expect(normalizeAnalysis({ ...aiResult, competitors: ten }, fb).competitors).toHaveLength(8);
  });
});

describe("analyzeMarketWithClaude", () => {
  it("web araması: AI_WEB modu, tekilleştirilmiş kaynaklar, web_search aracı istenir", async () => {
    const { client, parse } = fakeClient({ stop_reason: "end_turn", parsed_output: aiResult, content: webContent });
    const r = await analyzeMarketWithClaude(input, "2026-12-06", client as never, { model: "claude-sonnet-5-5" });
    expect(r?.mode).toBe("AI_WEB");
    expect(r?.result.competitors[0].name).toBe("Rakip Yazılım A.Ş.");
    expect(r?.sources).toEqual([
      { url: "https://rakip.example.com/fiyat", title: "Fiyatlar" },
      { url: "https://diger.example.com", title: "https://diger.example.com" },
    ]);
    const req = parse.mock.calls[0][0];
    expect(req.tools[0]).toMatchObject({ type: "web_search_20260209", name: "web_search" });
    expect(req.output_config.format).toBeDefined();
    expect(req.messages[0].content).toContain(input.sectorOrService);
  });

  it("pause_turn: yanıt asistan mesajı olarak geri gönderilip devam ettirilir (parsed_output temizlenir)", async () => {
    const { client, parse } = fakeClient(
      { stop_reason: "pause_turn", parsed_output: null, content: webContent.slice(0, 2) },
      { stop_reason: "end_turn", parsed_output: aiResult, content: [{ type: "text", text: "{}", parsed_output: aiResult }] },
    );
    const r = await analyzeMarketWithClaude(input, "2026-12-06", client as never);
    expect(parse).toHaveBeenCalledTimes(2);
    expect(r?.mode).toBe("AI_WEB"); // ilk turun arama sonuçları kaynak olarak korunur
    const second = parse.mock.calls[1][0];
    expect(second.messages).toHaveLength(2);
    expect(second.messages[1].role).toBe("assistant");
    expect(JSON.stringify(second.messages[1].content)).not.toContain("parsed_output");
  });

  it("web araması kullanılamazsa (400) aramasız tekrar dener → AI modu", async () => {
    const bad = new Anthropic.BadRequestError(400, { type: "error" }, "web search not enabled", new Headers());
    const { client, parse } = fakeClient(bad, { stop_reason: "end_turn", parsed_output: aiResult, content: [] });
    const r = await analyzeMarketWithClaude(input, "2026-12-06", client as never);
    expect(r?.mode).toBe("AI");
    expect(r?.sources).toEqual([]);
    expect(parse.mock.calls[1][0].tools).toBeUndefined();
  });

  it("ret veya diğer hatalarda null (şablona düşülür); başka hata tekrar denenmez", async () => {
    const refusal = fakeClient({ stop_reason: "refusal", parsed_output: null, content: [] });
    expect(await analyzeMarketWithClaude(input, "2026-12-06", refusal.client as never)).toBeNull();
    const boom = fakeClient(new Error("ağ hatası"));
    expect(await analyzeMarketWithClaude(input, "2026-12-06", boom.client as never)).toBeNull();
    expect(boom.parse).toHaveBeenCalledTimes(1);
  });

  it("webSearch: false → doğrudan aramasız", async () => {
    const { client, parse } = fakeClient({ stop_reason: "end_turn", parsed_output: aiResult, content: [] });
    expect((await analyzeMarketWithClaude(input, "2026-12-06", client as never, { webSearch: false }))?.mode).toBe("AI");
    expect(parse.mock.calls[0][0].tools).toBeUndefined();
  });

  it("extractSources en fazla 12 kaynak döner", () => {
    const many = [{ type: "web_search_tool_result", content: Array.from({ length: 20 }, (_, i) => ({ type: "web_search_result", url: `https://s${i}.com`, title: `S${i}` })) }];
    expect(extractSources(many)).toHaveLength(12);
  });
});

describe("commentRiskWithClaude", () => {
  it("yorumu kırpar; hata veya retde null", async () => {
    const ok = fakeClient({ stop_reason: "end_turn", parsed_output: { note: "  Nakit ömrü kısa.  " } });
    expect(await commentRiskWithClaude({ skor: 70 }, ok.client as never)).toBe("Nakit ömrü kısa.");
    expect(await commentRiskWithClaude({}, fakeClient(new Error("x")).client as never)).toBeNull();
    expect(await commentRiskWithClaude({}, fakeClient({ stop_reason: "refusal", parsed_output: null }).client as never)).toBeNull();
  });
});

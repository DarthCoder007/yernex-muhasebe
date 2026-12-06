/**
 * Pazar & Rakip Analizi — ortak şema, çevrimdışı şablon ve normalizasyon (SAF; ağ / veritabanı yok).
 *
 * Aynı `MarketAnalysisResult` şekli üç kaynaktan gelir:
 *  - AI_WEB   → Claude + web arama (güncel rakip ve fiyat bilgisi, kaynak URL'leriyle)
 *  - AI       → Claude, web araması kullanılamadığında (model bilgisiyle; tahmin olarak işaretli)
 *  - TEMPLATE → ANTHROPIC_API_KEY yok / YERNEX_AI_OFFLINE / hata: sektöre göre şablon
 *               (rakipler GERÇEK ŞİRKET DEĞİL, "Örnek" arketiplerdir; fiyatlar kaba tahmindir)
 */
import { z } from "zod";

export const MARKET_MODES = ["AI_WEB", "AI", "TEMPLATE"] as const;
export type MarketMode = (typeof MARKET_MODES)[number];

/** LLM yapılandırılmış çıktı şeması (structured outputs). Uzunluk/adet sınırları normalize'da uygulanır. */
export const competitorSchema = z.object({
  name: z.string().describe("Rakip şirket / marka adı"),
  website: z.string().nullable().describe("Resmî web adresi (https://…); bilinmiyorsa null"),
  location: z.string().nullable().describe("Merkez / hizmet verdiği şehir veya bölge"),
  services: z.string().describe("Sunduğu hizmet / ürün içeriği, 1–2 cümle"),
  pricingModel: z.string().describe("Abonelik, proje bazlı, paket, saatlik, komisyon …"),
  priceRange: z.string().describe("Bilinen veya tahmini fiyat aralığı; açıklanmıyorsa 'Fiyat açıklanmıyor'"),
  strengths: z.string().describe("Öne çıkan güçlü yönü"),
  weaknesses: z.string().describe("Zayıf yönü / boşluk"),
  isExample: z.boolean().describe("Gerçek bir şirket değil de örnek/arketip ise true"),
});

const bandSchema = z.object({
  amount: z.number().nullable().describe("Temsili tutar (para biriminde, KDV hariç); bilinmiyorsa null"),
  label: z.string().describe("Kısa açıklama, ör. '1.500 – 3.000 ₺ / ay'"),
});

export const pricingSchema = z.object({
  currency: z.enum(["TRY", "USD", "EUR"]),
  unit: z.string().describe("Fiyatın birimi: 'aylık abonelik', 'proje başı', 'kişi başı' …"),
  minimum: bandSchema,
  average: bandSchema,
  premium: bandSchema,
  positioning: z.string().describe("Fiyat & konumlandırma karşılaştırmasının 2–3 cümlelik özeti"),
});

export const strategyItemSchema = z.object({
  title: z.string().describe("Aksiyonun kısa başlığı"),
  detail: z.string().describe("Somut, uygulanabilir açıklama (rakam/fiyat/kanal içersin)"),
  horizon: z.string().describe("Zaman ufku: '0–30 gün', '1–3 ay' …"),
});

export const marketAnalysisResultSchema = z.object({
  summary: z.string().describe("Pazarın 2–3 cümlelik özeti"),
  competitors: z.array(competitorSchema),
  pricing: pricingSchema,
  strategy: z.array(strategyItemSchema).describe("Tam olarak 3 somut aksiyon"),
});

export type Competitor = z.infer<typeof competitorSchema>;
export type PricingSummary = z.infer<typeof pricingSchema>;
export type StrategyItem = z.infer<typeof strategyItemSchema>;
export type MarketAnalysisResult = z.infer<typeof marketAnalysisResultSchema>;
export type MarketSource = { title: string; url: string };

export const marketAnalysisInputSchema = z.object({
  sectorOrService: z
    .string({ error: "Hizmet / ürün tanımı zorunludur" })
    .trim()
    .min(3, "En az 3 karakter girin")
    .max(300, "En fazla 300 karakter"),
  targetRegion: z
    .string()
    .trim()
    .max(80, "En fazla 80 karakter")
    .optional()
    .transform((v) => (v && v.length >= 2 ? v : "Türkiye")),
});
export type MarketAnalysisInput = z.output<typeof marketAnalysisInputSchema>;

// -----------------------------------------------------------------------------
// Çevrimdışı şablon
// -----------------------------------------------------------------------------

type SectorProfile = {
  key: string;
  label: string;
  match: RegExp;
  unit: string;
  /** TL, KDV hariç — kaba piyasa tahmini (şablon) */
  band: [number, number, number];
  pricingModels: [string, string, string, string];
};

/** Anahtar kelimeye göre sektör profili. Sıra önemlidir: ilk eşleşen kullanılır. */
export const SECTOR_PROFILES: SectorProfile[] = [
  {
    key: "SAAS",
    label: "Yazılım / SaaS",
    match: /(yaz[ıi]l[ıi]m|saas|uygulama|platform|crm|erp|bulut|software|app\b|mobil)/i,
    unit: "aylık abonelik (şirket başı)",
    band: [750, 3_000, 12_000],
    pricingModels: ["Kademeli abonelik + kurumsal teklif", "Freemium + kullanıcı başı abonelik", "Kurulum ücreti + aylık bakım", "Global fiyat listesi (USD), kullanıcı başı"],
  },
  {
    key: "AGENCY",
    label: "Dijital ajans / tasarım",
    match: /(ajans|tasar[ıi]m|web sitesi|sosyal medya|dijital pazarlama|seo|reklam|marka|i[çc]eri[kğ])/i,
    unit: "aylık hizmet paketi",
    band: [7_500, 25_000, 90_000],
    pricingModels: ["Aylık retainer + proje ücreti", "Sabit fiyatlı başlangıç paketleri", "Saatlik / proje bazlı uzman ücreti", "Pazar yeri üzerinden gig bazlı fiyat"],
  },
  {
    key: "CONSULTING",
    label: "Danışmanlık / profesyonel hizmet",
    // Kök kalıplar: Türkçe çekimde ünsüz yumuşar (danışmanlık → danışmanlığı)
    match: /(dan[ıi][şs]man|muhasebe|mali m[üu][şs]avir|hukuk|avukat|insan kaynaklar[ıi]|denetim|vergi)/i,
    unit: "aylık sabit ücret",
    band: [3_500, 12_000, 40_000],
    pricingModels: ["Aylık sabit ücret + ek iş saatlik", "Proje bazlı teklif", "Uzmanlık alanına göre saatlik ücret", "Çevrim içi paket hizmet (sabit fiyat)"],
  },
  {
    key: "EDUCATION",
    label: "Eğitim / kurs",
    match: /(e[ğg]itim|kurs|ders|akademi|bootcamp|sertifika|okul|ko[çc]lu[kğ])/i,
    unit: "kişi başı program / ay",
    band: [1_500, 5_000, 18_000],
    pricingModels: ["Dönemlik paket + taksit", "Online abonelik", "Birebir saatlik ücret", "Kurumsal eğitim teklifi"],
  },
  {
    key: "ECOMMERCE",
    label: "E-ticaret / ürün",
    match: /(e-?ticaret|ma[ğg]aza|[üu]r[üu]n|giyim|kozmetik|aksesuar|tekstil|online sat[ıi][şs])/i,
    unit: "ürün birim fiyatı",
    band: [300, 900, 3_000],
    pricingModels: ["Pazar yeri fiyatı + kampanya", "Kendi sitesinde premium fiyat", "Toptan / bayi fiyat listesi", "Abonelik kutusu / paket"],
  },
  {
    key: "FOOD",
    label: "Yeme-içme",
    match: /(restoran|kafe|cafe|g[ıi]da|yemek|catering|pastane|f[ıi]r[ıi]n)/i,
    unit: "kişi başı ortalama hesap",
    band: [250, 650, 1_800],
    pricingModels: ["Menü fiyatı + paket servis komisyonu", "Set menü / kampanya", "Kurumsal catering teklifi", "Abonelik / sadakat programı"],
  },
];

const DEFAULT_PROFILE: SectorProfile = {
  key: "GENERAL",
  label: "Genel hizmet",
  match: /.^/,
  unit: "hizmet / proje başı",
  band: [5_000, 20_000, 75_000],
  pricingModels: ["Proje bazlı teklif", "Sabit fiyatlı paketler", "Saatlik / günlük ücret", "Aylık bakım sözleşmesi"],
};

export function detectSector(text: string): SectorProfile {
  return SECTOR_PROFILES.find((p) => p.match.test(text)) ?? DEFAULT_PROFILE;
}

const tl = (n: number) => `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(n)} ₺`;

export const TEMPLATE_DISCLAIMER =
  "Çevrimdışı şablon analiz: rakip kartları gerçek şirketler değil, pazardaki tipik oyuncu arketipleridir; fiyat bantları kaba tahmindir. Güncel rakip ve fiyat verisi için YERNEX AI'yı (ANTHROPIC_API_KEY) etkinleştirin.";

/** Anahtar yokken / hata durumunda arayüzü bozmayan, yapılandırılmış örnek analiz. */
export function buildTemplateAnalysis(input: MarketAnalysisInput): MarketAnalysisResult {
  const p = detectSector(input.sectorOrService);
  const region = input.targetRegion;
  const [min, avg, premium] = p.band;
  const what = input.sectorOrService.trim();
  const archetypes: Omit<Competitor, "pricingModel" | "priceRange">[] = [
    {
      name: "Örnek Rakip A — Ulusal lider",
      website: null,
      location: `${region} geneli (büyükşehir merkezli)`,
      services: `${what} alanında geniş kapsamlı, kurumsal müşteriye odaklı uçtan uca hizmet.`,
      strengths: "Marka bilinirliği, referans portföyü, geniş satış/destek ekibi.",
      weaknesses: "Yüksek fiyat, KOBİ'ler için yavaş ve esnek olmayan süreçler.",
      isExample: true,
    },
    {
      name: "Örnek Rakip B — Dijital öncelikli, düşük maliyetli",
      website: null,
      location: "Çevrim içi (konumdan bağımsız)",
      services: `${what} için self-servis, standart paketler; hızlı başlangıç.`,
      strengths: "Düşük giriş fiyatı, hızlı kurulum, otomasyon.",
      weaknesses: "Kişiselleştirme ve birebir destek zayıf; müşteri kaybı (churn) yüksek.",
      isExample: true,
    },
    {
      name: "Örnek Rakip C — Yerel butik uzman",
      website: null,
      location: `${region} — tek şehir / bölge`,
      services: `${what} alanında belirli bir nişe (sektör veya müşteri tipi) özel hizmet.`,
      strengths: "Derin uzmanlık, yakın ilişki, esnek fiyatlama.",
      weaknesses: "Ölçeklenemiyor; kapasite ve dijital görünürlük sınırlı.",
      isExample: true,
    },
    {
      name: "Örnek Rakip D — Uluslararası oyuncu",
      website: null,
      location: "Yurt dışı merkezli, Türkiye'de satış",
      services: `${what} için global ürün / hizmet; Türkiye'ye yerelleştirme kısıtlı.`,
      strengths: "Olgun ürün, global marka, geniş özellik seti.",
      weaknesses: "Döviz bazlı fiyat, yerel mevzuat (e-Fatura, KVKK) ve Türkçe destek eksikliği.",
      isExample: true,
    },
  ];
  const ranges = [
    `${tl(avg * 1.5)} – ${tl(premium * 1.5)}`,
    `${tl(min * 0.6)} – ${tl(avg * 0.8)}`,
    `${tl(avg * 0.8)} – ${tl(premium)}`,
    `${tl(avg)} – ${tl(premium * 1.2)} (döviz bazlı)`,
  ];
  return {
    summary: `${region} pazarında "${what}" (${p.label}) için şablon görünüm. Pazar tipik olarak ulusal lider, düşük maliyetli dijital oyuncu, yerel uzman ve uluslararası oyuncu olmak üzere dört gruptan oluşur.`,
    competitors: archetypes.map((a, i) => ({ ...a, pricingModel: p.pricingModels[i], priceRange: `${ranges[i]} / ${p.unit}` })),
    pricing: {
      currency: "TRY",
      unit: p.unit,
      minimum: { amount: min, label: `${tl(min)}'den başlayan giriş paketleri` },
      average: { amount: avg, label: `Pazar ortalaması ~${tl(avg)}` },
      premium: { amount: premium, label: `${tl(premium)} ve üzeri kurumsal / premium` },
      positioning: `Giriş segmenti fiyatla, premium segment marka ve hizmet derinliğiyle rekabet ediyor. ${tl(avg)} civarındaki orta bant en kalabalık bölge; farklılaşma burada en değerli.`,
    },
    strategy: [
      {
        title: "Net bir niş seçip orta bantta 'değer' paketi sunun",
        detail: `Herkese hitap etmek yerine bir müşteri tipine odaklanın. Giriş paketini ortalamanın ~%15 altında (${tl(Math.round(avg * 0.85))}) konumlandırıp premium ek modüllerle ${tl(premium)} bandına yükseltme yolu oluşturun.`,
        horizon: "0–30 gün",
      },
      {
        title: "Yerel avantajları ön plana çıkarın",
        detail: `Uluslararası oyuncuların zayıf olduğu alanlarda ayrışın: TL fiyat ve taksit, Türkçe birebir destek, e-Fatura / KVKK uyumu ve ${region} içinde hızlı yerinde hizmet.`,
        horizon: "1–3 ay",
      },
      {
        title: "Ölçülebilir sonuçla güven kazanın",
        detail: "İlk 3 müşteriden vaka çalışması (önce/sonra rakamlarıyla) çıkarın; 14–30 günlük deneme veya sonuç garantisi sunarak düşük maliyetli rakiplerden gelen müşteriyi dönüştürün.",
        horizon: "1–3 ay",
      },
    ],
  };
}

// -----------------------------------------------------------------------------
// Normalizasyon (LLM çıktısı ve eski kayıtlar için savunmacı)
// -----------------------------------------------------------------------------

const clip = (v: unknown, max: number, fallback = "") => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : fallback);

export function safeUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  let s = v.trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s) && /^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

const amount = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1e10 ? Math.round(v * 100) / 100 : null);

/**
 * Adetleri ve alanları sınırlar: en fazla 8 rakip (hiç yoksa şablon), tam 3 strateji
 * (eksikse şablondan tamamlanır), geçersiz URL → null, fiyat bantları min ≤ ort ≤ premium.
 */
export function normalizeAnalysis(raw: MarketAnalysisResult, fallback: MarketAnalysisResult): MarketAnalysisResult {
  const competitors = (Array.isArray(raw.competitors) ? raw.competitors : [])
    .filter((c) => c && clip(c.name, 120))
    .slice(0, 8)
    .map((c) => ({
      name: clip(c.name, 120),
      website: safeUrl(c.website),
      location: clip(c.location, 120) || null,
      services: clip(c.services, 600, "—"),
      pricingModel: clip(c.pricingModel, 200, "Bilinmiyor"),
      priceRange: clip(c.priceRange, 200, "Fiyat açıklanmıyor"),
      strengths: clip(c.strengths, 400, "—"),
      weaknesses: clip(c.weaknesses, 400, "—"),
      isExample: c.isExample === true,
    }));

  const p = raw.pricing ?? fallback.pricing;
  const bands = [p.minimum, p.average, p.premium].map((b, i) => {
    const fb = [fallback.pricing.minimum, fallback.pricing.average, fallback.pricing.premium][i];
    return { amount: amount(b?.amount), label: clip(b?.label, 200, fb.label) };
  });
  // Tutarlı sıralama: bilinen tutarları küçükten büyüğe dağıt (etiketler kendi bandında kalır).
  const known = bands.map((b) => b.amount).filter((a): a is number => a !== null);
  if (known.length === 3 && !(known[0] <= known[1] && known[1] <= known[2])) {
    const sorted = [...known].sort((a, b) => a - b);
    bands.forEach((b, i) => (b.amount = sorted[i]));
  }

  const strategy = (Array.isArray(raw.strategy) ? raw.strategy : [])
    .filter((s) => s && clip(s.title, 160))
    .slice(0, 3)
    .map((s) => ({ title: clip(s.title, 160), detail: clip(s.detail, 900, "—"), horizon: clip(s.horizon, 40, "1–3 ay") }));
  for (const s of fallback.strategy) if (strategy.length < 3) strategy.push(s);

  return {
    summary: clip(raw.summary, 1200, fallback.summary),
    competitors: competitors.length ? competitors : fallback.competitors,
    pricing: {
      currency: ["TRY", "USD", "EUR"].includes(p.currency) ? p.currency : "TRY",
      unit: clip(p.unit, 80, fallback.pricing.unit),
      minimum: bands[0],
      average: bands[1],
      premium: bands[2],
      positioning: clip(p.positioning, 1200, fallback.pricing.positioning),
    },
    strategy,
  };
}

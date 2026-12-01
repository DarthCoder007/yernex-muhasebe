/**
 * YERNEX AI — deterministik Türkçe niyet ayrıştırıcı (API anahtarı yokken ya da LLM
 * yanıt veremediğinde kullanılır). Saf fonksiyonlardır: veritabanına dokunmaz,
 * eşleştirme için şirketin cari / kategori / hesap listesini parametre olarak alır.
 */
import { Decimal } from "@/lib/money";
import { emptyIntent, type AiQuery, type ParsedIntent } from "./types";

// -----------------------------------------------------------------------------
// Metin yardımcıları
// -----------------------------------------------------------------------------

const FOLD: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };

/** Küçük harf + Türkçe karakterleri sadeleştirir: "Çağrı İŞ" → "cagri is". */
export function fold(s: string) {
  return s
    .toLocaleLowerCase("tr-TR")
    .replace(/̇/g, "")
    .replace(/[çğıöşüâîû]/g, (c) => FOLD[c] ?? c);
}

type Token = { raw: string; base: string; suffix: string; folded: string };

/** "Acme'ye," → { base: "acme", suffix: "ye" }. Kesme işaretsiz ekler `folded` içinde kalır. */
function tokenize(text: string): Token[] {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((raw) => {
      const clean = raw.replace(/^[("“”'‘’]+|[)"“”,;:!?.]+$/g, "");
      const folded = fold(clean);
      const [base, suffix = ""] = folded.split(/['’]/);
      return { raw: clean, base, suffix, folded };
    })
    .filter((t) => t.base.length > 0 || /\d/.test(t.raw));
}

const LEGAL_WORDS = new Set([
  "a.s", "a.s.", "as", "ltd", "ltd.", "sti", "sti.", "ltd.sti.", "tic", "tic.", "san", "san.", "ve", "limited", "sirketi",
  "anonim", "inc", "llc", "gmbh", "co", "ticaret", "sanayi",
]);

function nameTokens(name: string) {
  return fold(name)
    .split(/[\s,&/()\-]+/)
    .map((t) => t.replace(/\.+$/, ""))
    .filter((t) => t.length >= 2 && !LEGAL_WORDS.has(t) && !LEGAL_WORDS.has(`${t}.`));
}

/** Kesme işaretsiz Türkçe hâl ekleri: acme+ye, garanti+den, kasa+ya… */
const SUFFIX_RX = /^(y?[ae]|n?[ae]|[dt][ae]n?|n[dt][ae]n?|[yn]?[iı]n?|[yn]?[uü]n?|l[ae]r[ie]?|y?l[ae]|ya|ye)$/;

function tokenMatches(t: Token, word: string) {
  if (t.base === word) return true;
  if (t.folded.startsWith(word)) {
    const rest = t.folded.slice(word.length).replace(/^['’]/, "");
    return rest.length <= 4 && SUFFIX_RX.test(rest);
  }
  return false;
}

/** Ek bilgisi: -den/-dan → kaynak, -e/-a → hedef. */
function caseOf(t: Token, word?: string): "source" | "target" | null {
  const suffix = t.suffix || (word && t.folded.startsWith(word) ? t.folded.slice(word.length) : "");
  if (/^n?[dt][ae]n$/.test(suffix)) return "source";
  if (/^(y|n)?[ae]$/.test(suffix)) return "target";
  return null;
}

// -----------------------------------------------------------------------------
// Ad eşleştirme (cari, kategori, hesap)
// -----------------------------------------------------------------------------

export type NamedItem = { id: string; name: string };

/**
 * Mesajda adı geçen kaydı bulur. Ayırt edici ilk kelime (ör. "Acme") eşleşmeli
 * ya da en az iki kelime eşleşmeli — "yazılım", "danışmanlık" gibi genel kelimeler
 * tek başına eşleşme saymaz.
 */
export function findMentioned<T extends NamedItem>(text: string, items: T[]): T | null {
  const tokens = tokenize(text);
  let best: { item: T; score: number } | null = null;
  for (const item of items) {
    const words = nameTokens(item.name);
    if (words.length === 0) continue;
    const matched = words.filter((w) => w.length >= 3 && tokens.some((t) => tokenMatches(t, w)));
    const firstHit = matched.includes(words[0]);
    if (!firstHit && matched.length < 2) continue;
    const score = matched.length * 10 + (firstHit ? 5 : 0) + matched.length / words.length;
    if (!best || score > best.score) best = { item, score };
  }
  return best?.item ?? null;
}

/** Verilen ad (LLM çıktısı) için listedeki kaydı bulur: önce birebir, sonra kelime eşleşmesi. */
export function matchByName<T extends NamedItem>(name: string | null | undefined, items: T[]): T | null {
  if (!name?.trim()) return null;
  const f = fold(name.trim());
  return items.find((i) => fold(i.name) === f) ?? findMentioned(name, items);
}

// -----------------------------------------------------------------------------
// Sayı / tutar / KDV
// -----------------------------------------------------------------------------

/** TR ve EN biçimli sayıları çözer: "5.000" → 5000, "1.250,50" → 1250.5, "12,5" → 12.5, "1,250.50" → 1250.5 */
export function parseTrNumber(raw: string): Decimal | null {
  let s = raw.replace(/\s/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else s = s.replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return new Decimal(s);
}

const NUM = String.raw`\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?`;
const CUR_WORD = String.raw`tl|try|lira|₺|usd|dolar|\$|eur|euro|avro|€`;
const AMOUNT_RX = new RegExp(
  String.raw`(?<pre>[$€₺])?\s?(?<num>${NUM})\s?(?<mult>bin|milyon|k)?(?![\d%])\s?(?<cur>${CUR_WORD})?(?![a-z])`,
  "gi",
);

function currencyOf(s: string | undefined): "TRY" | "USD" | "EUR" | null {
  if (!s) return null;
  const f = fold(s);
  if (/^(tl|try|lira|₺)$/.test(f)) return "TRY";
  if (/^(usd|dolar|\$)$/.test(f)) return "USD";
  if (/^(eur|euro|avro|€)$/.test(f)) return "EUR";
  return null;
}

export type AmountHit = { value: Decimal; currency: "TRY" | "USD" | "EUR" | null; start: number; end: number };

/** Mesajdaki para tutarlarını bulur; yüzde, VKN/TCKN ve adet ifadelerini dışarıda bırakır. */
export function extractAmounts(text: string): AmountHit[] {
  const f = fold(text);
  const hits: AmountHit[] = [];
  for (const m of f.matchAll(AMOUNT_RX)) {
    const g = m.groups!;
    const start = m.index!;
    const before = f.slice(Math.max(0, start - 7), start);
    const after = f.slice(start + m[0].length, start + m[0].length + 8);
    if (/(%|yuzde)\s*$/.test(before) || /^\s*%/.test(after)) continue; // oran
    if (/kdv\s*$/.test(before) && !g.cur && !g.pre) continue; // "kdv 10"
    if (/^\d{10,11}$/.test(g.num)) continue; // VKN / TCKN
    if (/^\s*(adet|tane|saat|gun|ay|kisi|kalem)/.test(after) && !g.cur) continue; // miktar
    if (/^\s*(\/|\.)\s*\d/.test(after)) continue; // tarih
    let value = parseTrNumber(g.num);
    if (!value) continue;
    if (g.mult === "bin" || g.mult === "k") value = value.mul(1000);
    if (g.mult === "milyon") value = value.mul(1_000_000);
    if (value.lte(0)) continue;
    hits.push({ value, currency: currencyOf(g.pre) ?? currencyOf(g.cur), start, end: start + m[0].length });
  }
  return hits;
}

/** Ana tutar: para birimi yazılmış olan, yoksa en büyük sayı. */
function pickAmount(hits: AmountHit[]) {
  const withCur = hits.filter((h) => h.currency);
  const pool = withCur.length ? withCur : hits;
  return pool.reduce<AmountHit | null>((a, h) => (!a || h.value.gt(a.value) ? h : a), null);
}

const VALID_VAT = [0, 1, 10, 20];

export function extractVat(text: string): { rate: number | null; included: boolean | null } {
  const f = fold(text);
  let rate: number | null = null;
  if (/kdv['’]?\s*(siz|yok|muaf|istisna)/.test(f)) rate = 0;
  const m =
    f.match(/(?:%|yuzde)\s*(\d{1,2})\s*(?:'?lik\s*|'?luk\s*)?kdv/) ??
    f.match(/kdv(?:\s*orani)?\s*(?:%|yuzde)?\s*(\d{1,2})(?!\d)/) ??
    f.match(/(?:%|yuzde)\s*(\d{1,2})(?!\d)(?!\s*(?:stopaj|tevkifat|indirim|iskonto))/);
  if (m) {
    const r = Number(m[1]);
    if (VALID_VAT.includes(r)) rate = r;
  }
  let included: boolean | null = null;
  if (/kdv\s*dahil|kdv'?li\b|kdvli|dahil/.test(f)) included = true;
  if (/\+\s*(?:%\s*\d{1,2}\s*)?kdv|kdv\s*haric|arti\s*kdv|kdv\s*ilave|\bnet\b/.test(f)) included = false;
  return { rate, included };
}

// -----------------------------------------------------------------------------
// Gider kategorileri (14 varsayılan) ve KKEG
// -----------------------------------------------------------------------------

/** Varsayılan kategori adı → anahtar kelimeler (sadeleştirilmiş). */
export const CATEGORY_KEYWORDS: [string, RegExp][] = [
  ["Vergi Cezaları & Gecikme Faizleri", /ceza|gecikme (faiz|zam)|gecikme bedeli|vergi cezasi|trafik cezasi/],
  ["Banka Masrafları", /banka masraf|eft|havale ucret|hesap isletim|komisyon|kart aidat/],
  ["Kira", /kira/],
  ["Personel / Maaş", /maas|personel|bordro|sgk|ucret odemesi|avans/],
  ["Muhasebe & Müşavirlik", /muhasebe|musavir|smmm|defter/],
  ["Yazılım & Abonelik", /yazilim|abonelik|lisans|saas|aws|azure|google workspace|github|adobe|figma|slack|notion|hosting|sunucu|domain|alan adi|cloud|bulut|chatgpt|openai|claude|anthropic|jira|canva|zoom/],
  ["Telefon & İnternet", /telefon|internet|gsm|turkcell|vodafone|turk telekom|superonline|fiber|hat ucret/],
  ["Elektrik, Su, Doğalgaz", /elektrik|dogalgaz|dogal gaz|\bsu faturasi|igdas|iski|enerji/],
  ["Akaryakıt & Ulaşım", /akaryakit|benzin|motorin|mazot|yakit|taksi|uber|bitaksi|otopark|kopru|otoyol|hgs|ogs|ulasim|metro|dolmus/],
  ["Seyahat & Konaklama", /otel|konaklama|uca[kg]|bilet|seyahat|thy|pegasus|airbnb|vize/],
  ["Yemek & İkram", /yeme[kg]|ikram|restoran|kahve|ogle|catering|yemeksepeti|getir|mutfak|kahvalti|cay|pasta|market/],
  ["Kırtasiye & Ofis", /kirtasiye|ofis malzeme|toner|kagi[td]|kalem|temizlik malzeme|dosya|zarf/],
  ["Reklam & Pazarlama", /reklam|pazarlama|google ads|meta|facebook|instagram|linkedin|sponsor|tanitim|kampanya|seo|influencer/],
];

const KKEG_RX = /ceza|gecikme (faiz|zam)|bagis|kisisel|ozel harcama|hediye/;

export type CategoryLike = NamedItem & { isKkegDefault?: boolean };

/** Mesaj (veya LLM'in verdiği ad) için şirket kategorisini seçer. */
export function guessCategory<T extends CategoryLike>(text: string, categories: T[]): T | null {
  const direct = findMentioned(text, categories);
  const f = fold(text);
  for (const [defaultName, rx] of CATEGORY_KEYWORDS) {
    if (!rx.test(f)) continue;
    const cat = categories.find((c) => fold(c.name) === fold(defaultName));
    if (cat) return cat;
  }
  return direct;
}

export function kkegLikely(text: string, category?: CategoryLike | null): { likely: boolean; reason: string | null } {
  if (category?.isKkegDefault) return { likely: true, reason: `“${category.name}” kategorisi varsayılan olarak KKEG` };
  const m = fold(text).match(KKEG_RX);
  if (m) return { likely: true, reason: `“${m[0]}” ifadesi KKEG niteliği taşıyabilir` };
  return { likely: false, reason: null };
}

// -----------------------------------------------------------------------------
// Hesap eşleştirme (virman)
// -----------------------------------------------------------------------------

export type AccountLike = NamedItem & { type: "KASA" | "BANKA" | "KREDI_KARTI" | "POS" };

const TYPE_WORDS: [string, AccountLike["type"]][] = [
  ["kasa", "KASA"],
  ["banka", "BANKA"],
  ["kart", "KREDI_KARTI"],
  ["pos", "POS"],
];

/** "Kasadan Garanti'ye", "Garanti hesabından İş Bankası hesabına" → kaynak/hedef hesap. */
export function findTransferAccounts<T extends AccountLike>(text: string, accounts: T[]): { source: T | null; target: T | null } {
  const tokens = tokenize(text);
  const mentions: { account: T; role: "source" | "target" | null; index: number }[] = [];

  tokens.forEach((t, index) => {
    // Hesap adındaki ayırt edici kelimeler
    let hit: { account: T; word: string } | null = null;
    for (const a of accounts) {
      for (const w of nameTokens(a.name)) {
        if (w.length >= 3 && !["hesap", "hesabi", "hesabim"].includes(w) && tokenMatches(t, w)) {
          hit = { account: a, word: w };
          break;
        }
      }
      if (hit) break;
    }
    // Genel tür kelimesi: "kasaya", "bankadan"
    if (!hit) {
      for (const [word, type] of TYPE_WORDS) {
        const a = accounts.find((x) => x.type === type);
        if (a && tokenMatches(t, word)) {
          hit = { account: a, word };
          break;
        }
      }
    }
    if (hit) {
      const last = mentions[mentions.length - 1];
      if (last && last.account.id === hit.account.id && last.index === index - 1) {
        last.role = caseOf(t, hit.word) ?? last.role; // "İş Bankası'na" gibi çok kelimeli ad
        last.index = index;
        return;
      }
      mentions.push({ account: hit.account, role: caseOf(t, hit.word), index });
      return;
    }
    // "… hesabından / hesabına" eki önceki hesaba geçer
    if (/^(hesab|hesap)/.test(t.folded)) {
      const last = mentions[mentions.length - 1];
      if (last && last.role === null) last.role = /(dan|den|tan|ten)$/.test(t.folded) ? "source" : /(na|ne|a|e)$/.test(t.folded) ? "target" : null;
    }
  });

  let source = mentions.find((m) => m.role === "source")?.account ?? null;
  let target = mentions.find((m) => m.role === "target" && m.account.id !== source?.id)?.account ?? null;
  const unassigned = mentions.filter((m) => m.role === null && m.account.id !== source?.id && m.account.id !== target?.id);
  if (!source && unassigned[0]) source = unassigned.shift()!.account;
  if (!target && unassigned[0]) target = unassigned.shift()!.account;
  return { source, target };
}

// -----------------------------------------------------------------------------
// Vergi mevzuatı — kısa bilgi bankası
// -----------------------------------------------------------------------------

const TAX_FAQ: { rx: RegExp; answer: string }[] = [
  {
    rx: /kkeg|kabul edilmeyen/,
    answer:
      "KKEG (Kanunen Kabul Edilmeyen Gider), ticari kazançtan düşülemeyen giderdir: vergi cezaları, gecikme zammı/faizi, bağışların sınırı aşan kısmı gibi. Kurumlar/gelir vergisi matrahına eklenir ve KDV'si indirilemez (KDVK 30/d).",
  },
  {
    rx: /tevkifat/,
    answer:
      "KDV tevkifatında alıcı, faturadaki KDV'nin bir kısmını (ör. 4/10, 5/10, 9/10) satıcı yerine kendisi 2 No'lu KDV beyannamesiyle beyan edip öder; satıcı kalan kısmı tahsil eder.",
  },
  {
    rx: /stopaj|kira stopaj/,
    answer:
      "Stopaj, ödemeyi yapanın vergiyi kaynakta kesip muhtasar beyanname ile yatırmasıdır. İşyeri kirası ödemelerinde brüt kira üzerinden %20, serbest meslek ödemelerinde %20 stopaj uygulanır.",
  },
  {
    rx: /e-?fatura|e-?arsiv/,
    answer:
      "Alıcı GİB'de e-Fatura mükellefi olarak kayıtlıysa e-Fatura, değilse (nihai tüketici dahil) e-Arşiv fatura düzenlenir. Cari kartta “e-Fatura mükellefi” işaretini güncel tutun.",
  },
  {
    rx: /muhtasar/,
    answer: "Muhtasar ve Prim Hizmet Beyannamesi, kesilen stopajlar ve SGK primleri için izleyen ayın 26'sına kadar verilir ve ödenir.",
  },
  {
    rx: /beyanname|ne zaman|son gun|tarih/,
    answer:
      "KDV beyannamesi aylık olarak izleyen ayın 28'ine kadar verilir ve ödenir. Muhtasar ve Prim Hizmet Beyannamesi izleyen ayın 26'sına kadar, geçici vergi ise 3 aylık dönemleri izleyen ikinci ayın 17'sine kadar beyan edilir.",
  },
  {
    rx: /kurumlar vergisi/,
    answer: "Kurumlar vergisi genel oranı %25'tir; yıllık beyanname izleyen yılın Nisan ayı sonuna kadar verilir.",
  },
  {
    rx: /kdv/,
    answer:
      "Türkiye'de genel KDV oranı %20, indirimli oranlar %10 ve %1'dir. Ay içinde hesaplanan KDV'den indirilecek KDV düşülür; fark pozitifse ödenir, negatifse sonraki aya devreder.",
  },
];

export const TAX_DISCLAIMER = "Genel bilgidir; özel durumunuz için mali müşavirinize danışın.";

export function answerTaxQuestion(text: string): string | null {
  const f = fold(text);
  return TAX_FAQ.find((q) => q.rx.test(f))?.answer ?? null;
}

// -----------------------------------------------------------------------------
// Niyet tespiti
// -----------------------------------------------------------------------------

const RX = {
  invoiceCreate: /fatura(si|yi|lar)?\s*(\S+\s+){0,2}?(kes|olustur|duzenle|hazirla|yaz|gonder)|faturala(?!r)|fatura kes|yeni fatura/,
  invoiceAny: /fatura/,
  purchase: /alis faturasi|gelen fatura|tedarikci faturasi|alis kaydi/,
  expense: /gider|harcama|masraf|odedim|harcadim|\bfis\b|fisi|aldim|odeme yaptim|satin aldim|odendi|odenmedi|odenecek|odeyecegim/,
  contact: /(cari|musteri|tedarikci)\S*\s+(\S+\s+){0,6}?(ekle|olustur|kaydet|ac|tanimla)|yeni (cari|musteri|tedarikci)|(ekle|kaydet|olustur)\S*\s+(\S+\s+){0,3}?(cari|musteri|tedarikci)/,
  transfer: /virman|transfer|aktar|hesabindan|hesaptan|(kasa|banka)\S*\s+yatir|para cek/,
  question: /\?|ne kadar|nedir|ne demek|nasil|kac\b|hesapla|ozet|listele|goster|durum|rapor|neler|hangi|var mi|mi\b|mu\b|ne zaman/,
  ownData: /ne kadar|bu ay|bu yil|bu ceyrek|benim|bizim|toplam|ozet|odeyecegim|odenecek|tutar|listele|hesapla|goster|durum|yukum|geciken|vadesi|nakit|onumuzdeki|kac ay|runway|burn/,
};

const QUERY_RX: [AiQuery, RegExp][] = [
  ["OVERDUE", /vadesi gec|geciken|gecikmis|tahsil edilmemis|alacak/],
  ["CASHFLOW", /nakit akis|nakit tahmin|onumuzdeki|30 gun|gelecek ay/],
  ["RUNWAY", /runway|burn|yakim|kac ay/],
  ["KKEG", /kkeg|kabul edilmeyen/],
  ["VAT", /kdv/],
  ["CASH", /nakit|bakiye|kasada|bankada|param/],
];

export function detectQuery(text: string): AiQuery | null {
  const f = fold(text);
  for (const [q, rx] of QUERY_RX) if (rx.test(f)) return q;
  return null;
}

export type ParseContext = {
  contacts: (NamedItem & { type?: string })[];
  categories: CategoryLike[];
  accounts: AccountLike[];
};

/** Kalan anlamlı kelimeler → açıklama / kalem adı. */
const STOP = new Set([
  "fatura", "faturasi", "faturayi", "kes", "kesin", "kesilsin", "olustur", "duzenle", "hazirla", "yaz", "gonder", "yeni", "icin",
  "bir", "adet", "tane", "kdv", "dahil", "haric", "arti", "kdvli", "kdvsiz", "tl", "try", "lira", "usd", "dolar", "eur", "euro",
  "avro", "bin", "milyon", "gider", "gideri", "ekle", "kaydet", "harcama", "masraf", "odedim", "harcadim", "aldim", "odendi",
  "pesin", "nakit", "kartla", "kredi", "karti", "ile", "olarak", "ve", "bu", "de", "da", "lutfen", "bana", "musteriye",
  "musteri", "tedarikci", "satis", "alis", "yap", "yapildi", "odeme", "yaptim", "+", "-", "x", "ödedik", "odedik", "fisi", "fis",
  "olan", "ait", "uzerinden", "tutarinda", "bedeli", "bedelli", "toplam", "net", "brut", "yi", "yu", "i",
]);

function residualText(text: string, drop: (t: Token) => boolean, keep: Set<string> = new Set()) {
  const words = tokenize(text)
    .filter((t) => !drop(t))
    .filter((t) => keep.has(t.base) || (!STOP.has(t.base) && !STOP.has(t.folded)))
    .filter((t) => !/\d/.test(t.raw) && !/^[%$€₺]/.test(t.raw))
    .map((t) => t.raw.replace(/['’].*$/, ""));
  const s = words.join(" ").trim();
  return s.length >= 3 ? s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1) : null;
}

function nameWordsOf(item: NamedItem | null) {
  return item ? nameTokens(item.name) : [];
}

/** Ana giriş noktası: mesaj → ParsedIntent */
export function parseIntent(message: string, ctx: ParseContext): ParsedIntent {
  const text = message.trim();
  const f = fold(text);
  const out = emptyIntent();

  const amounts = extractAmounts(text);
  const main = pickAmount(amounts);
  const vat = extractVat(text);
  const taxNumber = f.match(/(?<!\d)(\d{10}|\d{11})(?!\d)/)?.[1] ?? null;
  const question = RX.question.test(f);

  // Puanlama: en yüksek puan kazanır; eşitlikte sıra belirleyicidir.
  const scores: Record<"CREATE_INVOICE" | "ADD_EXPENSE" | "ADD_CONTACT" | "RECORD_TRANSFER" | "QUERY_FINANCIALS", number> = {
    RECORD_TRANSFER: (RX.transfer.test(f) ? 4 : 0) + (/(dan|den)\b.*\b\S*(a|e|ya|ye|na|ne)\b/.test(f) && /kasa|banka|hesab/.test(f) ? 1 : 0),
    ADD_CONTACT: (RX.contact.test(f) ? 4 : 0) + (taxNumber ? 1 : 0),
    CREATE_INVOICE: (RX.invoiceCreate.test(f) ? 4 : RX.invoiceAny.test(f) ? 1 : 0) + (main && RX.invoiceAny.test(f) ? 1 : 0),
    ADD_EXPENSE: (RX.expense.test(f) ? 3 : 0) + (main && CATEGORY_KEYWORDS.some(([, rx]) => rx.test(f)) ? 1 : 0),
    QUERY_FINANCIALS: (question ? 2 : 0) + (detectQuery(text) ? 2 : 0) - (main ? 2 : 0),
  };
  const ranked = (Object.entries(scores) as [keyof typeof scores, number][]).sort((a, b) => b[1] - a[1]);
  const [intent, score] = ranked[0];

  if (score < 2) {
    // Belirsiz: vergi sorusu olabilir
    const faq = answerTaxQuestion(text);
    if (faq && question) return { ...out, intent: "QUERY_FINANCIALS", query: "TAX_QA", answer: faq };
    return out;
  }

  if (intent === "QUERY_FINANCIALS") {
    const query = detectQuery(text);
    const faq = answerTaxQuestion(text);
    // "KKEG nedir?", "KDV oranı ne kadar?" → mevzuat; "Bu yılki KKEG'lerim ne kadar?", "KDV ne kadar?" → canlı veri
    const definitional = /oran|nedir|ne demek|ne zaman|nasil|kimler|hangi/.test(f);
    if (faq && (!query || definitional || !RX.ownData.test(f))) return { ...out, intent, query: "TAX_QA", answer: faq };
    return { ...out, intent, query: query ?? (faq ? "TAX_QA" : null), answer: query ? null : faq };
  }

  const currency = main?.currency ?? null;
  const amount = main ? main.value.toFixed(2) : null;

  if (intent === "ADD_CONTACT") {
    const type = /tedarikci/.test(f) && /musteri/.test(f) ? "HER_IKISI" : /tedarikci/.test(f) ? "TEDARIKCI" : "MUSTERI";
    const quoted = text.match(/["“'‘]([^"”'’]{2,})["”'’]/)?.[1] ?? null;
    const name =
      quoted ??
      residualText(text, (t) => /^(cari|musteri|tedarikci|vkn|tckn|vergi|no|numarasi|numara|kimlik|adli|isimli|unvanli|kart|karti|hesap|ac|tanimla|olustur|ekle|kaydet)/.test(t.base));
    return { ...out, intent, contactName: name, contactType: type, taxNumber };
  }

  if (intent === "RECORD_TRANSFER") {
    const { source, target } = findTransferAccounts(text, ctx.accounts);
    return { ...out, intent, amount, currency, sourceAccount: source?.name ?? null, targetAccount: target?.name ?? null };
  }

  if (intent === "CREATE_INVOICE") {
    const contact = findMentioned(text, ctx.contacts);
    const contactWords = nameWordsOf(contact);
    const qty = f.match(/(\d+(?:[.,]\d+)?)\s*(adet|tane|saat|gun|ay|kisi|kalem)/)?.[1] ?? null;
    let quantity = qty ? parseTrNumber(qty) : null;
    let unit = main?.value ?? null;
    const perUnit = /\bx\b|birim|tanesi|adeti|saati|gunu|her biri|basina/.test(f);
    if (quantity?.gt(1) && unit && !perUnit) {
      const per = unit.div(quantity);
      if (per.decimalPlaces() <= 2) unit = per;
      else quantity = null; // bölünemiyorsa toplam tek kalem
    }
    return {
      ...out,
      intent,
      direction: RX.purchase.test(f) ? "ALIS" : "SATIS",
      contactName: contact?.name ?? null,
      description: residualText(text, (t) => contactWords.some((w) => tokenMatches(t, w)) || /^(adet|tane|saat|gun|kisi)/.test(t.base)),
      quantity: quantity ? quantity.toString() : null,
      amount: unit ? unit.toFixed(2) : null,
      currency,
      vatRate: vat.rate,
      vatIncluded: vat.included,
    };
  }

  // ADD_EXPENSE
  const category = guessCategory(text, ctx.categories);
  const kkeg = kkegLikely(text, category);
  const paidNow = /odenmedi|vadeli|borc|sonra odeyecegim|veresiye|odenecek|acik hesap/.test(f)
    ? false
    : /odedim|pesin|nakit|kartla|kredi karti|odendi|harcadim|odedik/.test(f)
      ? true
      : null;
  const supplier = findMentioned(text, ctx.contacts.filter((c) => c.type !== "MUSTERI"));
  const supplierWords = nameWordsOf(supplier);
  return {
    ...out,
    intent: "ADD_EXPENSE",
    categoryName: category?.name ?? null,
    // Gider açıklamasında "müşteri" anlamlıdır ("Müşteri yemeği"); faturada ise dolgu kelimesidir.
    description: residualText(text, (t) => supplierWords.some((w) => tokenMatches(t, w)), new Set(["musteri"])),
    amount,
    currency,
    vatRate: vat.rate,
    vatIncluded: vat.included,
    kkegHint: kkeg.likely,
    paidNow,
    contactName: supplier?.name ?? null,
  };
}

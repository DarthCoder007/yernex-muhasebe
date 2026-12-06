/**
 * V2.1-B1 · Fiş / fatura okuma — saf yardımcılar (veritabanı ve ağ yok).
 *
 * Claude Vision'dan gelen ham alanları (`receiptExtractionSchema`) doğrular ve tutarlı hale getirir:
 * VKN/TCKN sağlaması, tarih aralığı, izin verilen KDV oranları (%0 · %1 · %10 · %20), eksik tutarların
 * birbirinden türetilmesi, net + KDV ≈ toplam kontrolü, şirket kategorisine eşleme ve KKEG ipucu.
 * Sonuç gider formuna doğrudan aktarılabilir; kullanıcı kaydetmeden önce kontrol eder.
 */
import { z } from "zod";
import { Decimal, round2 } from "@/lib/money";
import { isValidTckn, isValidVkn } from "@/lib/validations/tax-id";
import { fold, guessCategory, kkegLikely, matchByName, type CategoryLike } from "@/lib/ai/intent-parser";

export const ALLOWED_VAT_RATES = [0, 1, 10, 20] as const;
export type AllowedVatRate = (typeof ALLOWED_VAT_RATES)[number];

/** Claude'un dolduracağı şema (yapılandırılmış çıktı). Sayısal kısıt yok; sınırlar normalizasyonda uygulanır. */
export const receiptExtractionSchema = z.object({
  isReceipt: z.boolean().describe("Görsel bir fiş, fatura, gider pusulası veya makbuz mu?"),
  merchantName: z.string().nullable().describe("Satıcı / firma unvanı (belgede yazdığı gibi)"),
  taxId: z.string().nullable().describe("Satıcının VKN (10 hane) veya TCKN (11 hane); yoksa null"),
  documentNumber: z.string().nullable().describe("Fiş no / fatura no / Z no; yoksa null"),
  date: z.string().nullable().describe("Belge tarihi YYYY-MM-DD"),
  currency: z.enum(["TRY", "USD", "EUR"]).nullable(),
  netAmount: z.number().nullable().describe("KDV hariç toplam (matrah)"),
  vatRate: z.number().nullable().describe("Baskın KDV oranı yüzde olarak: 0, 1, 10 veya 20"),
  vatAmount: z.number().nullable().describe("Toplam KDV (TOPKDV)"),
  totalAmount: z.number().nullable().describe("Genel toplam (KDV dahil, ödenen)"),
  itemsSummary: z.string().nullable().describe("Satın alınanların 3–8 kelimelik Türkçe özeti"),
  suggestedCategory: z.string().nullable().describe("Verilen kategori listesinden birebir bir ad; uygun yoksa null"),
  isKkegLikely: z.boolean().describe("Kanunen kabul edilmeyen gider olma ihtimali yüksek mi?"),
  kkegReason: z.string().nullable(),
  confidence: z.number().describe("0 ile 1 arası genel güven"),
  hasMultipleVatRates: z.boolean().describe("Belgede birden fazla KDV oranı var mı?"),
});
export type ReceiptExtraction = z.infer<typeof receiptExtractionSchema>;

export type ReceiptScanResult = {
  merchantName: string | null;
  taxId: string | null;
  taxIdType: "VKN" | "TCKN" | null;
  documentNumber: string | null;
  date: string | null;
  currency: "TRY" | "USD" | "EUR";
  /** Para tutarları nokta ondalıklı metin ("1250.50"); form doğrudan kullanır. */
  netAmount: string | null;
  vatRate: AllowedVatRate | null;
  vatAmount: string | null;
  totalAmount: string | null;
  description: string | null;
  suggestedCategory: { id: string; name: string } | null;
  isKkegLikely: boolean;
  kkegReason: string | null;
  /** 0–1 */
  confidence: number;
  warnings: string[];
};

type Ctx = { categories: (CategoryLike & { isKkegDefault?: boolean })[]; today: string };

const money = (n: number | null | undefined) =>
  n === null || n === undefined || !Number.isFinite(n) || n < 0 ? null : round2(new Decimal(n));

/** VKN/TCKN: rakam dışını atar, sağlamasını doğrular. */
export function normalizeTaxId(raw: string | null | undefined): { taxId: string | null; type: "VKN" | "TCKN" | null } {
  const digits = raw?.replace(/\D/g, "") ?? "";
  if (digits.length === 10 && isValidVkn(digits)) return { taxId: digits, type: "VKN" };
  if (digits.length === 11 && isValidTckn(digits)) return { taxId: digits, type: "TCKN" };
  return { taxId: null, type: null };
}

/** YYYY-MM-DD veya GG.AA.YYYY → YYYY-MM-DD; geçersiz, 10 yıldan eski veya gelecekteki tarih → null. */
export function normalizeReceiptDate(raw: string | null | undefined, today: string): string | null {
  if (!raw) return null;
  const s = raw.trim();
  let y: number, m: number, d: number;
  let hit = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (hit) [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else if ((hit = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/))) [d, m, y] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  const iso = dt.toISOString().slice(0, 10);
  const minYear = Number(today.slice(0, 4)) - 10;
  if (iso > today || y < minYear) return null;
  return iso;
}

/** Oranı izin verilen KDV oranına oturtur; yoksa tutarlardan (KDV / net) en yakın orana ±0,6 puan toleransla çıkarır. */
export function resolveVatRate(rate: number | null, net: Decimal | null, vat: Decimal | null): AllowedVatRate | null {
  if (rate !== null && (ALLOWED_VAT_RATES as readonly number[]).includes(rate)) return rate as AllowedVatRate;
  if (net && vat && net.gt(0)) {
    const implied = vat.div(net).mul(100).toNumber();
    const best = ALLOWED_VAT_RATES.reduce((a, b) => (Math.abs(b - implied) < Math.abs(a - implied) ? b : a));
    if (Math.abs(best - implied) <= 0.6) return best;
  }
  return null;
}

/**
 * Ham çıkarımı forma hazır sonuca çevirir. Eksik tutarlar türetilir:
 *  - net yoksa: toplam / (1 + oran) · KDV = toplam − net
 *  - toplam yoksa: net + KDV (KDV yoksa net × oran)
 *  - net + KDV ile toplam 0,05'ten fazla farklıysa uyarı ve güven düşüşü.
 */
export function normalizeReceipt(raw: ReceiptExtraction, ctx: Ctx): ReceiptScanResult {
  const warnings: string[] = [];
  let confidence = Math.min(1, Math.max(0, Number.isFinite(raw.confidence) ? raw.confidence : 0.5));
  if (!raw.isReceipt) {
    warnings.push("Görsel bir fiş veya fatura gibi görünmüyor; alanları kontrol edin.");
    confidence = Math.min(confidence, 0.3);
  }

  let net = money(raw.netAmount);
  let vat = money(raw.vatAmount);
  let total = money(raw.totalAmount);
  let rate = resolveVatRate(raw.vatRate, net, vat);
  if (raw.vatRate !== null && rate !== raw.vatRate) {
    warnings.push(
      rate === null
        ? `Okunan KDV oranı (%${raw.vatRate}) geçerli oranlardan biri değil; oranı seçin.`
        : `Okunan KDV oranı (%${raw.vatRate}) yerine tutarlardan hesaplanan %${rate} kullanıldı.`,
    );
  }

  if (!net && total && vat && vat.lte(total)) net = total.minus(vat);
  if (!net && total && rate !== null) net = round2(total.div(new Decimal(1).plus(new Decimal(rate).div(100))));
  if (!vat && net && total && total.gte(net)) vat = total.minus(net);
  if (!vat && net && rate !== null) vat = round2(net.mul(rate).div(100));
  if (!total && net && vat) total = net.plus(vat);
  if (rate === null) rate = resolveVatRate(null, net, vat);

  if (net && vat && total && net.plus(vat).minus(total).abs().gt("0.05")) {
    warnings.push("Net + KDV genel toplamı tutmuyor; tutarları kontrol edin.");
    confidence = Math.max(0, confidence - 0.25);
  }
  if (!net) {
    warnings.push("Tutar okunamadı.");
    confidence = Math.min(confidence, 0.3);
  }
  if (raw.hasMultipleVatRates) {
    warnings.push("Belgede birden fazla KDV oranı var; baskın oran seçildi. Gerekirse kalemleri ayrı gider olarak girin.");
  }

  const tax = normalizeTaxId(raw.taxId);
  if (raw.taxId && !tax.taxId) warnings.push("VKN/TCKN okunamadı veya sağlaması tutmadı.");

  const date = normalizeReceiptDate(raw.date, ctx.today);
  if (raw.date && !date) warnings.push("Belge tarihi okunamadı veya ileri bir tarih; bugünün tarihi kullanılacak.");

  const merchant = raw.merchantName?.trim().slice(0, 200) || null;
  const summary = raw.itemsSummary?.trim().slice(0, 200) || null;
  const description = [merchant, summary].filter(Boolean).join(" — ").slice(0, 500) || null;

  const category =
    matchByName(raw.suggestedCategory, ctx.categories) ?? guessCategory([summary, merchant].filter(Boolean).join(" "), ctx.categories);
  const kkegRule = kkegLikely([summary, merchant].filter(Boolean).join(" "), category);
  const isKkegLikely = raw.isKkegLikely || kkegRule.likely;

  return {
    merchantName: merchant,
    taxId: tax.taxId,
    taxIdType: tax.type,
    documentNumber: raw.documentNumber?.trim().slice(0, 50) || null,
    date,
    currency: raw.currency ?? "TRY",
    netAmount: net?.toFixed(2) ?? null,
    vatRate: rate,
    vatAmount: vat?.toFixed(2) ?? null,
    totalAmount: total?.toFixed(2) ?? null,
    description,
    suggestedCategory: category ? { id: category.id, name: category.name } : null,
    isKkegLikely,
    kkegReason: isKkegLikely ? (raw.kkegReason?.trim() || kkegRule.reason || "KKEG olabilir; mali müşavirinize danışın.") : null,
    confidence: Math.round(confidence * 100) / 100,
    warnings,
  };
}

/** Güven etiketi (arayüz). */
export function confidenceLabel(c: number): { label: string; tone: "high" | "medium" | "low" } {
  if (c >= 0.8) return { label: "Yüksek güven", tone: "high" };
  if (c >= 0.5) return { label: "Orta güven", tone: "medium" };
  return { label: "Düşük güven", tone: "low" };
}

/** Tedarikçiyi önce VKN/TCKN'ye, sonra unvana göre bulur. */
export function matchSupplier<T extends { id: string; name: string; taxNumber?: string | null }>(
  r: Pick<ReceiptScanResult, "taxId" | "merchantName">,
  contacts: T[],
): T | null {
  if (r.taxId) {
    const byTax = contacts.find((c) => c.taxNumber === r.taxId);
    if (byTax) return byTax;
  }
  if (!r.merchantName) return null;
  const strip = (s: string) =>
    fold(s)
      .replace(/\b(ltd|sti|limited|sirketi|a\.?s|anonim|san|tic|ve)\b\.?/g, " ")
      .replace(/[^a-z0-9 ]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const m = strip(r.merchantName);
  if (m.length < 3) return null;
  return contacts.find((c) => {
    const n = strip(c.name);
    return n.length >= 3 && (n === m || m.startsWith(n) || n.startsWith(m));
  }) ?? null;
}

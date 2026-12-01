/**
 * Gelir / kurumlar vergisi tahminleri ve ortak kâr dağıtımı — saf fonksiyonlar (decimal.js).
 *
 * 2026 gelir vergisi tarifesi — ücret dışındaki gelirler (ticari kazanç), GVK md. 103,
 * Gelir Vergisi Genel Tebliği Seri No: 332 (RG 31.12.2025). Her yıl yeniden değerlenir;
 * yeni yıl tarifesi yayımlandığında INCOME_TAX_BRACKETS güncellenmelidir.
 */
import { Decimal, round2 } from "@/lib/money";

export const INCOME_TAX_YEAR = 2026;

/** [üst sınır (dahil), oran %] — son dilim sınırsız. */
export const INCOME_TAX_BRACKETS: readonly (readonly [number | null, number])[] = [
  [190_000, 15],
  [400_000, 20],
  [1_000_000, 27],
  [5_300_000, 35],
  [null, 40],
];

export const CORPORATE_TAX_RATE = 25;
export const PROVISIONAL_TAX_RATE = { GELIR: 15, KURUMLAR: 25 } as const;

export type IncomeTaxResult = {
  base: string;
  tax: string;
  /** Matrahın girdiği en yüksek dilim oranı (%) */
  marginalRate: number;
  /** Ortalama (efektif) oran (%), 2 ondalık */
  effectiveRate: string;
  breakdown: { from: string; to: string | null; rate: number; tax: string }[];
};

/** Artan oranlı gelir vergisi; matrah ≤ 0 ise vergi 0. */
export function computeIncomeTax(baseValue: Decimal.Value): IncomeTaxResult {
  const base = Decimal.max(new Decimal(baseValue), 0);
  let lower = new Decimal(0);
  let total = new Decimal(0);
  let marginalRate = INCOME_TAX_BRACKETS[0][1];
  const breakdown: IncomeTaxResult["breakdown"] = [];
  for (const [upper, rate] of INCOME_TAX_BRACKETS) {
    if (base.lte(lower)) break;
    const cap = upper === null ? base : Decimal.min(base, upper);
    const slice = cap.minus(lower);
    const tax = round2(slice.times(rate).div(100));
    total = total.plus(tax);
    marginalRate = rate;
    breakdown.push({ from: lower.toFixed(2), to: upper === null ? null : new Decimal(upper).toFixed(2), rate, tax: tax.toFixed(2) });
    if (upper === null) break;
    lower = new Decimal(upper);
  }
  return {
    base: base.toFixed(2),
    tax: total.toFixed(2),
    marginalRate,
    effectiveRate: base.isZero() ? "0.00" : total.div(base).times(100).toFixed(2),
    breakdown,
  };
}

/** Düz oranlı vergi (kurumlar %25, geçici vergi %15/%25); matrah ≤ 0 → 0. */
export function flatTax(baseValue: Decimal.Value, rate: number) {
  return round2(Decimal.max(new Decimal(baseValue), 0).times(rate).div(100)).toFixed(2);
}

/**
 * Kâr/zararı ortaklara pay oranlarına göre böler. Kuruş yuvarlamasından doğan fark
 * en büyük kalanlara dağıtılır → toplam her zaman girdiye birebir eşittir.
 */
export function distributeProfit<T extends { sharePercent: string }>(
  profitValue: Decimal.Value,
  partners: T[],
): (T & { amount: string })[] {
  if (partners.length === 0) return [];
  const profit = new Decimal(profitValue);
  const cents = profit.times(100);
  const raw = partners.map((p) => cents.times(p.sharePercent).div(100));
  const floored = raw.map((r) => r.toDecimalPlaces(0, Decimal.ROUND_FLOOR));
  let remainder = cents.minus(floored.reduce((a, b) => a.plus(b), new Decimal(0))).toNumber();
  const order = raw
    .map((r, i) => ({ i, frac: r.minus(floored[i]) }))
    .sort((a, b) => b.frac.comparedTo(a.frac) || a.i - b.i);
  const final = [...floored];
  for (let k = 0; remainder > 0; k = (k + 1) % order.length, remainder--) {
    final[order[k].i] = final[order[k].i].plus(1);
  }
  return partners.map((p, i) => ({ ...p, amount: final[i].div(100).toFixed(2) }));
}

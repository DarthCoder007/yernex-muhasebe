import { Decimal, round2, type CurrencyCode } from "./money";

/**
 * Döviz paritesi gösterim kuralı (istemci + sunucu ortak):
 *   - Taraflardan biri TRY ise:  1 [döviz] = kur TRY      (örn. 1 USD = 42,0757 TL)
 *   - USD ↔ EUR:                 1 EUR = kur USD          (piyasa konvansiyonu EUR/USD)
 */
export function fxPair(a: CurrencyCode, b: CurrencyCode): { base: CurrencyCode; quote: CurrencyCode } {
  if (a === "TRY") return { base: b, quote: "TRY" };
  if (b === "TRY") return { base: a, quote: "TRY" };
  return { base: "EUR", quote: "USD" };
}

/** `amount` tutarını `from`'dan `to`'ya, parite kuruyla çevirir (2 haneye yuvarlanır). */
export function convertWithPairRate(amount: Decimal.Value, from: CurrencyCode, to: CurrencyCode, rate: Decimal.Value) {
  if (from === to) return round2(amount);
  const r = new Decimal(rate);
  if (r.lte(0)) throw new Error("Kur sıfırdan büyük olmalıdır");
  const { base } = fxPair(from, to);
  return round2(from === base ? new Decimal(amount).mul(r) : new Decimal(amount).div(r));
}

type TcmbRates = Record<"USD" | "EUR", { buying: string; selling: string }>;

/**
 * Virman için önerilen parite kuru. TL → döviz alımında banka döviz satar (satış kuru),
 * döviz → TL bozdurmada döviz alır (alış kuru). USD/EUR çapraz kur satış kurlarından türetilir.
 */
export function suggestPairRate(from: CurrencyCode, to: CurrencyCode, rates: TcmbRates): string | null {
  if (from === to) return null;
  if (from === "TRY" && to !== "TRY") return rates[to].selling;
  if (to === "TRY" && from !== "TRY") return rates[from].buying;
  return new Decimal(rates.EUR.selling).div(rates.USD.selling).toDecimalPlaces(4).toFixed(4);
}

/** Bir dövizin TL karşılığı için kur (değerlemede VUK gereği TCMB döviz alış kuru). */
export function tryValuationRate(currency: CurrencyCode, rates: TcmbRates): string {
  return currency === "TRY" ? "1" : rates[currency].buying;
}

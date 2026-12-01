/**
 * Tutarı Türkçe yazıya çevirir (faturalardaki "Yalnız: ..." satırı için).
 * Float kullanılmaz; tam kısım BigInt ile işlenir.
 *   amountToWordsTr("1234.50", "TRY") → "Bin İki Yüz Otuz Dört Türk Lirası Elli Kuruş"
 */
import type { CurrencyCode } from "./money";

const ONES = ["", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];
const TENS = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"];
const GROUPS = ["", "bin", "milyon", "milyar", "trilyon", "katrilyon"];

const CURRENCY_WORDS: Record<CurrencyCode, [string, string]> = {
  TRY: ["Türk Lirası", "Kuruş"],
  USD: ["ABD Doları", "Sent"],
  EUR: ["Avro", "Sent"],
};

function threeDigits(n: number): string[] {
  const h = Math.floor(n / 100);
  const t = Math.floor((n % 100) / 10);
  const o = n % 10;
  const words: string[] = [];
  if (h === 1) words.push("yüz");
  else if (h > 1) words.push(ONES[h], "yüz");
  if (t) words.push(TENS[t]);
  if (o) words.push(ONES[o]);
  return words;
}

export function integerToWordsTr(value: bigint): string {
  if (value === BigInt(0)) return "sıfır";
  const words: string[] = [];
  let n = value;
  let group = 0;
  while (n > BigInt(0)) {
    const chunk = Number(n % BigInt(1000));
    if (chunk) {
      // Türkçede "bir bin" denmez, yalnızca "bin".
      const part = group === 1 && chunk === 1 ? [] : threeDigits(chunk);
      words.unshift(...part, ...(GROUPS[group] ? [GROUPS[group]] : []));
    }
    n /= BigInt(1000);
    group++;
  }
  return words.join(" ");
}

const capitalize = (s: string) =>
  s
    .split(" ")
    .map((w) => w.charAt(0).toLocaleUpperCase("tr-TR") + w.slice(1))
    .join(" ");

export function amountToWordsTr(amount: string, currency: CurrencyCode = "TRY"): string {
  const [intPart, frac = ""] = amount.replace("-", "").split(".");
  const cents = Number((frac + "00").slice(0, 2));
  const [major, minor] = CURRENCY_WORDS[currency];
  const main = `${capitalize(integerToWordsTr(BigInt(intPart || "0")))} ${major}`;
  return cents ? `${main} ${capitalize(integerToWordsTr(BigInt(cents)))} ${minor}` : main;
}

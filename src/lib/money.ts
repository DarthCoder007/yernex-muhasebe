import Decimal from "decimal.js";

/**
 * Parasal hesaplamalar için tek giriş noktası (istemci + sunucu güvenli).
 * KURAL: Tutarlar hiçbir zaman JS `number` ile hesaplanmaz; decimal.js kullanılır,
 * Prisma'ya "1234.56" biçiminde string olarak verilir.
 */
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };

export type CurrencyCode = "TRY" | "USD" | "EUR";

/** Decimal(15,2) üst sınırı. */
export const MAX_MONEY = new Decimal("9999999999999.99");

/**
 * Kullanıcı girdisini Decimal'e çevirir. Hem "1.234,56" (TR) hem "1234.56" kabul edilir.
 * `money` modunda tek nokta + tam 3 hane ("1.250") binlik ayıracı sayılır;
 * `rate` modunda nokta her zaman ondalık ayıracıdır ("42.075" = 42,075).
 */
export function parseDecimalInput(raw: unknown, mode: "money" | "rate" = "money"): Decimal | null {
  if (raw instanceof Decimal) return raw;
  if (typeof raw === "number") return Number.isFinite(raw) ? new Decimal(String(raw)) : null;
  if (typeof raw !== "string") return null;

  let s = raw.trim().replace(/[\s₺]|TL$/gi, "");
  if (!s) return null;
  const negative = s.startsWith("-") || s.startsWith("−");
  if (negative) s = s.slice(1);

  if (s.includes(",")) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else {
    const dots = (s.match(/\./g) ?? []).length;
    if (dots > 1 || (mode === "money" && /^\d{1,3}\.\d{3}$/.test(s))) s = s.replace(/\./g, "");
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;

  const d = new Decimal(s);
  return negative ? d.neg() : d;
}

/** Bankacı yuvarlaması değil, ticari yuvarlama (ROUND_HALF_UP) ile 2 haneye. */
export function round2(d: Decimal.Value): Decimal {
  return new Decimal(d).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** Prisma Decimal, decimal.js ya da string'i decimal.js'e çevirir. */
export function toDecimal(v: { toString(): string } | string | null | undefined): Decimal {
  return new Decimal(v == null ? "0" : v.toString());
}

const fmtCache = new Map<string, Intl.NumberFormat>();

/** "1234.5" → "₺1.234,50" / "$1.234,50". Float'a çevirmeden biçimlendirir. */
export function formatMoney(value: Decimal.Value, currency: CurrencyCode = "TRY", opts?: { signDisplay?: "auto" | "never" | "always" }) {
  const key = `${currency}:${opts?.signDisplay ?? "auto"}`;
  let fmt = fmtCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat("tr-TR", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
      signDisplay: opts?.signDisplay ?? "auto",
    });
    fmtCache.set(key, fmt);
  }
  // Intl.NumberFormat string kabul eder (ES2023); hassasiyet kaybı olmaz.
  return fmt.format(new Decimal(value).toFixed(2) as unknown as number);
}

/** "42.0757" → "42,0757" */
export function formatRate(value: Decimal.Value, digits = 4) {
  return new Intl.NumberFormat("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(
    new Decimal(value).toFixed(digits) as unknown as number,
  );
}

export const CURRENCY_SYMBOL: Record<CurrencyCode, string> = { TRY: "₺", USD: "$", EUR: "€" };

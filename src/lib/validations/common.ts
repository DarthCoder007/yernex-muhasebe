import { z } from "zod";
import { MAX_MONEY, parseDecimalInput } from "@/lib/money";

/** Form'dan gelen "on"/"true" ve JSON'dan gelen boolean'ı aynı şekilde kabul eder. */
export const formBoolean = z.preprocess((v) => v === true || v === "true" || v === "on", z.boolean());

/** Boş string / null / undefined → null; aksi halde kırpılmış metin. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `En fazla ${max} karakter`)
    .nullish()
    .transform((v) => (v ? v : null));

export const CURRENCIES = ["TRY", "USD", "EUR"] as const;
export const currencySchema = z.enum(CURRENCIES, { error: "Para birimi seçin" });

/**
 * Parasal tutar → "1234.56" string'i (Prisma Decimal(15,2) için).
 * TR ("1.234,56") ve nokta ondalıklı ("1234.56") girdileri kabul eder.
 */
export function moneySchema(opts: { allowZero?: boolean; allowNegative?: boolean; label?: string } = {}) {
  const label = opts.label ?? "Tutar";
  return z.unknown().transform((v, ctx) => {
    const d = parseDecimalInput(v, "money");
    if (!d) {
      ctx.addIssue({ code: "custom", message: `Geçerli bir ${label.toLocaleLowerCase("tr-TR")} girin` });
      return z.NEVER;
    }
    if (d.decimalPlaces() > 2) {
      ctx.addIssue({ code: "custom", message: `${label} en fazla 2 ondalık hane içerebilir` });
      return z.NEVER;
    }
    if (d.abs().gt(MAX_MONEY)) {
      ctx.addIssue({ code: "custom", message: `${label} çok büyük` });
      return z.NEVER;
    }
    if (!opts.allowNegative && d.isNeg() && !d.isZero()) {
      ctx.addIssue({ code: "custom", message: `${label} negatif olamaz` });
      return z.NEVER;
    }
    if (!opts.allowZero && d.isZero()) {
      ctx.addIssue({ code: "custom", message: `${label} sıfırdan büyük olmalıdır` });
      return z.NEVER;
    }
    return d.toFixed(2);
  });
}

/** Boş bırakılabilen tutar: boşsa `fallback` döner. */
export function optionalMoneySchema<F extends string | null>(fallback: F, opts: Parameters<typeof moneySchema>[0] = {}) {
  return z
    .preprocess((v) => (v === undefined || v === null || v === "" ? undefined : v), moneySchema(opts).optional())
    .transform((v): string | F => v ?? fallback);
}

const rateSchema = z.unknown().transform((v, ctx) => {
  const d = parseDecimalInput(v, "rate");
  if (!d || d.lte(0)) {
    ctx.addIssue({ code: "custom", message: "Geçerli bir kur girin" });
    return z.NEVER;
  }
  if (d.decimalPlaces() > 6) {
    ctx.addIssue({ code: "custom", message: "Kur en fazla 6 ondalık hane içerebilir" });
    return z.NEVER;
  }
  return d.toFixed();
});

/**
 * Döviz kuru → en fazla 6 ondalık, pozitif string. Boş/eksikse null.
 * Not: Zod v4'te `z.unknown().transform()` nesne anahtarı olarak eksik bırakılamaz;
 * bu yüzden eksik değer preprocess + optional ile ele alınır.
 */
export const optionalRateSchema = z
  .preprocess((v) => (v === undefined || v === null || v === "" ? undefined : v), rateSchema.optional())
  .transform((v) => v ?? null);

/** İstanbul saatine göre bugünün tarihi (YYYY-MM-DD). */
export function todayIstanbul() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
}

export const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalıdır")
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), "Geçersiz tarih");

/** "2026-12-01" → @db.Date için UTC gece yarısı. */
export function dateOnlyToDate(v: string) {
  return new Date(`${v}T00:00:00.000Z`);
}

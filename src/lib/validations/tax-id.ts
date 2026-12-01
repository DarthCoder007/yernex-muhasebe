import { z } from "zod";

/** 10 haneli VKN algoritma kontrolü (GİB). */
export function isValidVkn(value: string): boolean {
  if (!/^\d{10}$/.test(value)) return false;
  const d = value.split("").map(Number);
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    const tmp = (d[i] + 9 - i) % 10;
    let v = (tmp * 2 ** (9 - i)) % 9;
    if (tmp !== 0 && v === 0) v = 9;
    sum += v;
  }
  return (10 - (sum % 10)) % 10 === d[9];
}

/** 11 haneli TCKN algoritma kontrolü. */
export function isValidTckn(value: string): boolean {
  if (!/^[1-9]\d{10}$/.test(value)) return false;
  const d = value.split("").map(Number);
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  const d10 = (((odd * 7 - even) % 10) + 10) % 10;
  const d11 = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
  return d[9] === d10 && d[10] === d11;
}

export const vknSchema = z.string().refine(isValidVkn, "Geçersiz VKN");
export const tcknSchema = z.string().refine(isValidTckn, "Geçersiz TCKN");

/** Uzunluğa göre VKN (10) veya TCKN (11) doğrular. */
export const taxNumberSchema = z
  .string()
  .trim()
  .refine(
    (v) => (v.length === 10 ? isValidVkn(v) : v.length === 11 ? isValidTckn(v) : false),
    "Geçersiz VKN/TCKN",
  );

/** Türkiye'de geçerli KDV oranları. */
export const VAT_RATES = [0, 1, 10, 20] as const;
export const vatRateSchema = z.coerce
  .number()
  .refine((v) => (VAT_RATES as readonly number[]).includes(v), "KDV oranı 0, 1, 10 veya 20 olmalıdır");

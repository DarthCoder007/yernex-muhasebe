/** Boşlukları siler, büyük harfe çevirir. */
export function normalizeIban(value: string) {
  return value.replace(/\s+/g, "").toUpperCase();
}

/**
 * TR IBAN doğrulaması: "TR" + 2 kontrol hanesi + 5 banka kodu + 1 rezerv (0) + 16 hesap no = 26 karakter,
 * ISO 13616 mod-97 kontrolü.
 */
export function isValidTrIban(value: string): boolean {
  const s = normalizeIban(value);
  if (!/^TR\d{7}0\d{16}$/.test(s)) return false;
  const rearranged = s.slice(4) + s.slice(0, 4);
  const numeric = rearranged.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rem = 0;
  for (const ch of numeric) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1;
}

/** "TR330006100519786457841326" → "TR33 0006 1005 1978 6457 8413 26" */
export function formatIban(value: string) {
  return normalizeIban(value).replace(/(.{4})(?=.)/g, "$1 ");
}

import { randomInt } from "node:crypto";

/** Karıştırılabilen karakterler (0/O, 1/l/I) çıkarılmış alfabe. */
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Okunması kolay, en az bir harf + bir rakam içeren geçici şifre (kriptografik rastgelelik). */
export function generateTempPassword(length = 12) {
  for (;;) {
    let s = "";
    for (let i = 0; i < length; i++) s += ALPHABET[randomInt(ALPHABET.length)];
    if (/\d/.test(s) && /[A-Za-z]/.test(s)) return s;
  }
}

import { describe, expect, it } from "vitest";
import { amountToWordsTr, integerToWordsTr } from "@/lib/num-to-words-tr";

describe("integerToWordsTr", () => {
  it.each([
    [0, "sıfır"],
    [1, "bir"],
    [10, "on"],
    [19, "on dokuz"],
    [100, "yüz"],
    [101, "yüz bir"],
    [200, "iki yüz"],
    [1000, "bin"],
    [1001, "bin bir"],
    [2000, "iki bin"],
    [11000, "on bir bin"],
    [100000, "yüz bin"],
    [1000000, "bir milyon"],
    [1234567, "bir milyon iki yüz otuz dört bin beş yüz altmış yedi"],
  ])("%i → %s", (n, words) => {
    expect(integerToWordsTr(BigInt(n))).toBe(words);
  });
});

describe("amountToWordsTr", () => {
  it("TL ve kuruş", () => {
    expect(amountToWordsTr("1234.50")).toBe("Bin İki Yüz Otuz Dört Türk Lirası Elli Kuruş");
  });
  it("kuruşsuz", () => {
    expect(amountToWordsTr("12000.00")).toBe("On İki Bin Türk Lirası");
  });
  it("döviz", () => {
    expect(amountToWordsTr("100.05", "USD")).toBe("Yüz ABD Doları Beş Sent");
  });
  it("büyük tutar hassasiyeti (float yok)", () => {
    expect(amountToWordsTr("9999999999999.99")).toBe(
      "Dokuz Trilyon Dokuz Yüz Doksan Dokuz Milyar Dokuz Yüz Doksan Dokuz Milyon Dokuz Yüz Doksan Dokuz Bin Dokuz Yüz Doksan Dokuz Türk Lirası Doksan Dokuz Kuruş",
    );
  });
});

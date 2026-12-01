import { describe, expect, it } from "vitest";
import {
  calculateExpense,
  calculateInvoice,
  calculateLine,
  formatTevkifatRatio,
  parseTevkifatRatio,
  TaxEngineError,
  tevkifatRateForCode,
} from "@/services/tax-engine";

/** Decimal sonuçlarını 2 haneli string olarak karşılaştırmak için. */
const s = (d: { toFixed(n: number): string }) => d.toFixed(2);

describe("calculateLine — satır tutarı ve iskonto", () => {
  it("miktar × birim fiyat, %20 KDV", () => {
    const l = calculateLine({ quantity: 3, unitPrice: "100", vatRate: 20 });
    expect(s(l.gross)).toBe("300.00");
    expect(s(l.lineSubtotal)).toBe("300.00");
    expect(s(l.vatAmount)).toBe("60.00");
    expect(s(l.lineTotal)).toBe("360.00");
  });

  it("yüzde iskonto matrahtan düşülür, KDV iskontolu tutar üzerinden hesaplanır", () => {
    const l = calculateLine({ quantity: 1, unitPrice: "1000", discountRate: 10, vatRate: 20 });
    expect(s(l.discountAmount)).toBe("100.00");
    expect(s(l.lineSubtotal)).toBe("900.00");
    expect(s(l.vatAmount)).toBe("180.00");
    expect(s(l.lineTotal)).toBe("1080.00");
  });

  it("%100 iskonto sıfır tutarlı satır üretir", () => {
    const l = calculateLine({ quantity: 2, unitPrice: "50", discountRate: 100, vatRate: 20 });
    expect(s(l.lineTotal)).toBe("0.00");
  });

  it("ondalıklı miktar ve ticari yuvarlama (ROUND_HALF_UP)", () => {
    // 1,2345 × 10,00 = 12,345 → 12,35
    const l = calculateLine({ quantity: "1.2345", unitPrice: "10.00", vatRate: 1 });
    expect(s(l.gross)).toBe("12.35");
    // 12,35 × %1 = 0,1235 → 0,12
    expect(s(l.vatAmount)).toBe("0.12");
  });

  it("KDV yuvarlaması: 99,99 × %20 = 19,998 → 20,00", () => {
    const l = calculateLine({ quantity: 3, unitPrice: "33.33", vatRate: 20 });
    expect(s(l.gross)).toBe("99.99");
    expect(s(l.vatAmount)).toBe("20.00");
  });

  it("kayan nokta hatası yok: 3 × 0,10 = 0,30", () => {
    const l = calculateLine({ quantity: 3, unitPrice: "0.10", vatRate: 0 });
    expect(l.gross.toFixed(2)).toBe("0.30");
    expect(l.gross.equals("0.3")).toBe(true);
  });

  it("çok büyük tutarlarda hassasiyet korunur", () => {
    const l = calculateLine({ quantity: 1, unitPrice: "999999999.99", vatRate: 20 });
    expect(s(l.vatAmount)).toBe("200000000.00");
    expect(s(l.lineTotal)).toBe("1199999999.99");
  });
});

describe("calculateLine — doğrulama", () => {
  it.each([
    [{ quantity: 0, unitPrice: 1, vatRate: 20 }, /miktar/],
    [{ quantity: 1, unitPrice: -1, vatRate: 20 }, /birim fiyat/],
    [{ quantity: 1, unitPrice: 1, vatRate: 18 }, /KDV oranı/],
    [{ quantity: 1, unitPrice: 1, vatRate: 8 }, /KDV oranı/],
    [{ quantity: 1, unitPrice: 1, vatRate: 20, discountRate: 101 }, /iskonto/],
    [{ quantity: 1, unitPrice: 1, vatRate: 20, tevkifatRate: "1.1" }, /tevkifat/],
    [{ quantity: 1, unitPrice: 1, vatRate: 0, tevkifatRate: "0.5" }, /KDV'siz satırda tevkifat/],
  ])("geçersiz girdi reddedilir: %o", (input, msg) => {
    expect(() => calculateLine(input)).toThrow(TaxEngineError);
    expect(() => calculateLine(input)).toThrow(msg);
  });
});

describe("KDV tevkifatı", () => {
  it("5/10 tevkifat: KDV alıcı ve satıcı arasında yarı yarıya bölünür", () => {
    const t = calculateInvoice({ lines: [{ quantity: 1, unitPrice: "10000", vatRate: 20, tevkifatRate: "0.5" }] });
    expect(s(t.vatTotal)).toBe("2000.00");
    expect(s(t.tevkifatTotal)).toBe("1000.00");
    expect(s(t.sellerVatTotal)).toBe("1000.00");
    expect(s(t.grandTotal)).toBe("12000.00");
    expect(s(t.payableTotal)).toBe("11000.00");
  });

  it("9/10 tevkifat (602 danışmanlık)", () => {
    const rate = tevkifatRateForCode("602")!;
    const t = calculateInvoice({ lines: [{ quantity: 1, unitPrice: "5000", vatRate: 20, tevkifatRate: rate }] });
    expect(s(t.vatTotal)).toBe("1000.00");
    expect(s(t.tevkifatTotal)).toBe("900.00");
    expect(s(t.sellerVatTotal)).toBe("100.00");
    expect(s(t.payableTotal)).toBe("5100.00");
  });

  it("farklı tevkifat oranlı satırlar ayrı ayrı hesaplanır", () => {
    const t = calculateInvoice({
      lines: [
        { quantity: 1, unitPrice: "1000", vatRate: 20, tevkifatRate: "0.7" }, // 200 KDV, 140 tevkifat
        { quantity: 2, unitPrice: "500", vatRate: 20, tevkifatRate: "0.9" }, // 200 KDV, 180 tevkifat
        { quantity: 1, unitPrice: "1000", vatRate: 20 }, // 200 KDV, tevkifatsız
      ],
    });
    expect(s(t.vatTotal)).toBe("600.00");
    expect(s(t.tevkifatTotal)).toBe("320.00");
    expect(s(t.sellerVatTotal)).toBe("280.00");
    expect(s(t.payableTotal)).toBe("3280.00");
  });

  it("tevkifat tutarı yuvarlanır: 33,33 KDV × 7/10 = 23,331 → 23,33", () => {
    const l = calculateLine({ quantity: 1, unitPrice: "166.65", vatRate: 20, tevkifatRate: "0.7" });
    expect(s(l.vatAmount)).toBe("33.33");
    expect(s(l.tevkifatAmount)).toBe("23.33");
    expect(s(l.sellerVatAmount)).toBe("10.00");
  });
});

describe("Stopaj", () => {
  it("serbest meslek makbuzu: %20 stopaj KDV hariç brüt üzerinden", () => {
    const t = calculateInvoice({ lines: [{ quantity: 1, unitPrice: "10000", vatRate: 20 }], stopajRate: 20 });
    expect(s(t.grandTotal)).toBe("12000.00");
    expect(s(t.stopajTotal)).toBe("2000.00");
    expect(s(t.payableTotal)).toBe("10000.00");
  });

  it("tevkifat + stopaj birlikte: Ödenecek = Genel Toplam − Tevkifat − Stopaj", () => {
    const t = calculateInvoice({
      lines: [{ quantity: 1, unitPrice: "10000", vatRate: 20, tevkifatRate: "0.9" }],
      stopajRate: 20,
    });
    expect(s(t.grandTotal)).toBe("12000.00");
    expect(s(t.tevkifatTotal)).toBe("1800.00");
    expect(s(t.stopajTotal)).toBe("2000.00");
    expect(s(t.payableTotal)).toBe("8200.00");
    expect(t.payableTotal.equals(t.grandTotal.minus(t.tevkifatTotal).minus(t.stopajTotal))).toBe(true);
  });

  it("stopaj iskontolu matrah üzerinden hesaplanır", () => {
    const t = calculateInvoice({ lines: [{ quantity: 1, unitPrice: "10000", discountRate: 10, vatRate: 20 }], stopajRate: 20 });
    expect(s(t.netSubtotal)).toBe("9000.00");
    expect(s(t.stopajTotal)).toBe("1800.00");
  });

  it("geçersiz stopaj oranı reddedilir", () => {
    expect(() => calculateInvoice({ lines: [{ quantity: 1, unitPrice: 1, vatRate: 20 }], stopajRate: 120 })).toThrow(/Stopaj/);
  });
});

describe("Çoklu KDV oranları ve belge toplamları", () => {
  const t = calculateInvoice({
    lines: [
      { quantity: 2, unitPrice: "150", vatRate: 20 }, // 300 → 60
      { quantity: 1, unitPrice: "200", vatRate: 10 }, // 200 → 20
      { quantity: 4, unitPrice: "25", discountRate: 20, vatRate: 1 }, // 100 − 20 = 80 → 0,80
      { quantity: 1, unitPrice: "500", vatRate: 0 }, // istisna
      { quantity: 1, unitPrice: "100", vatRate: 20 }, // 100 → 20
    ],
  });

  it("ara toplam, iskonto, matrah", () => {
    expect(s(t.subtotal)).toBe("1200.00");
    expect(s(t.discountTotal)).toBe("20.00");
    expect(s(t.netSubtotal)).toBe("1180.00");
  });

  it("KDV kırılımı oran bazında, artan sırada", () => {
    expect(t.vatBreakdown.map((r) => [r.vatRate, s(r.base), s(r.vatAmount)])).toEqual([
      [0, "500.00", "0.00"],
      [1, "80.00", "0.80"],
      [10, "200.00", "20.00"],
      [20, "400.00", "80.00"],
    ]);
  });

  it("genel toplam = matrah + KDV; kırılım toplamları belge toplamlarına eşit", () => {
    expect(s(t.vatTotal)).toBe("100.80");
    expect(s(t.grandTotal)).toBe("1280.80");
    const base = t.vatBreakdown.reduce((a, r) => a.plus(r.base), t.netSubtotal.minus(t.netSubtotal));
    expect(base.equals(t.netSubtotal)).toBe(true);
  });

  it("belge toplamı satırların yuvarlanmış tutarlarının toplamıdır", () => {
    // 3 satır × (0,05 × %10 = 0,005 → 0,01) = 0,03 ; toplamdan hesaplansaydı 0,15 × %10 = 0,015 → 0,02 olurdu
    const r = calculateInvoice({
      lines: [1, 2, 3].map(() => ({ quantity: 1, unitPrice: "0.05", vatRate: 10 })),
    });
    expect(s(r.vatTotal)).toBe("0.03");
  });

  it("satırsız fatura reddedilir", () => {
    expect(() => calculateInvoice({ lines: [] })).toThrow(/en az bir satır/);
  });

  it("ihracat: tüm satırlar %0 KDV, ödenecek = genel toplam", () => {
    const r = calculateInvoice({ lines: [{ quantity: 10, unitPrice: "1250.50", vatRate: 0 }] });
    expect(s(r.vatTotal)).toBe("0.00");
    expect(s(r.payableTotal)).toBe("12505.00");
  });
});

describe("Gider hesaplama", () => {
  it("kira gideri: net 10.000, %20 KDV, %20 stopaj", () => {
    const e = calculateExpense({ netAmount: "10000", vatRate: 20, stopajRate: 20 });
    expect(s(e.vatAmount)).toBe("2000.00");
    expect(s(e.stopajAmount)).toBe("2000.00");
    expect(s(e.totalAmount)).toBe("12000.00");
    expect(s(e.payableAmount)).toBe("10000.00");
  });

  it("banka masrafı: KDV'siz (BSMV), stopajsız", () => {
    const e = calculateExpense({ netAmount: "15", vatRate: 0 });
    expect(s(e.totalAmount)).toBe("15.00");
    expect(s(e.payableAmount)).toBe("15.00");
  });
});

describe("Tevkifat oranı yardımcıları", () => {
  it.each([
    ["2/10", "0.2"],
    ["5/10", "0.5"],
    ["7/10", "0.7"],
    ["9/10", "0.9"],
    ["10/10", "1"],
    ["0.4", "0.4"],
  ])("%s → %s", (input, expected) => {
    expect(parseTevkifatRatio(input).toFixed()).toBe(expected);
  });

  it("format", () => {
    expect(formatTevkifatRatio("0.7")).toBe("7/10");
    expect(formatTevkifatRatio(0)).toBe("—");
  });

  it("kod → oran", () => {
    expect(tevkifatRateForCode("604")?.toFixed()).toBe("0.5");
    expect(tevkifatRateForCode("999")).toBeNull();
  });

  it("11/10 reddedilir", () => {
    expect(() => parseTevkifatRatio("11/10")).toThrow(TaxEngineError);
  });
});

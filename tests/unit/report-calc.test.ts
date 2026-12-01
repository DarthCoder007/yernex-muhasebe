import { describe, expect, it } from "vitest";
import {
  addMonths,
  computeBurnRunway,
  computeVatPosition,
  formatVatRates,
  lastMonths,
  matchPreset,
  monthEnd,
  monthLabel,
  periodForPreset,
  summarizeReport,
  toTry,
  type PurchaseRow,
  type SalesRow,
} from "@/lib/report-calc";
import { reportPeriodSchema } from "@/lib/validations/report";

describe("tarih yardımcıları", () => {
  it("addMonths yıl sınırını geçer", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-03", -15)).toBe("2024-12");
  });
  it("monthEnd artık yılı bilir", () => {
    expect(monthEnd("2028-02")).toBe("2028-02-29");
    expect(monthEnd("2026-02")).toBe("2026-02-28");
    expect(monthEnd("2026-11")).toBe("2026-11-30");
  });
  it("lastMonths bugünün ayını dahil eder, eskiden yeniye", () => {
    expect(lastMonths("2026-02-15", 3)).toEqual(["2025-12", "2026-01", "2026-02"]);
  });
  it("monthLabel Türkçe", () => {
    expect(monthLabel("2026-08")).toBe("Ağu 2026");
    expect(monthLabel("2026-12", true)).toBe("Aralık 2026");
  });
});

describe("dönem ön ayarları", () => {
  const today = "2026-12-01";
  it.each([
    ["bu-ay", "2026-12-01", "2026-12-31"],
    ["gecen-ay", "2026-11-01", "2026-11-30"],
    ["bu-ceyrek", "2026-10-01", "2026-12-31"],
    ["bu-yil", "2026-01-01", "2026-12-31"],
  ] as const)("%s", (p, from, to) => {
    expect(periodForPreset(p, today)).toEqual({ from, to });
  });
  it("ocakta geçen ay önceki yılın aralığı", () => {
    expect(periodForPreset("gecen-ay", "2027-01-10")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });
  it("çeyrek: şubat → Q1, ağustos → Q3", () => {
    expect(periodForPreset("bu-ceyrek", "2026-02-10")).toEqual({ from: "2026-01-01", to: "2026-03-31" });
    expect(periodForPreset("bu-ceyrek", "2026-08-31")).toEqual({ from: "2026-07-01", to: "2026-09-30" });
  });
  it("matchPreset eşleşen butonu bulur", () => {
    expect(matchPreset("2026-11-01", "2026-11-30", today)).toBe("gecen-ay");
    expect(matchPreset("2026-11-02", "2026-11-30", today)).toBeNull();
  });
});

describe("rapor dönemi şeması", () => {
  it("boşsa içinde bulunulan ayı kullanır", () => {
    const r = reportPeriodSchema.parse({});
    expect(r.from.endsWith("-01")).toBe(true);
    expect(r.from.slice(0, 7)).toBe(r.to.slice(0, 7));
  });
  it("bitiş < başlangıç reddedilir", () => {
    expect(reportPeriodSchema.safeParse({ from: "2026-12-01", to: "2026-11-01" }).success).toBe(false);
  });
  it("3 yıldan uzun aralık reddedilir", () => {
    expect(reportPeriodSchema.safeParse({ from: "2020-01-01", to: "2026-01-01" }).success).toBe(false);
  });
  it("geçersiz tarih reddedilir", () => {
    expect(reportPeriodSchema.safeParse({ from: "2026-13-01" }).success).toBe(false);
  });
});

describe("burn rate & runway", () => {
  const flows = (pairs: [number, number][]) => pairs.map(([income, expense], i) => ({ month: `2026-0${i + 1}`, income, expense }));

  it("nakit yakan şirket: ortalama (gider − gelir) ve kalan ay", () => {
    const r = computeBurnRunway("300000", flows([[50000, 100000], [60000, 110000], [40000, 90000]]));
    expect(r.avgIncome).toBe("50000.00");
    expect(r.avgExpense).toBe("100000.00");
    expect(r.monthlyNetBurn).toBe("50000.00");
    expect(r.sustainable).toBe(false);
    expect(r.runwayMonths).toBe("6.0");
  });
  it("runway aşağı yuvarlanır (iyimser tahmin yapılmaz)", () => {
    const r = computeBurnRunway("100000", flows([[0, 30000], [0, 30000], [0, 30000]]));
    expect(r.runwayMonths).toBe("3.3");
  });
  it("kârlı şirket: sürdürülebilir, runway yok", () => {
    const r = computeBurnRunway("1000", flows([[100, 50], [100, 50], [100, 50]]));
    expect(r.sustainable).toBe(true);
    expect(r.runwayMonths).toBeNull();
    expect(r.monthlyNetBurn).toBe("-50.00");
  });
  it("tam başa baş (yakım = 0) sürdürülebilir sayılır", () => {
    expect(computeBurnRunway("0", flows([[10, 10]])).sustainable).toBe(true);
  });
  it("nakit ≤ 0 ve yakım varsa runway 0", () => {
    expect(computeBurnRunway("-500", flows([[0, 100]])).runwayMonths).toBe("0.0");
  });
  it("kuruş hassasiyeti: ortalama 2 haneye yuvarlanır", () => {
    const r = computeBurnRunway("1000", flows([[0, 0.01], [0, 0.01], [0, 0.02]]));
    expect(r.avgExpense).toBe("0.01");
  });
});

describe("KDV pozisyonu", () => {
  it("hesaplanan > indirilecek → ödenecek", () => {
    expect(computeVatPosition("1000", "400")).toEqual({ outputVat: "1000.00", inputVat: "400.00", kind: "ODENECEK", amount: "600.00" });
  });
  it("indirilecek > hesaplanan → devreden (pozitif tutar)", () => {
    expect(computeVatPosition("100", "350.5")).toMatchObject({ kind: "DEVREDEN", amount: "250.50" });
  });
  it("eşitlikte ödenecek 0", () => {
    expect(computeVatPosition("0", "0")).toMatchObject({ kind: "ODENECEK", amount: "0.00" });
  });
});

describe("toTry & formatVatRates", () => {
  it("kur çevirisi ROUND_HALF_UP", () => {
    expect(toTry("100.01", "42.125").toFixed(2)).toBe("4212.92"); // 4212.92125
    expect(toTry("0.01", "0.5").toFixed(2)).toBe("0.01"); // 0.005 → 0.01
  });
  it("oranlar tekil ve sıralı", () => {
    expect(formatVatRates([20, 10, 20, 0])).toBe("%0, %10, %20");
  });
});

// -----------------------------------------------------------------------------

const sale = (o: Partial<SalesRow>): SalesRow => ({
  id: "s", invoiceNumber: "FTR2026000000001", ettn: null, issueDate: "2026-11-01", type: "e-Fatura", contactName: "A", taxNumber: null,
  currency: "TRY", exchangeRate: "1", net: "0", vat: "0", tevkifat: "0", stopaj: "0", grandTotal: "0", payableTotal: "0", vatRates: "%20",
  netTry: "0", vatTry: "0", tevkifatTry: "0", stopajTry: "0", grandTotalTry: "0", vatLines: [], ...o,
});
const purchase = (o: Partial<PurchaseRow>): PurchaseRow => ({
  id: "p", kind: "GIDER", date: "2026-11-02", documentNumber: null, category: "Ofis", contactName: null, taxNumber: null, description: null,
  currency: "TRY", exchangeRate: "1", net: "0", vat: "0", stopaj: "0", total: "0", vatRates: "%20", isKkeg: false,
  netTry: "0", vatTry: "0", deductibleVatTry: "0", tevkifatTry: "0", stopajTry: "0", totalTry: "0", vatLines: [], ...o,
});

describe("summarizeReport (KDV & KKEG icmali)", () => {
  const sales = [
    sale({
      id: "s1", netTry: "2300.00", vatTry: "410.00", tevkifatTry: "324.00", grandTotalTry: "2710.00",
      vatLines: [
        { rate: 20, baseTry: "1800.00", vatTry: "360.00", tevkifatTry: "324.00" },
        { rate: 10, baseTry: "500.00", vatTry: "50.00", tevkifatTry: "0.00" },
      ],
    }),
    sale({ id: "s2", netTry: "10000.00", vatTry: "2000.00", stopajTry: "2000.00", grandTotalTry: "12000.00", vatLines: [{ rate: 20, baseTry: "10000.00", vatTry: "2000.00", tevkifatTry: "0.00" }] }),
  ];
  const purchases = [
    purchase({ id: "p1", kind: "ALIS_FATURASI", category: "Alış Faturası", netTry: "1000.00", vatTry: "200.00", deductibleVatTry: "200.00", tevkifatTry: "90.00", totalTry: "1200.00", vatLines: [{ rate: 20, baseTry: "1000.00", vatTry: "200.00", tevkifatTry: "90.00" }] }),
    purchase({ id: "p2", netTry: "500.00", vatTry: "100.00", deductibleVatTry: "100.00", stopajTry: "100.00", totalTry: "600.00", vatLines: [{ rate: 20, baseTry: "500.00", vatTry: "100.00", tevkifatTry: "0.00" }] }),
    purchase({ id: "p3", category: "Temsil & Ağırlama", isKkeg: true, netTry: "300.00", vatTry: "30.00", deductibleVatTry: "0.00", totalTry: "330.00", vatLines: [{ rate: 10, baseTry: "300.00", vatTry: "30.00", tevkifatTry: "0.00" }] }),
    purchase({ id: "p4", category: "Vergi Cezaları", isKkeg: true, netTry: "1000.00", totalTry: "1000.00", vatRates: "%0", vatLines: [{ rate: 0, baseTry: "1000.00", vatTry: "0.00", tevkifatTry: "0.00" }] }),
  ];
  const s = summarizeReport(sales, purchases);

  it("hesaplanan KDV oran bazında ve tevkifat sonrası satıcı payı", () => {
    expect(s.sales.byRate).toEqual([
      { rate: 20, baseTry: "11800.00", vatTry: "2360.00", tevkifatTry: "324.00" },
      { rate: 10, baseTry: "500.00", vatTry: "50.00", tevkifatTry: "0.00" },
    ]);
    expect(s.sales.outputVatTry).toBe("2410.00");
    expect(s.sales.tevkifatTry).toBe("324.00");
    expect(s.sales.sellerVatTry).toBe("2086.00");
    expect(s.sales.stopajTry).toBe("2000.00");
  });
  it("indirilecek KDV: alış + KKEG olmayan gider; KKEG KDV'si ayrı", () => {
    expect(s.purchases.inputVatInvoicesTry).toBe("200.00");
    expect(s.purchases.inputVatExpensesTry).toBe("100.00");
    expect(s.purchases.deductibleVatTry).toBe("300.00");
    expect(s.purchases.nonDeductibleVatTry).toBe("30.00");
    expect(s.purchases.byRate).toEqual([{ rate: 20, baseTry: "1500.00", deductibleVatTry: "300.00" }]);
    expect(s.purchases.tevkifatTry).toBe("90.00");
    expect(s.purchases.stopajTry).toBe("100.00");
  });
  it("KDV sonucu = satıcı payı − indirilecek", () => {
    expect(s.vat).toEqual({ outputVat: "2086.00", inputVat: "300.00", kind: "ODENECEK", amount: "1786.00" });
  });
  it("KKEG icmali kategori bazında, KDV dahil", () => {
    expect(s.kkeg.count).toBe(2);
    expect(s.kkeg.totalTry).toBe("1330.00");
    expect(s.kkeg.byCategory.map((c) => [c.category, c.totalTry])).toEqual([
      ["Temsil & Ağırlama", "330.00"],
      ["Vergi Cezaları", "1000.00"],
    ]);
  });
  it("boş dönem sıfır döner, devreden değil", () => {
    const e = summarizeReport([], []);
    expect(e.vat).toMatchObject({ kind: "ODENECEK", amount: "0.00" });
    expect(e.kkeg.byCategory).toEqual([]);
  });
});

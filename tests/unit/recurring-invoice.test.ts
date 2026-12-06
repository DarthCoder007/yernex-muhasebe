import { describe, expect, it } from "vitest";
import {
  addDays,
  advanceRunDate,
  dateWithAnchor,
  dueRuns,
  isIsoDate,
  periodLabel,
  purchaseInvoiceNumber,
  resumeRunDate,
} from "@/lib/recurring/schedule";
import { recurringInvoiceSchema } from "@/lib/validations/recurring-invoice";

describe("tarih ilerletme", () => {
  it("aylık: kesim günü korunur, kısa ayda ay sonuna kayar (31 Oca → 28 Şub → 31 Mar)", () => {
    expect(advanceRunDate("2027-01-31", "MONTHLY", 31)).toBe("2027-02-28");
    expect(advanceRunDate("2027-02-28", "MONTHLY", 31)).toBe("2027-03-31");
    expect(advanceRunDate("2028-01-30", "MONTHLY", 30)).toBe("2028-02-29"); // artık yıl
    expect(advanceRunDate("2026-12-15", "MONTHLY", 15)).toBe("2027-01-15"); // yıl geçişi
  });
  it("3 aylık ve yıllık; 29 Şubat artık olmayan yılda 28 Şubat, sonra tekrar 29", () => {
    expect(advanceRunDate("2026-11-30", "QUARTERLY", 30)).toBe("2027-02-28");
    expect(advanceRunDate("2027-02-28", "QUARTERLY", 30)).toBe("2027-05-30");
    expect(advanceRunDate("2028-02-29", "YEARLY", 29)).toBe("2029-02-28");
    expect(advanceRunDate("2031-02-28", "YEARLY", 29)).toBe("2032-02-29");
  });
  it("yardımcılar", () => {
    expect(dateWithAnchor(2026, 4, 31)).toBe("2026-04-30");
    expect(addDays("2026-12-25", 15)).toBe("2027-01-09");
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2028-02-29")).toBe(true);
  });
});

describe("günü gelen dönemler (idempotent plan)", () => {
  const t = { nextRunDate: "2026-09-10", frequency: "MONTHLY" as const, anchorDay: 10, endDate: null };
  it("kaçırılan dönemler sırayla; bugün dahil; sonraki tarih ileride", () => {
    expect(dueRuns(t, "2026-12-06")).toEqual({ runs: ["2026-09-10", "2026-10-10", "2026-11-10"], nextRunDate: "2026-12-10", finished: false });
    expect(dueRuns(t, "2026-09-10").runs).toEqual(["2026-09-10"]);
    expect(dueRuns(t, "2026-09-09").runs).toEqual([]);
  });
  it("aynı plan ikinci kez çalıştırılınca (nextRunDate ilerlemiş) yeni dönem üretmez", () => {
    const first = dueRuns(t, "2026-12-06");
    expect(dueRuns({ ...t, nextRunDate: first.nextRunDate }, "2026-12-06").runs).toEqual([]);
  });
  it("bitiş tarihi (dahil) geçilince tamamlanır; tek çalıştırmada en fazla N dönem", () => {
    expect(dueRuns({ ...t, endDate: "2026-10-10" }, "2026-12-06")).toEqual({ runs: ["2026-09-10", "2026-10-10"], nextRunDate: "2026-11-10", finished: true });
    expect(dueRuns({ ...t, nextRunDate: "2020-01-10" }, "2026-12-06", 12).runs).toHaveLength(12);
  });
  it("duraklatmadan dönüşte geçmiş dönemler atlanır", () => {
    expect(resumeRunDate("2026-06-10", "MONTHLY", 10, "2026-12-06")).toBe("2026-12-10");
    expect(resumeRunDate("2026-12-10", "MONTHLY", 10, "2026-12-06")).toBe("2026-12-10");
    expect(resumeRunDate("2026-12-06", "MONTHLY", 6, "2026-12-06")).toBe("2026-12-06");
  });
});

describe("etiketler ve belge numarası", () => {
  it("dönem etiketi", () => {
    expect(periodLabel("2026-12-10", "MONTHLY")).toBe("Aralık 2026");
    expect(periodLabel("2026-11-01", "QUARTERLY")).toBe("Kasım 2026 – Ocak 2027");
    expect(periodLabel("2026-01-01", "QUARTERLY")).toBe("Ocak 2026 – Mart 2026");
    expect(periodLabel("2026-03-01", "YEARLY")).toBe("2026");
  });
  it("alış faturası no: 16 karakter, deterministik (aynı dönem iki kez kesilemez)", () => {
    const n = purchaseInvoiceNumber("cmxabc123def456", "2026-12-10");
    expect(n).toBe("TK20261210DEF456");
    expect(n).toHaveLength(16);
  });
});

describe("şablon doğrulama", () => {
  const base = {
    name: "Aylık bakım",
    contactId: "c1",
    direction: "SALE",
    invoiceType: "E_ARSIV",
    frequency: "MONTHLY",
    startDate: "2026-12-10",
    items: [{ name: "Bakım hizmeti", quantity: "1", unitPrice: "5000", vatRate: "20" }],
  };
  it("SALE/PURCHASE takma adları; boş alanlar varsayılan", () => {
    const d = recurringInvoiceSchema.parse(base);
    expect(d).toMatchObject({ direction: "SATIS", currency: "TRY", endDate: null, dueDays: null, autoApprove: false });
    expect(recurringInvoiceSchema.parse({ ...base, direction: "PURCHASE", dueDays: "30", autoApprove: "true" })).toMatchObject({
      direction: "ALIS",
      dueDays: 30,
      autoApprove: true,
    });
  });
  it("hatalar alan yoluyla döner: bitiş < başlangıç, kalem fiyatı, KDV, alışta ihracat", () => {
    const r = recurringInvoiceSchema.safeParse({
      ...base,
      direction: "ALIS",
      invoiceType: "IHRACAT",
      endDate: "2026-12-01",
      items: [{ name: "", quantity: "0", unitPrice: "-1", vatRate: "18" }],
    });
    expect(r.success).toBe(false);
    const paths = r.error!.issues.map((i) => i.path.join("."));
    expect(paths).toEqual(expect.arrayContaining(["endDate", "invoiceType", "items.0.name", "items.0.quantity", "items.0.unitPrice", "items.0.vatRate"]));
    expect(recurringInvoiceSchema.safeParse({ ...base, items: [] }).success).toBe(false);
    expect(recurringInvoiceSchema.safeParse({ ...base, frequency: "WEEKLY" }).success).toBe(false);
  });
});

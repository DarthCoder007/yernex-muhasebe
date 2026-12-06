import { describe, expect, it } from "vitest";
import { countsForProfit, expenseNetTry, invoiceNetTry, projectFigures } from "@/lib/projects/profitability";
import { projectSchema } from "@/lib/validations/project";
import { expenseSchema } from "@/lib/validations/expense";

const sale = (over = {}) => ({ direction: "SATIS" as const, status: "ONAYLANDI", type: "E_ARSIV", subtotal: "10000", discountTotal: "0", exchangeRate: "1", ...over });
const purchase = (over = {}) => ({ ...sale(), direction: "ALIS" as const, subtotal: "3000", ...over });
const expense = (over = {}) => ({ status: "ODENDI", netAmount: "1000", exchangeRate: "1", ...over });

describe("proje net kârı ve kâr marjı", () => {
  it("gelir = satış matrahı (KDV hariç, iskonto düşülmüş); maliyet = alış matrahı + gider neti", () => {
    const f = projectFigures({
      invoices: [sale({ subtotal: "12000", discountTotal: "2000" }), sale({ subtotal: "5000" }), purchase()],
      expenses: [expense(), expense({ netAmount: "500" })],
    });
    expect(f).toMatchObject({
      revenueTry: "15000.00",
      invoiceCostTry: "3000.00",
      expenseCostTry: "1500.00",
      costTry: "4500.00",
      profitTry: "10500.00",
      marginPct: 70,
      budgetTry: null,
      budgetUsedPct: null,
      overBudget: false,
    });
  });

  it("dövizli belgeler kendi kuruyla TL'ye çevrilir (yuvarlama 2 hane)", () => {
    expect(invoiceNetTry(sale({ subtotal: "1000", discountTotal: "100", exchangeRate: "34.123456" })).toFixed(2)).toBe("30711.11");
    expect(expenseNetTry({ netAmount: "99.99", exchangeRate: "36.5" }).toFixed(2)).toBe("3649.64");
  });

  it("taslak, iptal ve proforma faturalar ile iptal giderler sayılmaz; taslaklar bildirilir", () => {
    expect(countsForProfit({ status: "TASLAK", type: "E_ARSIV" })).toBe(false);
    expect(countsForProfit({ status: "ODENDI", type: "PROFORMA" })).toBe(false);
    expect(countsForProfit({ status: "KISMI_ODENDI", type: "E_FATURA" })).toBe(true);
    const f = projectFigures({
      invoices: [sale({ status: "TASLAK" }), sale({ status: "IPTAL" }), sale({ type: "PROFORMA" }), sale({ subtotal: "2000" })],
      expenses: [expense({ status: "IPTAL" }), expense({ status: "ODENMEDI", netAmount: "800" })],
    });
    expect([f.revenueTry, f.costTry, f.profitTry, f.draftInvoiceCount]).toEqual(["2000.00", "800.00", "1200.00", 1]);
    expect(f.marginPct).toBe(60);
  });

  it("zarar: negatif kâr ve negatif marj; gelir yoksa marj null", () => {
    const loss = projectFigures({ invoices: [sale({ subtotal: "1000" }), purchase({ subtotal: "1500" })], expenses: [] });
    expect(loss.profitTry).toBe("-500.00");
    expect(loss.marginPct).toBe(-50);
    expect(projectFigures({ invoices: [], expenses: [expense()] }).marginPct).toBeNull();
  });

  it("bütçe gerçekleşme oranı ve aşım", () => {
    const f = projectFigures({ invoices: [purchase({ subtotal: "9000" })], expenses: [expense({ netAmount: "2000" })], budgetTry: "10000" });
    expect([f.budgetUsedPct, f.overBudget, f.budgetTry]).toEqual([110, true, "10000.00"]);
    expect(projectFigures({ invoices: [], expenses: [expense({ netAmount: "2500" })], budgetTry: "10000" })).toMatchObject({ budgetUsedPct: 25, overBudget: false });
    expect(projectFigures({ invoices: [], expenses: [], budgetTry: "0" }).budgetUsedPct).toBeNull();
  });
});

describe("proje doğrulama ve opsiyonel bağlantı", () => {
  it("varsayılanlar, bütçe biçimi, tarih sırası", () => {
    expect(projectSchema.parse({ name: "Acme entegrasyonu" })).toMatchObject({ status: "PLANNING", currency: "TRY", budgetAmount: null, contactId: null });
    expect(projectSchema.parse({ name: "X proje", budgetAmount: "125.000,50" }).budgetAmount).toBe("125000.50");
    expect(projectSchema.safeParse({ name: "X proje", startDate: "2026-12-10", dueDate: "2026-12-01" }).error!.issues[0].path).toEqual(["dueDate"]);
    expect(projectSchema.safeParse({ name: "X proje", status: "DONE" }).success).toBe(false);
  });
  it("giderde proje boş bırakılabilir (mevcut kayıtlar ve formlar bozulmaz)", () => {
    const base = { categoryId: "k1", netAmount: "100", vatRate: "20" };
    expect(expenseSchema.parse(base).projectId).toBeNull();
    expect(expenseSchema.parse({ ...base, projectId: "" }).projectId).toBeNull();
    expect(expenseSchema.parse({ ...base, projectId: "p1" }).projectId).toBe("p1");
  });
});

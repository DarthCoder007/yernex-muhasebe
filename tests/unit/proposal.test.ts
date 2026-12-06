import { describe, expect, it } from "vitest";
import {
  conversionError,
  effectiveProposalStatus,
  formatProposalNo,
  nextProposalNo,
  proposalFunnel,
  transitionError,
} from "@/lib/proposals/rules";
import { proposalSchema, proposalStatusSchema } from "@/lib/validations/proposal";
import { invoiceSchema } from "@/lib/validations/invoice";
import { calculateInvoice } from "@/services/tax-engine";

const today = "2026-12-06";

describe("teklif durumu", () => {
  it("açık teklif geçerlilik tarihi geçince EXPIRED; bitiş günü dahil geçerli; karar verilmiş teklif etkilenmez", () => {
    expect(effectiveProposalStatus("SENT", "2026-12-05", today)).toBe("EXPIRED");
    expect(effectiveProposalStatus("DRAFT", "2026-12-05", today)).toBe("EXPIRED");
    expect(effectiveProposalStatus("SENT", "2026-12-06", today)).toBe("SENT");
    expect(effectiveProposalStatus("ACCEPTED", "2026-01-01", today)).toBe("ACCEPTED");
    expect(effectiveProposalStatus("REJECTED", "2026-01-01", today)).toBe("REJECTED");
  });

  it("izinli geçişler; süresi dolmuş teklif kabul edilemez; dönüştürülmüş teklif kilitli", () => {
    expect(transitionError("DRAFT", "SENT", false)).toBeNull();
    expect(transitionError("SENT", "ACCEPTED", false)).toBeNull();
    expect(transitionError("ACCEPTED", "REJECTED", false)).toBeNull();
    expect(transitionError("REJECTED", "SENT", false)).toBeNull();
    expect(transitionError("EXPIRED", "ACCEPTED", false)).toMatch(/süresi dolmuş/);
    expect(transitionError("SENT", "SENT", false)).toMatch(/zaten/);
    expect(transitionError("REJECTED", "ACCEPTED", false)).toMatch(/yapılamaz/);
    expect(transitionError("ACCEPTED", "REJECTED", true)).toMatch(/dönüştürülmüş/);
  });

  it("faturaya dönüşüm yalnızca kabul edilmiş ve henüz dönüştürülmemiş teklifte", () => {
    expect(conversionError({ status: "ACCEPTED", converted: false })).toBeNull();
    expect(conversionError({ status: "ACCEPTED", converted: true })).toMatch(/zaten/);
    expect(conversionError({ status: "SENT", converted: false })).toMatch(/kabul edilen/);
    expect(conversionError({ status: "EXPIRED", converted: false })).toMatch(/kabul edilen/);
  });
});

describe("teklif numarası", () => {
  it("şirket + yıl bazında sıralı, 4 hane; başka yılların numaraları sayılmaz", () => {
    expect(formatProposalNo(2026, 7)).toBe("TKL-2026-0007");
    expect(nextProposalNo("2026", [])).toBe("TKL-2026-0001");
    expect(nextProposalNo("2026", ["TKL-2026-0001", "TKL-2026-0012", "TKL-2025-0099", "bozuk", null])).toBe("TKL-2026-0013");
    expect(nextProposalNo(2027, ["TKL-2026-0012"])).toBe("TKL-2027-0001");
  });
});

describe("satış hunisi", () => {
  it("açık tutar (yalnız taslak + gönderilmiş, süresi dolmamış) ve kazanma oranı", () => {
    const f = proposalFunnel(
      [
        { status: "DRAFT", validUntil: "2026-12-31", grandTotalTry: "1000", converted: false },
        { status: "SENT", validUntil: "2026-12-10", grandTotalTry: "2500.50", converted: false },
        { status: "SENT", validUntil: "2026-11-30", grandTotalTry: "9999", converted: false }, // süresi doldu
        { status: "ACCEPTED", validUntil: "2026-11-01", grandTotalTry: "4000", converted: true },
        { status: "ACCEPTED", validUntil: "2026-12-20", grandTotalTry: "6000", converted: false },
        { status: "REJECTED", validUntil: "2026-12-20", grandTotalTry: "3000", converted: false },
      ],
      today,
    );
    expect(f).toMatchObject({
      total: 6,
      openCount: 2,
      openTotalTry: "3500.50",
      acceptedCount: 2,
      acceptedTotalTry: "10000.00",
      rejectedCount: 1,
      expiredCount: 1,
      convertedCount: 1,
      winRate: 50, // 2 / (2 + 1 + 1)
    });
  });
  it("karar verilmiş teklif yoksa kazanma oranı null; oran 1 ondalık", () => {
    expect(proposalFunnel([{ status: "SENT", validUntil: "2027-01-01", grandTotalTry: "1", converted: false }], today).winRate).toBeNull();
    const rows = (["ACCEPTED", "REJECTED", "REJECTED"] as const).map((status) => ({ status, validUntil: "2027-01-01", grandTotalTry: "1", converted: false }));
    expect(proposalFunnel(rows, today).winRate).toBe(33.3);
  });
});

describe("teklif doğrulama ve faturaya kayıpsız dönüşüm", () => {
  const base = {
    contactId: "c1",
    title: "Web sitesi yenileme",
    issueDate: "2026-12-06",
    items: [
      { name: "Tasarım", quantity: "1", unitPrice: "10.000,00", vatRate: "20", discountRate: "10" },
      { name: "Barındırma", quantity: "12", unitPrice: "250", vatRate: "20" },
    ],
  };
  it("geçerlilik verilmezse 30 gün; TRY kur 1; dövizde kur zorunlu", () => {
    const d = proposalSchema.parse(base);
    expect(d).toMatchObject({ validUntil: "2027-01-05", currency: "TRY", exchangeRate: "1", projectId: null });
    const r = proposalSchema.safeParse({ ...base, currency: "USD" });
    expect(r.success).toBe(false);
    expect(r.error!.issues.map((i) => i.path.join("."))).toContain("exchangeRate");
    expect(proposalSchema.safeParse({ ...base, validUntil: "2026-12-01" }).error!.issues[0].path).toEqual(["validUntil"]);
    expect(proposalSchema.safeParse({ ...base, items: [] }).success).toBe(false);
  });
  it("teklif kalemleri fatura şemasından aynen geçer; toplamlar aynı motorla hesaplanır", () => {
    const d = proposalSchema.parse(base);
    const totals = calculateInvoice({ lines: d.items, stopajRate: "0" });
    expect(totals.netSubtotal.toFixed(2)).toBe("12000.00"); // 9000 + 3000
    expect(totals.vatTotal.toFixed(2)).toBe("2400.00");
    expect(totals.grandTotal.toFixed(2)).toBe("14400.00");
    // Dönüşümde kullanılan girdi (saklanan değerler) satış faturası şemasından geçer
    const inv = invoiceSchema.parse({
      direction: "SATIS",
      type: "E_ARSIV",
      contactId: d.contactId,
      issueDate: today,
      projectId: "p1",
      items: d.items.map((l) => ({ ...l, vatRate: l.vatRate })),
    });
    expect(calculateInvoice({ lines: inv.items, stopajRate: inv.stopajRate }).grandTotal.toFixed(2)).toBe("14400.00");
    expect(inv.projectId).toBe("p1");
  });
  it("durum güncelleme yalnız SENT / ACCEPTED / REJECTED", () => {
    expect(proposalStatusSchema.safeParse({ status: "ACCEPTED" }).success).toBe(true);
    expect(proposalStatusSchema.safeParse({ status: "DRAFT" }).success).toBe(false);
    expect(proposalStatusSchema.safeParse({ status: "EXPIRED" }).success).toBe(false);
  });
});

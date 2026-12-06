import { describe, expect, it, vi } from "vitest";

// YERNEX AI bağlamı: servisler taklit edilir (DB'ye bağlanmaz). V3 satırları: açık teklifler + süresi dolacak evraklar.
vi.mock("@/lib/prisma", () => ({ prisma: { $queryRaw: vi.fn().mockResolvedValue([]) } }));
vi.mock("@/services/company.service", () => ({ getCompanyProfile: vi.fn().mockResolvedValue({ type: "LIMITED" }) }));
vi.mock("@/services/report.service", () => ({
  getDashboard: vi.fn().mockResolvedValue({
    cash: { netCashTry: "100000.00" },
    burn: { sustainable: true },
    vat: { month: "2026-12", kind: "ODENECEK", amount: "5000.00" },
  }),
  getKkegSummary: vi.fn().mockResolvedValue({ totalTry: "0.00", count: 0 }),
}));
vi.mock("@/services/tax-calendar.service", () => ({ getTaxCalendar: vi.fn().mockResolvedValue({ items: [] }) }));
vi.mock("@/services/proposal.service", () => ({
  summarizeProposalsForAi: vi.fn().mockResolvedValue({ openCount: 3, openTotalTry: "45000.00", winRate: 62.5 }),
}));
vi.mock("@/services/document.service", () => ({
  getExpiringDocuments: vi.fn().mockResolvedValue([
    { id: "d1", title: "Ofis kira kontratı", category: "KIRA_KONTRATI", expiryDate: "2026-12-16", daysLeft: 10, contactName: "Mülk A.Ş." },
    { id: "d2", title: "İmza sirküleri", category: "IMZA_SIRKULERI", expiryDate: "2026-12-01", daysLeft: -5, contactName: null },
  ]),
}));

vi.mock("@/services/team.service", () => ({
  getTeamCost: vi.fn().mockResolvedValue({ monthlyTeamCost: "122500.00", activeCount: 2, avgCost: "61250.00" }),
}));

const { buildAiCompanyContext } = await import("@/services/ai-context.service");

describe("YERNEX AI bağlamı (V3)", () => {
  it("açık teklif tutarı/kazanma oranı ve 30 gün içinde dolacak evraklar sistem bağlamına eklenir", async () => {
    const text = await buildAiCompanyContext({ userId: "u", companyId: "c" });
    expect(text).toMatch(/Teklifler \(CRM\): 3 açık teklif ₺45\.000,00; kazanma oranı %62,5/);
    expect(text).toContain("Ofis kira kontratı (Kira kontratı, Mülk A.Ş.) bitiş 2026-12-16 — 10 gün kaldı");
    expect(text).toContain("İmza sirküleri (İmza sirküleri) bitiş 2026-12-01 — 5 gün önce doldu");
    expect(text).toMatch(/Ekip: 2 aktif personel, aylık tahmini işveren maliyeti ₺122\.500,00/);
  });
});

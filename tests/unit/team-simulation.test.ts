import { describe, expect, it } from "vitest";
import {
  businessDaysBetween,
  employerCost,
  estimateNetSalary,
  isOnLeave,
  isPayrollPeriod,
  leaveBalanceError,
  payrollTotal,
} from "@/lib/team/payroll";
import { DEFAULT_PARAMS, simulate, type SimulationBaseline } from "@/lib/simulation/whatif";
import { goalProgress, periodRange } from "@/lib/goals/progress";
import { employeeSchema, payrollPeriodSchema } from "@/lib/validations/team";
import { goalSchema } from "@/lib/validations/goal";
import { projectLinkSchema } from "@/lib/validations/project";

describe("bordro maliyeti", () => {
  it("asgari ücrette net = brüt − %15 SGK/işsizlik; GV ve damga istisna", () => {
    const r = estimateNetSalary("33030");
    expect(r.sgkEmployee).toBe("4624.20");
    expect(r.unemploymentEmployee).toBe("330.30");
    expect(r.incomeTax).toBe("0.00");
    expect(r.stampDuty).toBe("0.00");
    expect(r.net).toBe("28075.50");
  });

  it("asgari ücret üstünde gelir vergisi ve damga vergisi kesilir, net brütten küçüktür", () => {
    const r = estimateNetSalary("60000");
    expect(Number(r.incomeTax)).toBeGreaterThan(0);
    expect(r.stampDuty).toBe("204.70"); // (60000 − 33030) × %0,759
    expect(Number(r.net)).toBeLessThan(60000 * 0.85);
    expect(Number(r.net)).toBeGreaterThan(40000);
  });

  it("işveren maliyeti: standart ×1,225, teşvikli ×1,175, serbest çalışanda brüt", () => {
    expect(employerCost("50000")).toBe("61250.00");
    expect(employerCost("50000", "FULL_TIME", "INCENTIVE")).toBe("58750.00");
    expect(employerCost("50000", "CONTRACTOR")).toBe("50000.00");
    expect(estimateNetSalary("50000", "CONTRACTOR").net).toBe("50000.00");
  });

  it("bordro gideri yalnızca aktif personelin işveren maliyetini toplar", () => {
    expect(payrollTotal([
      { employerCost: "61250.00", isActive: true },
      { employerCost: "40461.75", isActive: true },
      { employerCost: "99999.00", isActive: false },
    ])).toBe("101711.75");
  });

  it("mükerrer bordro anahtarı: dönem YYYY-AA olmalı", () => {
    expect(isPayrollPeriod("2026-12")).toBe(true);
    expect(isPayrollPeriod("2026-13")).toBe(false);
    expect(payrollPeriodSchema.safeParse({ period: "2026-1" }).success).toBe(false);
    expect(payrollPeriodSchema.parse({}).period).toBeUndefined();
  });

  it("personel şeması: TCKN 11 hane, çıkış tarihi girişten önce olamaz", () => {
    const base = { fullName: "Ayşe Test", grossSalary: "45.000,00", startDate: "2026-01-05" };
    const ok = employeeSchema.parse(base);
    expect(ok.grossSalary).toBe("45000.00");
    expect(ok.netSalary).toBeNull();
    expect(ok.annualLeaveDays).toBe(14);
    expect(employeeSchema.safeParse({ ...base, tckn: "123" }).success).toBe(false);
    expect(employeeSchema.safeParse({ ...base, endDate: "2025-12-31" }).success).toBe(false);
  });
});

describe("izin günleri", () => {
  it("iş günü sayımı hafta sonlarını atlar", () => {
    expect(businessDaysBetween("2026-12-07", "2026-12-11")).toBe(5); // Pzt–Cum
    expect(businessDaysBetween("2026-12-05", "2026-12-06")).toBe(0); // Cmt–Paz
    expect(businessDaysBetween("2026-12-04", "2026-12-08")).toBe(3);
    expect(businessDaysBetween("2026-12-10", "2026-12-01")).toBe(0);
  });
  it("yıllık izin bakiyesi kontrolü ve bugün izinde mi", () => {
    const e = { annualLeaveDays: 14, usedLeaveDays: 12 };
    expect(leaveBalanceError(e, "ANNUAL", 3)).toMatch(/kalan 2 gün/);
    expect(leaveBalanceError(e, "ANNUAL", 2)).toBeNull();
    expect(leaveBalanceError(e, "SICK", 10)).toBeNull();
    const leaves = [{ status: "APPROVED" as const, startDate: "2026-12-01", endDate: "2026-12-10" }];
    expect(isOnLeave(leaves, "2026-12-06")).toBe(true);
    expect(isOnLeave([{ ...leaves[0], status: "PENDING" as const }], "2026-12-06")).toBe(false);
  });
});

const baseline: SimulationBaseline = {
  netCash: 600_000,
  avgMonthlyRevenue: 200_000,
  avgMonthlyExpense: 150_000,
  monthlyTeamCost: 100_000,
  activeEmployees: 2,
  avgEmployeeCost: 50_000,
  fxRevenueShare: 0.5,
  fxExpenseShare: 0.2,
  months: ["2026-09", "2026-10", "2026-11"],
  asOf: "2026-12-06",
};

describe("What-If nakit ömrü simülasyonu", () => {
  it("taban senaryo: yakım = gider + ekip − gelir, runway = nakit / yakım", () => {
    const r = simulate(baseline, DEFAULT_PARAMS);
    expect(r.monthlyExpense).toBe(250_000);
    expect(r.monthlyNetBurn).toBe(50_000);
    expect(r.runwayMonths).toBe(12);
    expect(r.sustainable).toBe(false);
    expect(r.cashOutDate! > "2027-11-01" && r.cashOutDate! < "2027-12-31").toBe(true);
    expect(r.projection).toHaveLength(12);
    expect(r.projection[11]).toEqual({ month: "2027-12", cash: 0 });
  });

  it("2 yeni işe alım + tek seferlik yatırım runway'i kısaltır", () => {
    const r = simulate(baseline, { newHires: 2, oneTimeSpend: 100_000 });
    expect(r.monthlyTeamCost).toBe(200_000);
    expect(r.monthlyNetBurn).toBe(150_000);
    expect(r.startingCash).toBe(500_000);
    expect(r.runwayMonths).toBe(3.3);
  });

  it("gelir artışı ve kur artışı (döviz geliri ağırlıklı) şirketi sürdürülebilir yapar", () => {
    const r = simulate(baseline, { revenueChangePct: 20, fxChangePct: 20 });
    // gelir 200k × 1,2 × (1 + 0,5×0,2) = 264k; gider 150k × (1 + 0,2×0,2) + 100k = 256k
    expect(r.monthlyRevenue).toBe(264_000);
    expect(r.monthlyExpense).toBe(256_000);
    expect(r.sustainable).toBe(true);
    expect(r.runwayMonths).toBeNull();
    expect(r.cashOutDate).toBeNull();
  });

  it("kaydırıcı sınırları uygulanır; nakit ≤ 0 ise runway 0", () => {
    const r = simulate(baseline, { revenueChangePct: -90, fxChangePct: 500, oneTimeSpend: 700_000 });
    expect(r.monthlyRevenue).toBe(200_000 * 0.5 * 1.25);
    expect(r.runwayMonths).toBe(0);
    expect(r.cashOutDate).toBe("2026-12-06");
  });
});

describe("hedef ilerlemesi", () => {
  it("dönem etiketleri", () => {
    expect(periodRange("2026 Q4")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(periodRange("Q1 2027")).toEqual({ from: "2027-01-01", to: "2027-03-31" });
    expect(periodRange("2026 H1")).toEqual({ from: "2026-01-01", to: "2026-06-30" });
    expect(periodRange("2026-02")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(periodRange("2026")).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(periodRange("gelecek yıl")).toBeNull();
  });
  it("ilerleme % ve durum, dönemin geçen kısmına göre", () => {
    const q4 = periodRange("2026 Q4");
    expect(goalProgress("REVENUE", 800_000, 1_000_000, q4, "2026-12-06")).toEqual({ pct: 80, state: "ON_TRACK" });
    expect(goalProgress("REVENUE", 300_000, 1_000_000, q4, "2026-12-06").state).toBe("BEHIND");
    expect(goalProgress("REVENUE", 1_200_000, 1_000_000, q4, "2026-12-06")).toEqual({ pct: 120, state: "ACHIEVED" });
    expect(goalProgress("NET_PROFIT", -5000, 100_000, q4, "2026-12-06").pct).toBe(0);
    expect(goalProgress("RUNWAY_MONTHS", null, 12, null, "2026-12-06").state).toBe("ACHIEVED");
    expect(goalProgress("NEW_CUSTOMERS", 2, 10, periodRange("2027 Q1"), "2026-12-06").state).toBe("NOT_STARTED");
    expect(goalProgress("NEW_CUSTOMERS", 2, 10, periodRange("2026 Q3"), "2026-12-06").state).toBe("MISSED");
  });
  it("hedef şeması dönem etiketini doğrular", () => {
    expect(goalSchema.safeParse({ title: "Q4 ciro", metricType: "REVENUE", targetValue: "1.500.000", periodLabel: "2026 Q4" }).data?.targetValue).toBe(1_500_000);
    expect(goalSchema.safeParse({ title: "Q4 ciro", metricType: "REVENUE", targetValue: 10, periodLabel: "yakında" }).success).toBe(false);
  });
});

describe("geçmiş kaydı projeye bağlama", () => {
  it("projectId boş → null (bağlantı kaldırılır), id korunur", () => {
    expect(projectLinkSchema.parse({ projectId: "" }).projectId).toBeNull();
    expect(projectLinkSchema.parse({}).projectId).toBeNull();
    expect(projectLinkSchema.parse({ projectId: "cmabc" }).projectId).toBe("cmabc");
    expect(projectLinkSchema.safeParse({ projectId: 42 }).success).toBe(false);
  });
});

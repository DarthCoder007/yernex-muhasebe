import { describe, expect, it } from "vitest";
import {
  assessRisk,
  expenseSpike,
  levelForScore,
  monthlyPeriod,
  overdueRatio,
  periodTitle,
  scoreCash,
  scoreCollection,
  scoreExpense,
  scoreTax,
  taxPressureRatio,
  weeklyPeriod,
  type RiskInputs,
} from "@/lib/risk/risk-engine";
import { formatMoney } from "@/lib/money";

const healthy: RiskInputs = {
  netCashTry: "500000.00",
  sustainable: true,
  runwayMonths: null,
  monthlyNetBurnTry: "-20000.00",
  avgExpenseTry: "80000.00",
  openReceivablesTry: "100000.00",
  overdueReceivablesTry: "0.00",
  overdueReceivablesCount: 0,
  upcomingTaxTry: "10000.00",
  upcomingTaxCount: 1,
  overdueTaxCount: 0,
  taxHorizonDays: 15,
  kkegTry: "1000.00",
  totalExpenseYtdTry: "900000.00",
  kkegTaxRate: 0.25,
  recentExpenseTry: "80000.00",
  baselineExpenseTry: "80000.00",
  recentWindowLabel: "Kasım 2026 ayında",
};

/** Runway 2 ay, gecikme %40, vergi/nakit %60, KKEG %15, gider +%50. */
const distressed: RiskInputs = {
  ...healthy,
  netCashTry: "100000.00",
  sustainable: false,
  runwayMonths: "2.0",
  monthlyNetBurnTry: "50000.00",
  avgExpenseTry: "150000.00",
  openReceivablesTry: "200000.00",
  overdueReceivablesTry: "80000.00",
  overdueReceivablesCount: 3,
  upcomingTaxTry: "60000.00",
  upcomingTaxCount: 2,
  kkegTry: "150000.00",
  totalExpenseYtdTry: "1000000.00",
  recentExpenseTry: "150000.00",
  baselineExpenseTry: "100000.00",
};

describe("risk seviyesi eşikleri", () => {
  it("0–24 LOW · 25–49 MEDIUM · 50–74 HIGH · 75+ CRITICAL", () => {
    expect([0, 24, 25, 49, 50, 74, 75, 100].map(levelForScore)).toEqual(["LOW", "LOW", "MEDIUM", "MEDIUM", "HIGH", "HIGH", "CRITICAL", "CRITICAL"]);
  });
});

describe("nakit ömrü (runway) riski", () => {
  const cash = (runwayMonths: string | null, sustainable = false, netCashTry = "100000") => scoreCash({ runwayMonths, sustainable, netCashTry });
  it("sürdürülebilir şirket 0; eksi net nakitte 60", () => {
    expect(cash(null, true)).toBe(0);
    expect(cash(null, true, "-5000")).toBe(60);
  });
  it("runway < 1 ay 100, < 3 ay 80 (yüksek risk), < 6 ay 45, < 12 ay 20, sonrası 5", () => {
    expect(cash("0.0")).toBe(100);
    expect(cash("0.9")).toBe(100);
    expect(cash("1.0")).toBe(80);
    expect(cash("2.9")).toBe(80);
    expect(cash("3.0")).toBe(45);
    expect(cash("6.0")).toBe(20);
    expect(cash("12.0")).toBe(5);
  });
});

describe("tahsilat gecikme riski", () => {
  const col = (open: string, overdue: string) => scoreCollection({ openReceivablesTry: open, overdueReceivablesTry: overdue });
  it("açık alacak yoksa 0 ve oran 0", () => {
    expect(col("0", "0")).toBe(0);
    expect(overdueRatio({ openReceivablesTry: "0", overdueReceivablesTry: "500" }).toNumber()).toBe(0);
  });
  it("%25 eşiğinin üstü uyarı (70), %50 üstü 100", () => {
    expect(col("100000", "25000")).toBe(35); // tam %25 → eşik aşılmadı
    expect(col("100000", "25001")).toBe(70);
    expect(col("100000", "50001")).toBe(100);
    expect(col("100000", "5000")).toBe(15);
  });
});

describe("vergi & yükümlülük baskısı", () => {
  const tax = (upcoming: string, cash: string, overdueTaxCount = 0) => scoreTax({ upcomingTaxTry: upcoming, netCashTry: cash, overdueTaxCount });
  it("ödeme yoksa 0; nakit ≤ 0 iken ödeme varsa 100 (oran null)", () => {
    expect(tax("0", "1000")).toBe(0);
    expect(taxPressureRatio({ upcomingTaxTry: "100", netCashTry: "0" })).toBeNull();
    expect(tax("100", "0")).toBe(100);
  });
  it("vergi / net nakit oranına göre kademeli", () => {
    expect(tax("1100", "1000")).toBe(100);
    expect(tax("600", "1000")).toBe(70);
    expect(tax("300", "1000")).toBe(40);
    expect(tax("150", "1000")).toBe(20);
    expect(tax("50", "1000")).toBe(5);
  });
  it("son günü geçmiş ödenmemiş kalem varsa en az 60", () => {
    expect(tax("0", "1000", 1)).toBe(60);
    expect(tax("1100", "1000", 2)).toBe(100);
  });
});

describe("KKEG & gider sapması", () => {
  const base = { kkegTry: "0", totalExpenseYtdTry: "100000", recentExpenseTry: "10000", baselineExpenseTry: "10000" };
  it("KKEG oranı kademeleri (%5 · %10 · %20)", () => {
    expect(scoreExpense({ ...base, kkegTry: "6000" })).toBe(20);
    expect(scoreExpense({ ...base, kkegTry: "11000" })).toBe(40);
    expect(scoreExpense({ ...base, kkegTry: "21000" })).toBe(70);
  });
  it("ani gider artışı (%25 üstü 40, %50 üstü 70); önceki dönem yoksa sapma hesaplanmaz", () => {
    expect(scoreExpense({ ...base, recentExpenseTry: "13000" })).toBe(40);
    expect(scoreExpense({ ...base, recentExpenseTry: "15001" })).toBe(70);
    expect(expenseSpike({ recentExpenseTry: "5000", baselineExpenseTry: "0" })).toBeNull();
    expect(scoreExpense({ ...base, baselineExpenseTry: "0", recentExpenseTry: "99999" })).toBe(0);
  });
  it("iki ölçütün büyüğü alınır", () => {
    expect(scoreExpense({ ...base, kkegTry: "21000", recentExpenseTry: "13000" })).toBe(70);
  });
});

describe("assessRisk — genel skor ve tavsiye reçetesi", () => {
  it("sağlıklı şirket: düşük risk, bulgu yok, tek genel tavsiye", () => {
    const r = assessRisk(healthy);
    expect(r.score).toBe(1); // yalnızca vergi bileşeni 5 × %20
    expect(r.level).toBe("LOW");
    expect(r.findings).toEqual([]);
    expect(r.recommendations).toHaveLength(1);
    expect(r.recommendations[0]).toMatchObject({ key: "GENERAL", priority: 1, severity: "info" });
    expect(r.components.map((c) => c.key)).toEqual(["CASH", "COLLECTION", "TAX", "EXPENSE"]);
  });

  it("sıkıntılı şirket: ağırlıklı skor 68 → HIGH; bileşen puanları kurallara uygun", () => {
    const r = assessRisk(distressed);
    const s = Object.fromEntries(r.components.map((c) => [c.key, c.score]));
    expect(s).toEqual({ CASH: 80, COLLECTION: 70, TAX: 70, EXPENSE: 40 });
    expect(r.score).toBe(68); // 80×.35 + 70×.25 + 70×.2 + 40×.2 = 67,5
    expect(r.level).toBe("HIGH");
  });

  it("tavsiyeler önceliklendirilir: acil → önemli → bilgi; aynı seviyede puanı yüksek olan önce", () => {
    const r = assessRisk(distressed);
    expect(r.recommendations.map((x) => [x.priority, x.key, x.severity])).toEqual([
      [1, "CASH", "critical"],
      [2, "COLLECTION", "warning"],
      [3, "TAX", "warning"],
      [4, "EXPENSE", "info"],
      [5, "EXPENSE", "info"],
    ]);
  });

  it("tavsiyeler rakamlara dayanır (ek nakit, yakım azaltımı, tahsilat hedefi, runway kazancı)", () => {
    const r = assessRisk(distressed);
    const byKey = (k: string) => r.recommendations.filter((x) => x.key === k).map((x) => x.detail).join(" ");
    // Runway 6 ay: 6 × 50.000 − 100.000 = 200.000 ek nakit; yakım 50.000 → 16.666,67 (−33.333,33 ≈ giderin %22'si)
    expect(byKey("CASH")).toContain(formatMoney("200000"));
    expect(byKey("CASH")).toContain(formatMoney("33333.33"));
    expect(byKey("CASH")).toContain("%22");
    // Oranı %25'e indirmek için 80.000 − 200.000 × %25 = 30.000 tahsilat; tamamı runway'i 1,6 ay uzatır
    expect(byKey("COLLECTION")).toContain(formatMoney("30000"));
    expect(byKey("COLLECTION")).toContain("1,6 ay");
    // Nakit yeterli → vergi karşılığı bloke önerisi
    expect(byKey("TAX")).toContain(formatMoney("60000"));
    // KKEG 150.000 × %25 = 37.500 ek vergi
    expect(byKey("EXPENSE")).toContain(formatMoney("37500"));
    expect(r.findings.find((f) => f.key === "COLLECTION")?.title).toContain("%40");
    expect(r.findings.find((f) => f.key === "CASH")?.title).toContain("3 ayın altında");
  });

  it("tek bir bileşen ≥ 90 ise seviye en az HIGH olur", () => {
    const r = assessRisk({ ...healthy, sustainable: false, runwayMonths: "0.5", monthlyNetBurnTry: "40000", upcomingTaxTry: "0" });
    expect(r.score).toBe(35);
    expect(levelForScore(r.score)).toBe("MEDIUM");
    expect(r.level).toBe("HIGH");
  });

  it("tutarsız ama gecikmiş vergi kalemi: ₺0 karşılık önerilmez, kontrol önerisi verilir", () => {
    const r = assessRisk({ ...healthy, upcomingTaxTry: "0.00", upcomingTaxCount: 0, overdueTaxCount: 3 });
    const tax = r.recommendations.filter((x) => x.key === "TAX");
    expect(tax).toHaveLength(1);
    expect(tax[0].title).toBe("Gecikmiş vergi kalemlerini kontrol edin");
    expect(tax[0].detail).not.toContain(formatMoney("0"));
    expect(r.findings.find((f) => f.key === "TAX")?.title).toContain("3 vergi kalemi");
  });

  it("her şey kötüyse CRITICAL", () => {
    const r = assessRisk({
      ...distressed,
      netCashTry: "0.00",
      runwayMonths: "0.0",
      overdueReceivablesTry: "150000.00",
      kkegTry: "300000.00",
    });
    expect(r.score).toBeGreaterThanOrEqual(75);
    expect(r.level).toBe("CRITICAL");
    expect(r.findings[0].severity).toBe("critical");
  });

  it("skor her zaman 0–100 arası tam sayı", () => {
    for (const i of [healthy, distressed]) {
      const { score } = assessRisk(i);
      expect(Number.isInteger(score)).toBe(true);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
  });
});

describe("rapor dönemleri", () => {
  it("ISO hafta: 06.12.2026 → 2026-W49 (30.11–06.12)", () => {
    expect(weeklyPeriod("2026-12-06")).toMatchObject({ label: "2026-W49", from: "2026-11-30", to: "2026-12-06" });
    expect(weeklyPeriod("2026-11-30").label).toBe("2026-W49");
  });
  it("yıl sınırı: 01.01.2027 → 2026-W53, 01.01.2026 → 2026-W01", () => {
    expect(weeklyPeriod("2027-01-01").label).toBe("2026-W53");
    expect(weeklyPeriod("2026-01-01").label).toBe("2026-W01");
  });
  it("aylık dönem ve başlıklar", () => {
    expect(monthlyPeriod("2026-02-10")).toMatchObject({ label: "2026-02", from: "2026-02-01", to: "2026-02-28", title: "Şubat 2026" });
    expect(periodTitle("MONTHLY", "2026-12")).toBe("Aralık 2026");
    expect(periodTitle("WEEKLY", "2026-W09")).toBe("2026 · 9. hafta");
  });
});

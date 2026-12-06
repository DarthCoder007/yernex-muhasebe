/**
 * V3-5 · Hedefler (OKR) & "What-If" finansal senaryo simülatörü.
 *
 * Taban (baseline), panodaki nakit ömrü hesabıyla aynı kaynaktan gelir: net nakit (`getCashPosition`) ve son
 * 3 tam ayın onaylı satış / alış faturaları + giderleri (KDV hariç, TL). Toplu maaş giderleri tabandan çıkarılır,
 * yerine aktif ekibin aylık işveren maliyeti eklenir. Senaryo hesabı `lib/simulation/whatif` ile istemcide
 * anlık, API'de aynı fonksiyonla yapılır. Hedef ilerlemesi canlı muhasebe verisinden hesaplanır.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { Decimal, toDecimal } from "@/lib/money";
import { addMonths, monthEnd } from "@/lib/report-calc";
import { dateOnlyToDate, todayIstanbul } from "@/lib/validations/common";
import { goalSchema } from "@/lib/validations/goal";
import { GOAL_METRIC_LABEL, GOAL_METRIC_UNIT, GOAL_STATE_LABEL, goalProgress, periodRange, type GoalMetric, type GoalState } from "@/lib/goals/progress";
import { simulate, normalizeParams, type SimulationBaseline, type SimulationParams, type SimulationResult } from "@/lib/simulation/whatif";
import { authorize, parseOrThrow, type Actor } from "./context";
import { getCashPosition } from "./report.service";
import { getTcmbRates } from "./exchange-rate.service";
import { getTeamCost } from "./team.service";
import { llmEnabled } from "./ai-llm";
import { commentScenarioWithClaude } from "./ai-strategy";

/** Personel yoksa yeni işe alım için varsayılan aylık maliyet: 2026 brüt asgari ücret × 1,225 */
const DEFAULT_HIRE_COST = 40_461.75;
const n = (v: Decimal.Value) => Number(new Decimal(v).toFixed(2));

type FlowRow = { kind: "income" | "expense"; total: string; fx: string };

/** [from, to] aralığında KDV hariç TL gelir / gider ve döviz payları (bordro giderleri hariç). */
async function flowTotals(companyId: string, from: string, to: string) {
  const rows = await prisma.$queryRaw<FlowRow[]>(Prisma.sql`
    SELECT CASE WHEN "direction" = 'SATIS' THEN 'income' ELSE 'expense' END AS kind,
           COALESCE(SUM(ROUND(("subtotal" - "discountTotal") * "exchangeRate", 2)), 0)::text AS total,
           COALESCE(SUM(CASE WHEN "currency" <> 'TRY' THEN ROUND(("subtotal" - "discountTotal") * "exchangeRate", 2) ELSE 0 END), 0)::text AS fx
    FROM "Invoice"
    WHERE "companyId" = ${companyId} AND "type" <> 'PROFORMA'
      AND "status" IN ('ONAYLANDI','KISMI_ODENDI','ODENDI')
      AND "issueDate" BETWEEN ${from}::date AND ${to}::date
    GROUP BY 1
    UNION ALL
    SELECT 'expense' AS kind,
           COALESCE(SUM(ROUND("netAmount" * "exchangeRate", 2)), 0)::text AS total,
           COALESCE(SUM(CASE WHEN "currency" <> 'TRY' THEN ROUND("netAmount" * "exchangeRate", 2) ELSE 0 END), 0)::text AS fx
    FROM "Expense"
    WHERE "companyId" = ${companyId} AND "status" <> 'IPTAL' AND "payrollPeriod" IS NULL
      AND "expenseDate" BETWEEN ${from}::date AND ${to}::date
  `);
  const acc = { income: new Decimal(0), incomeFx: new Decimal(0), expense: new Decimal(0), expenseFx: new Decimal(0) };
  for (const r of rows) {
    if (r.kind === "income") {
      acc.income = acc.income.plus(r.total);
      acc.incomeFx = acc.incomeFx.plus(r.fx);
    } else {
      acc.expense = acc.expense.plus(r.total);
      acc.expenseFx = acc.expenseFx.plus(r.fx);
    }
  }
  return acc;
}

async function payrollTotalBetween(companyId: string, from: string, to: string) {
  const r = await prisma.expense.aggregate({
    where: { companyId, status: { not: "IPTAL" }, payrollPeriod: { not: null }, expenseDate: { gte: dateOnlyToDate(from), lte: dateOnlyToDate(to) } },
    _sum: { netAmount: true },
  });
  return toDecimal(r._sum.netAmount ?? 0);
}

async function buildBaseline(actor: Actor): Promise<SimulationBaseline> {
  const today = todayIstanbul();
  const current = today.slice(0, 7);
  const months = [-3, -2, -1].map((k) => addMonths(current, k));
  const [cash, flows, team] = await Promise.all([
    getTcmbRates().then((fx) => getCashPosition(actor, fx)), // kur önbellekli; hesaplar ayrıca listelenir
    flowTotals(actor.companyId, `${months[0]}-01`, monthEnd(months[2])),
    getTeamCost(actor.companyId),
  ]);
  const share = (part: Decimal, whole: Decimal) => (whole.gt(0) ? Math.round(part.div(whole).toNumber() * 1000) / 1000 : 0);
  return {
    netCash: n(cash.netCashTry),
    avgMonthlyRevenue: n(flows.income.div(months.length)),
    avgMonthlyExpense: n(flows.expense.div(months.length)),
    monthlyTeamCost: n(team.monthlyTeamCost),
    activeEmployees: team.activeCount,
    avgEmployeeCost: team.avgCost ? n(team.avgCost) : DEFAULT_HIRE_COST,
    fxRevenueShare: share(flows.incomeFx, flows.income),
    fxExpenseShare: share(flows.expenseFx, flows.expense),
    months,
    asOf: today,
  };
}

// -----------------------------------------------------------------------------
// Hedefler
// -----------------------------------------------------------------------------

export type GoalDTO = {
  id: string;
  title: string;
  metricType: GoalMetric;
  metricLabel: string;
  unit: "money" | "count" | "months";
  targetValue: number;
  currentValue: number | null;
  periodLabel: string;
  period: { from: string; to: string } | null;
  dueDate: string | null;
  progressPct: number;
  state: GoalState;
  stateLabel: string;
  createdAt: string;
};

async function metricValue(companyId: string, metric: GoalMetric, range: { from: string; to: string } | null, runway: number | null) {
  if (metric === "RUNWAY_MONTHS") return runway;
  if (!range) return 0;
  const to = range.to < todayIstanbul() ? range.to : todayIstanbul();
  if (to < range.from) return 0;
  if (metric === "NEW_CUSTOMERS") {
    const [r] = await prisma.$queryRaw<{ c: bigint }[]>(Prisma.sql`
      SELECT COUNT(*) AS c FROM (
        SELECT "contactId", MIN("issueDate") AS first FROM "Invoice"
        WHERE "companyId" = ${companyId} AND "direction" = 'SATIS' AND "type" <> 'PROFORMA'
          AND "status" IN ('ONAYLANDI','KISMI_ODENDI','ODENDI')
        GROUP BY 1
      ) f WHERE f.first BETWEEN ${range.from}::date AND ${to}::date`);
    return Number(r?.c ?? 0);
  }
  const [flows, payroll] = await Promise.all([flowTotals(companyId, range.from, to), payrollTotalBetween(companyId, range.from, to)]);
  if (metric === "REVENUE") return n(flows.income);
  return n(flows.income.minus(flows.expense).minus(payroll));
}

function goalDTO(g: { id: string; title: string; metricType: GoalMetric; targetValue: Prisma.Decimal; periodLabel: string; dueDate: Date | null; createdAt: Date }, current: number | null, today: string): GoalDTO {
  const range = periodRange(g.periodLabel);
  const target = n(g.targetValue.toString());
  const { pct, state } = goalProgress(g.metricType, current, target, range, today);
  return {
    id: g.id,
    title: g.title,
    metricType: g.metricType,
    metricLabel: GOAL_METRIC_LABEL[g.metricType],
    unit: GOAL_METRIC_UNIT[g.metricType],
    targetValue: target,
    currentValue: current,
    periodLabel: g.periodLabel,
    period: range,
    dueDate: g.dueDate ? g.dueDate.toISOString().slice(0, 10) : null,
    progressPct: pct,
    state,
    stateLabel: GOAL_STATE_LABEL[state],
    createdAt: g.createdAt.toISOString(),
  };
}

/** Hedef metrikleri taban hesabıyla paralel çalışır; yalnızca nakit ömrü hedefi runway'i bekler. */
async function goalsWithProgress(actor: Actor, runway: Promise<number | null>): Promise<GoalDTO[]> {
  const today = todayIstanbul();
  const goals = await prisma.companyGoal.findMany({ where: { companyId: actor.companyId }, orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }] });
  return Promise.all(
    goals.map(async (g) => {
      const r = g.metricType === "RUNWAY_MONTHS" ? await runway : null;
      return goalDTO(g, await metricValue(actor.companyId, g.metricType, periodRange(g.periodLabel), r), today);
    }),
  );
}

export async function listGoals(actor: Actor): Promise<GoalDTO[]> {
  await authorize(actor, "read");
  return goalsWithProgress(actor, buildBaseline(actor).then((b) => simulate(b).runwayMonths));
}

export async function createGoal(actor: Actor, input: unknown): Promise<GoalDTO> {
  await authorize(actor, "write");
  const d = parseOrThrow(goalSchema, input);
  const g = await prisma.companyGoal.create({
    data: {
      companyId: actor.companyId,
      title: d.title,
      metricType: d.metricType,
      targetValue: new Decimal(d.targetValue).toFixed(2),
      periodLabel: d.periodLabel,
      dueDate: d.dueDate ? dateOnlyToDate(d.dueDate) : periodRange(d.periodLabel) ? dateOnlyToDate(periodRange(d.periodLabel)!.to) : null,
    },
  });
  const runway = g.metricType === "RUNWAY_MONTHS" ? simulate(await buildBaseline(actor)).runwayMonths : null;
  return goalDTO(g, await metricValue(actor.companyId, g.metricType, periodRange(g.periodLabel), runway), todayIstanbul());
}

export async function deleteGoal(actor: Actor, id: string) {
  await authorize(actor, "write");
  const g = await prisma.companyGoal.findFirst({ where: { id, companyId: actor.companyId }, select: { id: true } });
  if (!g) throw new ServiceError("NOT_FOUND", "Hedef bulunamadı.");
  await prisma.companyGoal.delete({ where: { id: g.id } });
  return { id: g.id, deleted: true };
}

// -----------------------------------------------------------------------------
// Simülasyon
// -----------------------------------------------------------------------------

export type SimulationOverview = { baseline: SimulationBaseline; result: SimulationResult; goals: GoalDTO[] };

/** GET: gerçek veriden taban + mevcut durum + hedef ilerlemeleri. */
export async function getSimulationOverview(actor: Actor): Promise<SimulationOverview> {
  await authorize(actor, "read");
  const baselineP = buildBaseline(actor);
  const runway = baselineP.then((b) => simulate(b).runwayMonths);
  runway.catch(() => undefined);
  const [baseline, goals] = await Promise.all([baselineP, goalsWithProgress(actor, runway)]);
  return { baseline, result: simulate(baseline), goals };
}

/** POST: parametrelerle senaryo; `withComment` ile YERNEX AI (veya kural tabanlı) yorum. */
export async function runSimulation(actor: Actor, input: unknown): Promise<{ baseline: SimulationBaseline; params: SimulationParams; result: SimulationResult; current: SimulationResult; comment?: { text: string; source: "ai" | "rules" } }> {
  await authorize(actor, "read");
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const params = normalizeParams(raw as Partial<SimulationParams>);
  const baseline = await buildBaseline(actor);
  const result = simulate(baseline, params);
  const current = simulate(baseline);
  if (!raw.withComment) return { baseline, params, result, current };
  const ai = llmEnabled() ? await commentScenarioWithClaude({ baseline, params, current, scenario: result }) : null;
  return { baseline, params, result, current, comment: ai ? { text: ai, source: "ai" } : { text: scenarioCommentRules(baseline, params, current, result), source: "rules" } };
}

const tl = (v: number) => `${Math.round(v).toLocaleString("tr-TR")} TL`;
const months = (v: number | null) => (v === null ? "sürdürülebilir (nakit artıyor)" : `${v.toLocaleString("tr-TR")} ay`);

/** Çevrimdışı senaryo yorumu (LLM kapalıyken / hata durumunda). */
export function scenarioCommentRules(b: SimulationBaseline, p: SimulationParams, cur: SimulationResult, s: SimulationResult): string {
  const parts: string[] = [];
  parts.push(`Bu senaryoda aylık net yakım ${s.monthlyNetBurn > 0 ? tl(s.monthlyNetBurn) : "yok; nakit ayda " + tl(-s.monthlyNetBurn) + " artıyor"} ve nakit ömrü ${months(s.runwayMonths)} (bugünkü gidişat: ${months(cur.runwayMonths)}).`);
  const levers: { label: string; impact: number }[] = [];
  if (p.newHires > 0) levers.push({ label: `${p.newHires} yeni işe alım aylık ${tl(p.newHires * (p.hireCost ?? b.avgEmployeeCost))} ek maliyet getiriyor`, impact: p.newHires * (p.hireCost ?? b.avgEmployeeCost) });
  if (p.revenueChangePct !== 0) {
    const d = b.avgMonthlyRevenue * (p.revenueChangePct / 100);
    levers.push({ label: `gelirdeki %${p.revenueChangePct.toLocaleString("tr-TR")} değişim aylık ${tl(Math.abs(d))} ${d >= 0 ? "katkı" : "kayıp"} demek`, impact: Math.abs(d) });
  }
  if (p.fxChangePct > 0) {
    const net = (b.avgMonthlyRevenue * b.fxRevenueShare - b.avgMonthlyExpense * b.fxExpenseShare) * (p.fxChangePct / 100);
    levers.push({ label: `%${p.fxChangePct} kur artışı döviz kalemleri üzerinden aylık ${tl(Math.abs(net))} ${net >= 0 ? "lehinize" : "aleyhinize"} çalışıyor`, impact: Math.abs(net) });
  }
  if (p.oneTimeSpend > 0) levers.push({ label: `${tl(p.oneTimeSpend)} tek seferlik harcama başlangıç nakdini düşürüyor`, impact: s.monthlyNetBurn > 0 ? p.oneTimeSpend / 3 : 0 });
  levers.sort((a, b2) => b2.impact - a.impact);
  if (levers.length) parts.push(`En büyük kaldıraç: ${levers[0].label}.`);
  if (s.runwayMonths !== null && s.runwayMonths < 6) {
    parts.push(`Nakit ömrü 6 ayın altında: harcamaları kademelendirin, tahsilat vadelerini kısaltın ve yeni işe alımları gelir artışına bağlayın.`);
  } else if (s.runwayMonths !== null && s.runwayMonths < 12) {
    parts.push(`12 aydan kısa bir pist var: ${s.cashOutDate} öncesinde finansman veya gelir artışı planlayın.`);
  } else {
    parts.push(`Nakit pozisyonu bu senaryoyu taşıyabiliyor; yine de büyümeyi aylık olarak gerçekleşen verilerle karşılaştırın.`);
  }
  if (b.avgMonthlyRevenue === 0 && b.avgMonthlyExpense === 0) parts.push(`Not: son 3 ayda onaylı fatura/gider bulunmadığı için taban yalnızca nakit ve ekip maliyetinden oluşuyor.`);
  parts.push(`Personel maliyetleri tahminidir.`);
  return parts.join(" ");
}

/**
 * Haftalık & Aylık Finansal Risk Raporları (V2.1-A2).
 *
 * Veri kaynakları (hepsi mevcut servisler, yeni hesap yok):
 *  - Nakit + burn/runway       → report.service getCashForecast (dashboard ile aynı)
 *  - Açık / gecikmiş alacak     → invoice.service getInvoiceStats("SATIS")
 *  - 15 gün içindeki vergiler   → tax-calendar.service getTaxCalendar (canlı KDV / stopaj / geçici vergi)
 *  - KKEG + gider sapması       → report.service getProfitForRange (mali müşavir raporuyla aynı)
 * Puanlama `lib/risk/risk-engine.ts` içinde deterministiktir; AI (varsa) yalnızca yorum ekler.
 * Dönem başına tek rapor tutulur (@@unique); "Yeni Rapor Oluştur" o dönemi günceller.
 */
import type { RiskPeriodType } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { Decimal } from "@/lib/money";
import { COMPANY_TYPE_META } from "@/lib/company-types";
import { CORPORATE_TAX_RATE } from "@/lib/tax/income-tax";
import { todayIstanbul } from "@/lib/validations/common";
import {
  RISK_LEVEL_META,
  assessRisk,
  monthlyPeriod,
  periodTitle,
  weeklyPeriod,
  type RiskComponent,
  type RiskFinding,
  type RiskInputs,
  type RiskLevelValue,
  type RiskPeriod,
  type RiskRecommendation,
} from "@/lib/risk/risk-engine";
import { authorize, parseOrThrow, type Actor } from "./context";
import { getCashForecast, getProfitForRange } from "./report.service";
import { getInvoiceStats } from "./invoice.service";
import { getTaxCalendar } from "./tax-calendar.service";
import { llmEnabled } from "./ai-llm";
import { commentRiskWithClaude } from "./ai-strategy";

export const TAX_HORIZON_DAYS = 15;
/** Gelir vergisi mükellefleri için KKEG vergi etkisinde kullanılan temsili oran. */
const INCOME_TAX_ESTIMATE_RATE = 0.27;

export type RiskReportDTO = {
  id: string;
  periodType: RiskPeriodType;
  periodLabel: string;
  periodTitle: string;
  riskScore: number;
  riskLevel: RiskLevelValue;
  riskLevelLabel: string;
  components: RiskComponent[];
  inputs: RiskInputs;
  findings: RiskFinding[];
  recommendations: RiskRecommendation[];
  aiNote: string | null;
  createdAt: string;
  updatedAt: string;
};

const periodTypeSchema = z.enum(["WEEKLY", "MONTHLY"], { error: "Dönem türü WEEKLY veya MONTHLY olmalı" });
const generateSchema = z.object({ periodType: periodTypeSchema });
const listSchema = z.object({
  periodType: periodTypeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(52).default(12),
});

function addDays(iso: string, n: number) {
  const t = new Date(`${iso}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
function addMonthsKey(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return t.toISOString().slice(0, 7);
}
function monthEndIso(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
const MONTHS_TR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

/**
 * Gider sapması penceresi:
 *  - Haftalık: son 7 gün ↔ önceki 28 günün haftalık ortalaması
 *  - Aylık:    son tam ay ↔ ondan önceki 3 ayın ortalaması
 */
async function expenseWindows(actor: Actor, type: RiskPeriodType, today: string) {
  if (type === "WEEKLY") {
    const [recent, base] = await Promise.all([
      getProfitForRange(actor, addDays(today, -6), today),
      getProfitForRange(actor, addDays(today, -34), addDays(today, -7)),
    ]);
    return { recent: recent.expenseTry, baseline: new Decimal(base.expenseTry).div(4).toFixed(2), label: "Son 7 günde" };
  }
  const last = addMonthsKey(today.slice(0, 7), -1);
  const baseFrom = addMonthsKey(last, -3);
  const [recent, base] = await Promise.all([
    getProfitForRange(actor, `${last}-01`, monthEndIso(last)),
    getProfitForRange(actor, `${baseFrom}-01`, monthEndIso(addMonthsKey(last, -1))),
  ]);
  const [y, m] = last.split("-").map(Number);
  return { recent: recent.expenseTry, baseline: new Decimal(base.expenseTry).div(3).toFixed(2), label: `${MONTHS_TR[m - 1]} ${y} ayında` };
}

/** Canlı verilerden risk motoru girdilerini toplar (yazma yok). */
export async function collectRiskInputs(actor: Actor, type: RiskPeriodType): Promise<RiskInputs> {
  await authorize(actor, "read");
  const today = todayIstanbul();
  const company = await prisma.company.findUniqueOrThrow({ where: { id: actor.companyId }, select: { type: true } });
  const [forecast, sales, calendar, ytd, windows] = await Promise.all([
    getCashForecast(actor, 30),
    getInvoiceStats(actor, "SATIS"),
    getTaxCalendar(actor, { days: TAX_HORIZON_DAYS, pastDays: 60 }),
    getProfitForRange(actor, `${today.slice(0, 4)}-01-01`, today),
    expenseWindows(actor, type, today),
  ]);

  let upcomingTax = new Decimal(0);
  let upcomingTaxCount = 0;
  let overdueTaxCount = 0;
  for (const item of calendar.items) {
    if (item.status === "DONE") continue;
    if (item.status === "OVERDUE") overdueTaxCount++;
    // Ödenmemiş gecikmiş kalemler de nakitten çıkacağı için baskıya dahildir.
    if (item.daysLeft <= TAX_HORIZON_DAYS && item.amount?.payable && new Decimal(item.amount.value).gt(0)) {
      upcomingTax = upcomingTax.plus(item.amount.value);
      upcomingTaxCount++;
    }
  }

  const corporate = COMPANY_TYPE_META[company.type].annualTax === "KURUMLAR";
  return {
    netCashTry: forecast.cash.netCashTry,
    sustainable: forecast.burn.sustainable,
    runwayMonths: forecast.burn.runwayMonths,
    monthlyNetBurnTry: forecast.burn.monthlyNetBurn,
    avgExpenseTry: forecast.burn.avgExpense,
    openReceivablesTry: sales.openTry,
    overdueReceivablesTry: sales.overdueTry,
    overdueReceivablesCount: sales.overdueCount,
    upcomingTaxTry: upcomingTax.toFixed(2),
    upcomingTaxCount,
    overdueTaxCount,
    taxHorizonDays: TAX_HORIZON_DAYS,
    kkegTry: ytd.kkegTry,
    totalExpenseYtdTry: ytd.expenseTry,
    kkegTaxRate: corporate ? CORPORATE_TAX_RATE / 100 : INCOME_TAX_ESTIMATE_RATE,
    recentExpenseTry: windows.recent,
    baselineExpenseTry: windows.baseline,
    recentWindowLabel: windows.label,
  };
}

type Row = {
  id: string;
  periodType: RiskPeriodType;
  periodLabel: string;
  riskScore: number;
  riskLevel: RiskLevelValue;
  metricsJson: unknown;
  findingsJson: unknown;
  recommendationsJson: unknown;
  createdAt: Date;
  updatedAt: Date;
};

function toDTO(r: Row): RiskReportDTO {
  const metrics = (r.metricsJson ?? {}) as { inputs?: RiskInputs; components?: RiskComponent[]; period?: RiskPeriod };
  const recs = (r.recommendationsJson ?? {}) as { items?: RiskRecommendation[]; aiNote?: string | null };
  return {
    id: r.id,
    periodType: r.periodType,
    periodLabel: r.periodLabel,
    periodTitle: metrics.period?.title ?? periodTitle(r.periodType, r.periodLabel),
    riskScore: r.riskScore,
    riskLevel: r.riskLevel,
    riskLevelLabel: RISK_LEVEL_META[r.riskLevel].label,
    components: metrics.components ?? [],
    inputs: metrics.inputs as RiskInputs,
    findings: Array.isArray(r.findingsJson) ? (r.findingsJson as RiskFinding[]) : [],
    recommendations: recs.items ?? [],
    aiNote: recs.aiNote ?? null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export function currentPeriod(type: RiskPeriodType, today = todayIstanbul()): RiskPeriod {
  return type === "WEEKLY" ? weeklyPeriod(today) : monthlyPeriod(today);
}

/** Bu dönemin raporunu üretir (varsa günceller). */
export async function generateRiskReport(actor: Actor, input: unknown): Promise<RiskReportDTO> {
  await authorize(actor, "write");
  const { periodType } = parseOrThrow(generateSchema, input);
  const period = currentPeriod(periodType);
  const inputs = await collectRiskInputs(actor, periodType);
  const assessment = assessRisk(inputs);

  let aiNote: string | null = null;
  if (llmEnabled()) {
    aiNote = await commentRiskWithClaude({
      donem: period.title,
      skor: assessment.score,
      seviye: RISK_LEVEL_META[assessment.level].label,
      bilesenler: assessment.components.map((c) => ({ ad: c.label, puan: c.score, ozet: c.headline, detay: c.detail })),
      bulgular: assessment.findings.map((f) => `${f.title} — ${f.detail}`),
      tavsiyeler: assessment.recommendations.map((t) => t.title),
    });
  }

  const data = {
    riskScore: assessment.score,
    riskLevel: assessment.level,
    metricsJson: { inputs, components: assessment.components, period },
    findingsJson: assessment.findings,
    recommendationsJson: { items: assessment.recommendations, aiNote },
    createdById: actor.userId,
  };
  const row = await prisma.riskReport.upsert({
    where: { companyId_periodType_periodLabel: { companyId: actor.companyId, periodType, periodLabel: period.label } },
    create: { companyId: actor.companyId, periodType, periodLabel: period.label, ...data },
    update: data,
  });
  return toDTO(row);
}

export async function listRiskReports(actor: Actor, query: unknown = {}): Promise<RiskReportDTO[]> {
  await authorize(actor, "read");
  const { periodType, limit } = parseOrThrow(listSchema, query);
  const rows = await prisma.riskReport.findMany({
    where: { companyId: actor.companyId, ...(periodType ? { periodType } : {}) },
    orderBy: [{ periodLabel: "desc" }],
    take: limit,
  });
  return rows.map(toDTO);
}

/**
 * Otomatik üretim: bu dönemin raporu yoksa (ve kullanıcı yazabiliyorsa) oluşturur.
 * Sayfa her açıldığında yeniden hesaplamaz; güncellemek için "Yeni Rapor Oluştur".
 */
export async function ensureCurrentRiskReport(actor: Actor & { role?: string }, periodType: RiskPeriodType): Promise<RiskReportDTO | null> {
  await authorize(actor, "read");
  const period = currentPeriod(periodType);
  const existing = await prisma.riskReport.findUnique({
    where: { companyId_periodType_periodLabel: { companyId: actor.companyId, periodType, periodLabel: period.label } },
  });
  if (existing) return toDTO(existing);
  if (actor.audit || actor.role === "VIEWER") return null;
  return generateRiskReport(actor, { periodType });
}

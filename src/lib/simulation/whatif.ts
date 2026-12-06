/**
 * V3-5 · "What-If" nakit ömrü simülatörü — saf fonksiyonlar (istemcide kaydırıcılarla anlık, sunucuda API ile).
 *
 * Taban (baseline) gerçek veriden gelir: net nakit, son 3 tam ayın ortalama aylık geliri ve (bordro hariç)
 * gideri, döviz cinsinden gelir/gider payları ve aktif ekibin aylık işveren maliyeti. Toplu maaş giderleri
 * (`Expense.payrollPeriod`) tabandaki giderden çıkarılır; ekip maliyeti ayrıca eklendiği için çift sayılmaz.
 */

export type SimulationBaseline = {
  /** Bugünkü net nakit (kasa + banka − kredi kartı borcu), TL */
  netCash: number;
  /** Son ayların ortalama aylık geliri (KDV hariç, TL) */
  avgMonthlyRevenue: number;
  /** Ortalama aylık gider (bordro hariç, TL) */
  avgMonthlyExpense: number;
  /** Aktif personelin aylık işveren maliyeti (TL) */
  monthlyTeamCost: number;
  activeEmployees: number;
  /** Yeni işe alım için varsayılan kişi başı aylık maliyet (TL) */
  avgEmployeeCost: number;
  /** Döviz cinsinden gelir / gider payı (0–1) */
  fxRevenueShare: number;
  fxExpenseShare: number;
  /** Ortalamaların hesaplandığı aylar ("YYYY-MM") */
  months: string[];
  /** Taban tarih "YYYY-MM-DD" */
  asOf: string;
};

export type SimulationParams = {
  newHires: number;
  /** Kişi başı aylık maliyet; boşsa baseline.avgEmployeeCost */
  hireCost?: number | null;
  /** Aylık gelir değişimi % (−50 … +100) */
  revenueChangePct: number;
  /** Kur artışı % (0 … +50) */
  fxChangePct: number;
  /** Tek seferlik yatırım / ekstra harcama (TL) */
  oneTimeSpend: number;
};

export const SIMULATION_LIMITS = {
  newHires: { min: 0, max: 50 },
  revenueChangePct: { min: -50, max: 100 },
  fxChangePct: { min: 0, max: 50 },
  oneTimeSpend: { min: 0, max: 100_000_000 },
} as const;

export const DEFAULT_PARAMS: SimulationParams = { newHires: 0, hireCost: null, revenueChangePct: 0, fxChangePct: 0, oneTimeSpend: 0 };

export type SimulationResult = {
  monthlyRevenue: number;
  monthlyExpense: number;
  monthlyTeamCost: number;
  /** Aylık net yakım (gider − gelir); ≤ 0 ise nakit artıyor */
  monthlyNetBurn: number;
  startingCash: number;
  sustainable: boolean;
  /** Nakit ömrü (ay, 1 ondalık); sürdürülebilirse null */
  runwayMonths: number | null;
  /** Nakdin biteceği tahmini tarih "YYYY-MM-DD"; sürdürülebilirse null */
  cashOutDate: string | null;
  /** 12 aylık ay sonu nakit projeksiyonu */
  projection: { month: string; cash: number }[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Number.isFinite(n) ? n : 0));

export function normalizeParams(p: Partial<SimulationParams>): SimulationParams {
  const L = SIMULATION_LIMITS;
  return {
    newHires: Math.round(clamp(Number(p.newHires ?? 0), L.newHires.min, L.newHires.max)),
    hireCost: p.hireCost === null || p.hireCost === undefined || p.hireCost === ("" as never) ? null : clamp(Number(p.hireCost), 0, 10_000_000),
    revenueChangePct: clamp(Number(p.revenueChangePct ?? 0), L.revenueChangePct.min, L.revenueChangePct.max),
    fxChangePct: clamp(Number(p.fxChangePct ?? 0), L.fxChangePct.min, L.fxChangePct.max),
    oneTimeSpend: clamp(Number(p.oneTimeSpend ?? 0), L.oneTimeSpend.min, L.oneTimeSpend.max),
  };
}

function addMonth(monthKey: string, n: number) {
  const [y, m] = monthKey.split("-").map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

/** "YYYY-MM-DD" + gün */
function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + Math.floor(days) * 86_400_000).toISOString().slice(0, 10);
}

const DAYS_PER_MONTH = 30.44;

export function simulate(baseline: SimulationBaseline, input: Partial<SimulationParams> = {}): SimulationResult {
  const p = normalizeParams(input);
  const fx = p.fxChangePct / 100;
  const revenue = baseline.avgMonthlyRevenue * (1 + p.revenueChangePct / 100) * (1 + baseline.fxRevenueShare * fx);
  const otherExpense = baseline.avgMonthlyExpense * (1 + baseline.fxExpenseShare * fx);
  const hireCost = p.hireCost ?? baseline.avgEmployeeCost;
  const team = baseline.monthlyTeamCost + p.newHires * hireCost;
  const expense = otherExpense + team;
  const burn = expense - revenue;
  const cash = baseline.netCash - p.oneTimeSpend;

  const sustainable = burn <= 0 && cash > 0;
  let runway: number | null;
  if (cash <= 0) runway = 0;
  else if (burn <= 0) runway = null;
  else runway = Math.floor((cash / burn) * 10) / 10;

  const startMonth = baseline.asOf.slice(0, 7);
  const projection = Array.from({ length: 12 }, (_, i) => ({ month: addMonth(startMonth, i + 1), cash: r2(cash - burn * (i + 1)) }));

  return {
    monthlyRevenue: r2(revenue),
    monthlyExpense: r2(expense),
    monthlyTeamCost: r2(team),
    monthlyNetBurn: r2(burn),
    startingCash: r2(cash),
    sustainable,
    runwayMonths: runway,
    cashOutDate: runway === null ? null : addDays(baseline.asOf, (cash <= 0 ? 0 : cash / burn) * DAYS_PER_MONTH),
    projection,
  };
}

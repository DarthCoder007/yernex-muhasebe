/**
 * V3-5 · Şirket hedefleri (OKR) — dönem etiketi çözümleme ve ilerleme hesabı (saf).
 */
export const GOAL_METRICS = ["REVENUE", "NET_PROFIT", "NEW_CUSTOMERS", "RUNWAY_MONTHS"] as const;
export type GoalMetric = (typeof GOAL_METRICS)[number];
export const GOAL_METRIC_LABEL: Record<GoalMetric, string> = {
  REVENUE: "Ciro (KDV hariç)",
  NET_PROFIT: "Net kâr",
  NEW_CUSTOMERS: "Yeni müşteri",
  RUNWAY_MONTHS: "Nakit ömrü (ay)",
};
export const GOAL_METRIC_UNIT: Record<GoalMetric, "money" | "count" | "months"> = {
  REVENUE: "money",
  NET_PROFIT: "money",
  NEW_CUSTOMERS: "count",
  RUNWAY_MONTHS: "months",
};

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** "2026 Q4" | "2026-Q4" | "2026" | "2026-11" → { from, to } ("YYYY-MM-DD"); tanınmazsa null. */
export function periodRange(label: string): { from: string; to: string } | null {
  const s = label.trim().toUpperCase();
  let m = /^(\d{4})\s*[-/ ]?\s*Q([1-4])$/.exec(s);
  const alt = /^Q([1-4])\s*[-/ ]?\s*(\d{4})$/.exec(s);
  if (m || alt) {
    const y = Number(m ? m[1] : alt![2]);
    const q = Number(m ? m[2] : alt![1]);
    const sm = (q - 1) * 3 + 1;
    return { from: `${y}-${pad(sm)}-01`, to: `${y}-${pad(sm + 2)}-${pad(lastDay(y, sm + 2))}` };
  }
  m = /^(\d{4})\s*[-/ ]\s*H([12])$/.exec(s);
  if (m) {
    const y = Number(m[1]);
    return Number(m[2]) === 1 ? { from: `${y}-01-01`, to: `${y}-06-30` } : { from: `${y}-07-01`, to: `${y}-12-31` };
  }
  m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(s);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    return { from: `${y}-${pad(mo)}-01`, to: `${y}-${pad(mo)}-${pad(lastDay(y, mo))}` };
  }
  m = /^(\d{4})$/.exec(s);
  if (m) return { from: `${m[1]}-01-01`, to: `${m[1]}-12-31` };
  return null;
}

export type GoalState = "ACHIEVED" | "ON_TRACK" | "BEHIND" | "NOT_STARTED" | "MISSED";
export const GOAL_STATE_LABEL: Record<GoalState, string> = {
  ACHIEVED: "Ulaşıldı",
  ON_TRACK: "Yolunda",
  BEHIND: "Geride",
  NOT_STARTED: "Başlamadı",
  MISSED: "Kaçırıldı",
};

/** Dönemin geçen oranı (0–1) */
export function elapsedRatio(range: { from: string; to: string }, today: string) {
  const a = Date.parse(`${range.from}T00:00:00Z`);
  const b = Date.parse(`${range.to}T00:00:00Z`) + 86_400_000;
  const t = Date.parse(`${today}T00:00:00Z`) + 86_400_000;
  if (t <= a) return 0;
  if (t >= b) return 1;
  return (t - a) / (b - a);
}

/**
 * İlerleme %: current / target × 100 (1 ondalık, negatif → 0). Nakit ömründe `current = null`
 * (nakit artıyor / sürdürülebilir) hedefe ulaşılmış sayılır. Birikimli metriklerde durum, dönemin geçen
 * oranıyla karşılaştırılır (≥ %90'ı yolunda).
 */
export function goalProgress(
  metric: GoalMetric,
  current: number | null,
  target: number,
  range: { from: string; to: string } | null,
  today: string,
): { pct: number; state: GoalState } {
  if (metric === "RUNWAY_MONTHS" && current === null) return { pct: 100, state: "ACHIEVED" };
  const value = current ?? 0;
  const pct = target > 0 ? Math.max(0, Math.round((value / target) * 1000) / 10) : value >= target ? 100 : 0;
  if (pct >= 100) return { pct, state: "ACHIEVED" };
  if (metric === "RUNWAY_MONTHS" || !range) return { pct, state: "BEHIND" };
  const elapsed = elapsedRatio(range, today);
  if (elapsed === 0) return { pct, state: "NOT_STARTED" };
  if (elapsed >= 1) return { pct, state: "MISSED" };
  return { pct, state: pct / 100 >= elapsed * 0.9 ? "ON_TRACK" : "BEHIND" };
}

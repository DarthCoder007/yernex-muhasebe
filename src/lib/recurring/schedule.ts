/**
 * V2.1-B3 · Tekrarlayan fatura takvimi — saf tarih kuralları (UTC, YYYY-MM-DD).
 *
 * - Kesim günü (`anchorDay`, 1–31) şablon oluşturulurken ilk tarihten alınır ve korunur:
 *   31 Ocak → 28/29 Şubat → 31 Mart (kısa ayda ayın son günü, sonraki ayda yine 31).
 * - MONTHLY +1 ay · QUARTERLY +3 ay · YEARLY +12 ay (29 Şubat → artık olmayan yılda 28 Şubat).
 * - Kaçırılan dönemler (uygulama birkaç ay açılmadıysa) sırayla üretilir; tek çalıştırmada en fazla
 *   `MAX_CATCH_UP` dönem.
 * - Bitiş tarihi (dahil) geçildiğinde şablon tamamlanır.
 */
export const RECURRING_FREQUENCIES = ["MONTHLY", "QUARTERLY", "YEARLY"] as const;
export type RecurringFrequency = (typeof RECURRING_FREQUENCIES)[number];

export const FREQUENCY_LABEL: Record<RecurringFrequency, string> = {
  MONTHLY: "Aylık",
  QUARTERLY: "3 aylık",
  YEARLY: "Yıllık",
};

export const MAX_CATCH_UP = 12;

const STEP_MONTHS: Record<RecurringFrequency, number> = { MONTHLY: 1, QUARTERLY: 3, YEARLY: 12 };

const parts = (d: string) => d.split("-").map(Number) as [number, number, number];
const pad = (n: number) => String(n).padStart(2, "0");
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1–12

export function isIsoDate(d: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const [y, m, day] = parts(d);
  return m >= 1 && m <= 12 && day >= 1 && day <= daysInMonth(y, m);
}

/** Verilen ay için kesim günü (ay kısaysa son gün). */
export function dateWithAnchor(year: number, month: number, anchorDay: number) {
  return `${year}-${pad(month)}-${pad(Math.min(anchorDay, daysInMonth(year, month)))}`;
}

/** Bir sonraki kesim tarihi. */
export function advanceRunDate(date: string, frequency: RecurringFrequency, anchorDay: number): string {
  const [y, m] = parts(date);
  const idx = y * 12 + (m - 1) + STEP_MONTHS[frequency];
  return dateWithAnchor(Math.floor(idx / 12), (idx % 12) + 1, anchorDay);
}

export function addDays(date: string, days: number) {
  const [y, m, d] = parts(date);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * Bugüne kadar (dahil) üretilmesi gereken kesim tarihleri ve sonrasındaki `nextRunDate`.
 * `finished`: bitiş tarihi geçildi (şablon pasifleşir).
 */
export function dueRuns(
  t: { nextRunDate: string; frequency: RecurringFrequency; anchorDay: number; endDate: string | null },
  today: string,
  max = MAX_CATCH_UP,
): { runs: string[]; nextRunDate: string; finished: boolean } {
  const runs: string[] = [];
  let next = t.nextRunDate;
  while (next <= today && runs.length < max && (!t.endDate || next <= t.endDate)) {
    runs.push(next);
    next = advanceRunDate(next, t.frequency, t.anchorDay);
  }
  return { runs, nextRunDate: next, finished: !!t.endDate && next > t.endDate };
}

/**
 * Duraklatılmış şablon yeniden açılınca geçmiş dönemler üretilmez: ilk kesim tarihi bugün veya sonrası olur.
 */
export function resumeRunDate(nextRunDate: string, frequency: RecurringFrequency, anchorDay: number, today: string) {
  let next = nextRunDate;
  for (let i = 0; next < today && i < 600; i++) next = advanceRunDate(next, frequency, anchorDay);
  return next;
}

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

/** Fatura notu için dönem etiketi: "Aralık 2026" · "2026 · 4. çeyrek" · "2026". */
export function periodLabel(runDate: string, frequency: RecurringFrequency) {
  const [y, m] = parts(runDate);
  if (frequency === "YEARLY") return String(y);
  if (frequency === "QUARTERLY") return `${MONTHS[m - 1]} ${y} – ${MONTHS[(m + 1) % 12]} ${m + 2 > 12 ? y + 1 : y}`;
  return `${MONTHS[m - 1]} ${y}`;
}

/** Alış faturası için deterministik belge no (16 karakter): TK + YYYYMMDD + şablon kimliğinin son 6 karakteri. */
export function purchaseInvoiceNumber(templateId: string, runDate: string) {
  return `TK${runDate.replace(/-/g, "")}${templateId.slice(-6)}`.toUpperCase();
}

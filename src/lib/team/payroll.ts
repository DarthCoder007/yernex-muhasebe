/**
 * V3-4 · Personel maliyeti — saf fonksiyonlar (istemci hesaplayıcısı + sunucu + birim testleri).
 *
 * Brüt → net hesabı TAHMİNDİR (aylık ortalama): kümülatif matrah yıl içinde değiştiği için gerçek bordro
 * ay ay farklılaşır. Parametreler 2026 içindir (asgari ücret brüt 33.030 TL / net 28.075,50 TL; ücret
 * gelirleri GV tarifesi GVK md. 103). Yeni yıl parametreleri yayımlandığında PAYROLL_PARAMS güncellenmelidir.
 */
import { Decimal, round2 } from "@/lib/money";

export const EMPLOYMENT_TYPES = ["FULL_TIME", "PART_TIME", "CONTRACTOR"] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];
export const EMPLOYMENT_TYPE_LABEL: Record<EmploymentType, string> = {
  FULL_TIME: "Tam zamanlı",
  PART_TIME: "Yarı zamanlı",
  CONTRACTOR: "Serbest / Dış kaynak",
};

export const LEAVE_TYPES = ["ANNUAL", "SICK", "UNPAID", "OTHER"] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];
export const LEAVE_TYPE_LABEL: Record<LeaveType, string> = { ANNUAL: "Yıllık izin", SICK: "Hastalık / Rapor", UNPAID: "Ücretsiz izin", OTHER: "Diğer" };
export const LEAVE_STATUSES = ["APPROVED", "PENDING", "REJECTED"] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];
export const LEAVE_STATUS_LABEL: Record<LeaveStatus, string> = { APPROVED: "Onaylandı", PENDING: "Bekliyor", REJECTED: "Reddedildi" };

export const PAYROLL_PARAMS = {
  year: 2026,
  minWageGross: "33030.00",
  /** İşçi SGK primi %14 + işsizlik sigortası %1 */
  employeeSgkRate: 14,
  employeeUnemploymentRate: 1,
  /** SGK prime esas kazanç üst sınırı: brüt asgari ücretin 9 katı (tahmini) */
  sgkCeilingMultiplier: 9,
  stampDutyRate: "0.759",
  /** Ücret gelirleri tarifesi: [yıllık üst sınır, oran %] */
  wageBrackets: [
    [190_000, 15],
    [400_000, 20],
    [1_500_000, 27],
    [5_300_000, 35],
    [null, 40],
  ] as readonly (readonly [number | null, number])[],
} as const;

/** İşveren maliyet katsayıları: standart (%20,75 SGK + %2 işsizlik ≈ 1,225) ve 5 puanlık teşvikli (≈ 1,175). */
export const EMPLOYER_COST_MODES = ["STANDARD", "INCENTIVE"] as const;
export type EmployerCostMode = (typeof EMPLOYER_COST_MODES)[number];
export const EMPLOYER_COST_MULTIPLIER: Record<EmployerCostMode, string> = { STANDARD: "1.225", INCENTIVE: "1.175" };
export const EMPLOYER_COST_MODE_LABEL: Record<EmployerCostMode, string> = {
  STANDARD: "Standart (×1,225)",
  INCENTIVE: "Teşvikli – 5 puan (×1,175)",
};

function annualWageTax(base: Decimal) {
  let lower = new Decimal(0);
  let tax = new Decimal(0);
  for (const [upper, rate] of PAYROLL_PARAMS.wageBrackets) {
    if (base.lte(lower)) break;
    const cap = upper === null ? base : Decimal.min(base, upper);
    tax = tax.plus(cap.minus(lower).times(rate).div(100));
    if (upper === null) break;
    lower = new Decimal(upper);
  }
  return tax;
}

export type NetSalaryBreakdown = {
  gross: string;
  sgkEmployee: string;
  unemploymentEmployee: string;
  incomeTax: string;
  stampDuty: string;
  net: string;
};

function sgkDeductions(gross: Decimal) {
  const ceiling = new Decimal(PAYROLL_PARAMS.minWageGross).times(PAYROLL_PARAMS.sgkCeilingMultiplier);
  const sgkBase = Decimal.min(gross, ceiling);
  return {
    sgk: round2(sgkBase.times(PAYROLL_PARAMS.employeeSgkRate).div(100)),
    unemployment: round2(sgkBase.times(PAYROLL_PARAMS.employeeUnemploymentRate).div(100)),
  };
}

/**
 * Aylık brüt → tahmini net. Gelir vergisi yıllık matrah (12 ay) üzerinden hesaplanıp aylığa bölünür;
 * asgari ücret istisnası (GV + damga) düşülür. Serbest çalışan/dış kaynakta kesinti yapılmaz (fatura ile çalışır).
 */
export function estimateNetSalary(grossValue: Decimal.Value, type: EmploymentType = "FULL_TIME"): NetSalaryBreakdown {
  const gross = round2(Decimal.max(new Decimal(grossValue), 0));
  if (type === "CONTRACTOR") {
    const z = "0.00";
    return { gross: gross.toFixed(2), sgkEmployee: z, unemploymentEmployee: z, incomeTax: z, stampDuty: z, net: gross.toFixed(2) };
  }
  const { sgk, unemployment } = sgkDeductions(gross);
  const base = gross.minus(sgk).minus(unemployment);

  const mw = new Decimal(PAYROLL_PARAMS.minWageGross);
  const mwDed = sgkDeductions(mw);
  const mwBase = mw.minus(mwDed.sgk).minus(mwDed.unemployment);
  const annualTax = annualWageTax(base.times(12));
  const exemption = annualWageTax(Decimal.min(base, mwBase).times(12));
  const incomeTax = round2(Decimal.max(annualTax.minus(exemption), 0).div(12));
  const stampDuty = round2(Decimal.max(gross.minus(mw), 0).times(PAYROLL_PARAMS.stampDutyRate).div(100));
  const net = gross.minus(sgk).minus(unemployment).minus(incomeTax).minus(stampDuty);
  return {
    gross: gross.toFixed(2),
    sgkEmployee: sgk.toFixed(2),
    unemploymentEmployee: unemployment.toFixed(2),
    incomeTax: incomeTax.toFixed(2),
    stampDuty: stampDuty.toFixed(2),
    net: net.toFixed(2),
  };
}

/** İşveren aylık maliyeti: brüt × katsayı (serbest çalışanda brüt = fatura bedeli). */
export function employerCost(grossValue: Decimal.Value, type: EmploymentType = "FULL_TIME", mode: EmployerCostMode = "STANDARD") {
  const gross = Decimal.max(new Decimal(grossValue), 0);
  if (type === "CONTRACTOR") return round2(gross).toFixed(2);
  return round2(gross.times(EMPLOYER_COST_MULTIPLIER[mode])).toFixed(2);
}

/** Bordro gideri: aktif personellerin işveren maliyeti toplamı. */
export function payrollTotal(rows: { employerCost: Decimal.Value; isActive: boolean }[]) {
  return rows.filter((r) => r.isActive).reduce((a, r) => a.plus(r.employerCost), new Decimal(0)).toFixed(2);
}

/** "YYYY-MM" dönem anahtarı doğrulaması */
export function isPayrollPeriod(v: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

/** İki tarih arası (dahil) iş günü sayısı — cumartesi/pazar hariç (resmî tatiller hariç tutulmaz). */
export function businessDaysBetween(from: string, to: string) {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return 0;
  let n = 0;
  for (let t = a; t <= b; t += 86_400_000) {
    const d = new Date(t).getUTCDay();
    if (d !== 0 && d !== 6) n++;
  }
  return n;
}

export function remainingLeave(e: { annualLeaveDays: number; usedLeaveDays: number }) {
  return e.annualLeaveDays - e.usedLeaveDays;
}

/** Yıllık izin onayı/talebi için kalan hak kontrolü: hata mesajı veya null. */
export function leaveBalanceError(e: { annualLeaveDays: number; usedLeaveDays: number }, type: LeaveType, days: number) {
  if (days <= 0) return "İzin aralığında iş günü yok.";
  if (type !== "ANNUAL") return null;
  const left = remainingLeave(e);
  return days > left ? `Yıllık izin hakkı yetersiz (kalan ${left} gün, talep ${days} gün).` : null;
}

/** Bugün izinde mi? (onaylı ve tarih aralığında) */
export function isOnLeave(leaves: { status: LeaveStatus; startDate: string; endDate: string }[], today: string) {
  return leaves.some((l) => l.status === "APPROVED" && l.startDate <= today && today <= l.endDate);
}

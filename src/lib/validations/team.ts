import { z } from "zod";
import { EMPLOYER_COST_MODES, EMPLOYMENT_TYPES, LEAVE_STATUSES, LEAVE_TYPES, isPayrollPeriod } from "@/lib/team/payroll";
import { dateOnlySchema, moneySchema, optionalText } from "./common";

const emptyToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);
const intIn = (min: number, max: number, label: string) =>
  z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? undefined : Number(v)),
    z.number({ error: `${label} sayı olmalıdır` }).int(`${label} tam sayı olmalıdır`).min(min, `${label} en az ${min}`).max(max, `${label} en fazla ${max}`),
  );

/**
 * Personel kartı. `netSalary` / `employerCost` boşsa brüt maaştan tahmin edilir (`costMode`: standart ×1,225,
 * teşvikli ×1,175). Tüm tutarlar aylık TL.
 */
export const employeeSchema = z
  .object({
    fullName: z.string({ error: "Ad soyad girin" }).trim().min(2, "Ad soyad girin").max(120),
    tckn: z.preprocess(emptyToUndefined, z.string().trim().regex(/^[1-9]\d{10}$/, "TCKN 11 haneli olmalıdır").optional()).transform((v) => v ?? null),
    roleTitle: optionalText(120),
    department: optionalText(120),
    employmentType: z.preprocess(emptyToUndefined, z.enum(EMPLOYMENT_TYPES, { error: "Çalışma tipi seçin" }).default("FULL_TIME")),
    grossSalary: moneySchema({ label: "Brüt maaş" }),
    netSalary: z.preprocess(emptyToUndefined, moneySchema({ label: "Net maaş" }).optional()).transform((v) => v ?? null),
    employerCost: z.preprocess(emptyToUndefined, moneySchema({ label: "İşveren maliyeti" }).optional()).transform((v) => v ?? null),
    costMode: z.preprocess(emptyToUndefined, z.enum(EMPLOYER_COST_MODES).default("STANDARD")),
    startDate: dateOnlySchema,
    endDate: z.preprocess(emptyToUndefined, dateOnlySchema.optional()).transform((v) => v ?? null),
    annualLeaveDays: intIn(0, 60, "Yıllık izin hakkı").default(14),
    usedLeaveDays: intIn(0, 365, "Kullanılan izin").default(0),
  })
  .superRefine((d, ctx) => {
    if (d.endDate && d.endDate < d.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "Çıkış tarihi işe girişten önce olamaz" });
  });
export type EmployeeInput = z.input<typeof employeeSchema>;

export const employeeUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  roleTitle: optionalText(120).optional(),
  department: optionalText(120).optional(),
  grossSalary: moneySchema({ label: "Brüt maaş" }).optional(),
  costMode: z.enum(EMPLOYER_COST_MODES).optional(),
  annualLeaveDays: intIn(0, 60, "Yıllık izin hakkı").optional(),
  isActive: z.boolean().optional(),
  endDate: z.preprocess(emptyToUndefined, dateOnlySchema.optional()),
});

export const salaryCalcSchema = z.object({
  grossSalary: moneySchema({ label: "Brüt maaş", allowZero: true }),
  employmentType: z.preprocess(emptyToUndefined, z.enum(EMPLOYMENT_TYPES).default("FULL_TIME")),
  costMode: z.preprocess(emptyToUndefined, z.enum(EMPLOYER_COST_MODES).default("STANDARD")),
});

export const leaveSchema = z
  .object({
    employeeId: z.string({ error: "Personel seçin" }).min(1, "Personel seçin").max(40),
    leaveType: z.preprocess(emptyToUndefined, z.enum(LEAVE_TYPES, { error: "İzin türü seçin" }).default("ANNUAL")),
    startDate: dateOnlySchema,
    endDate: dateOnlySchema,
    status: z.preprocess(emptyToUndefined, z.enum(LEAVE_STATUSES).default("APPROVED")),
    notes: optionalText(500),
  })
  .superRefine((d, ctx) => {
    if (d.endDate < d.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "Bitiş başlangıçtan önce olamaz" });
  });

export const leaveStatusSchema = z.object({ status: z.enum(["APPROVED", "REJECTED"], { error: "Durum APPROVED veya REJECTED olmalıdır" }) });

export const payrollPeriodSchema = z.object({
  period: z.preprocess(emptyToUndefined, z.string().refine(isPayrollPeriod, "Dönem YYYY-AA biçiminde olmalıdır").optional()),
});

/**
 * V3-4 · Ekip, izin & personel maliyet merkezi.
 *
 * Personel kartında aylık brüt, tahmini net ve işveren maliyeti tutulur (`lib/team/payroll`). "Bu ayın maaş
 * giderini oluştur" aktif personelin işveren maliyetlerini toplayıp "Personel & Maaş Giderleri" kategorisinde
 * tek bir dönem gideri yazar; `Expense(companyId, payrollPeriod)` benzersiz anahtarı mükerrer bordroyu
 * veritabanı düzeyinde engeller (eşzamanlı iki istekten biri 409 alır).
 */
import { Prisma, type Employee, type LeaveRequest } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { Decimal, toDecimal } from "@/lib/money";
import { monthEnd } from "@/lib/report-calc";
import { dateOnlyToDate, todayIstanbul } from "@/lib/validations/common";
import {
  employeeSchema,
  employeeUpdateSchema,
  leaveSchema,
  leaveStatusSchema,
  payrollPeriodSchema,
  salaryCalcSchema,
} from "@/lib/validations/team";
import {
  EMPLOYMENT_TYPE_LABEL,
  LEAVE_STATUS_LABEL,
  LEAVE_TYPE_LABEL,
  businessDaysBetween,
  employerCost,
  estimateNetSalary,
  isOnLeave,
  leaveBalanceError,
  payrollTotal,
  remainingLeave,
  type EmploymentType,
  type LeaveStatus,
  type LeaveType,
} from "@/lib/team/payroll";
import { authorize, parseOrThrow, type Actor } from "./context";

export const PAYROLL_CATEGORY_NAME = "Personel & Maaş Giderleri";

const iso = (d: Date) => d.toISOString().slice(0, 10);

export type LeaveDTO = {
  id: string;
  employeeId: string;
  employeeName: string;
  leaveType: LeaveType;
  leaveTypeLabel: string;
  startDate: string;
  endDate: string;
  days: number;
  status: LeaveStatus;
  statusLabel: string;
  notes: string | null;
  createdAt: string;
};

export type EmployeeDTO = {
  id: string;
  fullName: string;
  tckn: string | null;
  roleTitle: string | null;
  department: string | null;
  employmentType: EmploymentType;
  employmentTypeLabel: string;
  grossSalary: string;
  netSalary: string;
  employerCost: string;
  startDate: string;
  endDate: string | null;
  annualLeaveDays: number;
  usedLeaveDays: number;
  remainingLeaveDays: number;
  isActive: boolean;
  onLeaveToday: boolean;
  createdAt: string;
};

export type TeamSummary = {
  monthlyTeamCost: string;
  monthlyGross: string;
  activeCount: number;
  onLeaveCount: number;
  pendingLeaveCount: number;
  period: string;
  payroll: { expenseId: string; amount: string } | null;
};

function leaveDTO(l: LeaveRequest & { employee: { fullName: string } }): LeaveDTO {
  return {
    id: l.id,
    employeeId: l.employeeId,
    employeeName: l.employee.fullName,
    leaveType: l.leaveType,
    leaveTypeLabel: LEAVE_TYPE_LABEL[l.leaveType],
    startDate: iso(l.startDate),
    endDate: iso(l.endDate),
    days: l.days,
    status: l.status,
    statusLabel: LEAVE_STATUS_LABEL[l.status],
    notes: l.notes,
    createdAt: l.createdAt.toISOString(),
  };
}

function employeeDTO(e: Employee, leaves: LeaveDTO[], today: string): EmployeeDTO {
  return {
    id: e.id,
    fullName: e.fullName,
    tckn: e.tckn,
    roleTitle: e.roleTitle,
    department: e.department,
    employmentType: e.employmentType,
    employmentTypeLabel: EMPLOYMENT_TYPE_LABEL[e.employmentType],
    grossSalary: toDecimal(e.grossSalary).toFixed(2),
    netSalary: toDecimal(e.netSalary).toFixed(2),
    employerCost: toDecimal(e.employerCost).toFixed(2),
    startDate: iso(e.startDate),
    endDate: e.endDate ? iso(e.endDate) : null,
    annualLeaveDays: e.annualLeaveDays,
    usedLeaveDays: e.usedLeaveDays,
    remainingLeaveDays: remainingLeave(e),
    isActive: e.isActive,
    onLeaveToday: e.isActive && isOnLeave(leaves.filter((l) => l.employeeId === e.id), today),
    createdAt: e.createdAt.toISOString(),
  };
}

const leaveInclude = { employee: { select: { fullName: true } } } as const;

export async function listEmployees(actor: Actor): Promise<{ items: EmployeeDTO[]; leaves: LeaveDTO[]; summary: TeamSummary }> {
  await authorize(actor, "read");
  const today = todayIstanbul();
  const period = today.slice(0, 7);
  const [employees, leaveRows, payroll] = await Promise.all([
    prisma.employee.findMany({ where: { companyId: actor.companyId }, orderBy: [{ isActive: "desc" }, { fullName: "asc" }] }),
    prisma.leaveRequest.findMany({ where: { companyId: actor.companyId }, include: leaveInclude, orderBy: { startDate: "desc" }, take: 200 }),
    prisma.expense.findFirst({ where: { companyId: actor.companyId, payrollPeriod: period }, select: { id: true, netAmount: true } }),
  ]);
  const leaves = leaveRows.map(leaveDTO);
  const items = employees.map((e) => employeeDTO(e, leaves, today));
  const active = items.filter((e) => e.isActive);
  return {
    items,
    leaves,
    summary: {
      monthlyTeamCost: payrollTotal(active),
      monthlyGross: active.reduce((a, e) => a.plus(e.grossSalary), new Decimal(0)).toFixed(2),
      activeCount: active.length,
      onLeaveCount: active.filter((e) => e.onLeaveToday).length,
      pendingLeaveCount: leaves.filter((l) => l.status === "PENDING").length,
      period,
      payroll: payroll ? { expenseId: payroll.id, amount: toDecimal(payroll.netAmount).toFixed(2) } : null,
    },
  };
}

async function findOwned(actor: Actor, id: string) {
  const e = await prisma.employee.findFirst({ where: { id, companyId: actor.companyId } });
  if (!e) throw new ServiceError("NOT_FOUND", "Personel bulunamadı.");
  return e;
}

export async function getEmployee(actor: Actor, id: string): Promise<EmployeeDTO & { leaves: LeaveDTO[] }> {
  await authorize(actor, "read");
  const e = await findOwned(actor, id);
  const leaves = (
    await prisma.leaveRequest.findMany({ where: { companyId: actor.companyId, employeeId: e.id }, include: leaveInclude, orderBy: { startDate: "desc" } })
  ).map(leaveDTO);
  return { ...employeeDTO(e, leaves, todayIstanbul()), leaves };
}

/** Brüt → tahmini net + işveren maliyeti (form içi hesaplayıcı). */
export async function calculateSalary(actor: Actor, input: unknown) {
  await authorize(actor, "read");
  const d = parseOrThrow(salaryCalcSchema, input);
  return {
    ...estimateNetSalary(d.grossSalary, d.employmentType),
    employerCost: employerCost(d.grossSalary, d.employmentType, d.costMode),
    standardEmployerCost: employerCost(d.grossSalary, d.employmentType, "STANDARD"),
    incentiveEmployerCost: employerCost(d.grossSalary, d.employmentType, "INCENTIVE"),
    costMode: d.costMode,
    estimate: true,
  };
}

export async function createEmployee(actor: Actor, input: unknown): Promise<EmployeeDTO> {
  await authorize(actor, "write");
  const d = parseOrThrow(employeeSchema, input);
  if (d.usedLeaveDays > d.annualLeaveDays) {
    throw new ServiceError("VALIDATION", "Kullanılan izin, yıllık haktan fazla olamaz.", { usedLeaveDays: ["Yıllık haktan fazla"] });
  }
  const e = await prisma.employee.create({
    data: {
      companyId: actor.companyId,
      fullName: d.fullName,
      tckn: d.tckn,
      roleTitle: d.roleTitle,
      department: d.department,
      employmentType: d.employmentType,
      grossSalary: d.grossSalary,
      netSalary: d.netSalary ?? estimateNetSalary(d.grossSalary, d.employmentType).net,
      employerCost: d.employerCost ?? employerCost(d.grossSalary, d.employmentType, d.costMode),
      startDate: dateOnlyToDate(d.startDate),
      endDate: d.endDate ? dateOnlyToDate(d.endDate) : null,
      annualLeaveDays: d.annualLeaveDays,
      usedLeaveDays: d.usedLeaveDays,
      isActive: !d.endDate || d.endDate >= todayIstanbul(),
    },
  });
  return employeeDTO(e, [], todayIstanbul());
}

/** Kısmi güncelleme; brüt değişirse net ve işveren maliyeti yeniden tahmin edilir. */
export async function updateEmployee(actor: Actor, id: string, input: unknown): Promise<EmployeeDTO> {
  await authorize(actor, "write");
  const d = parseOrThrow(employeeUpdateSchema, input);
  const e = await findOwned(actor, id);
  const data: Prisma.EmployeeUpdateInput = {};
  if (d.fullName !== undefined) data.fullName = d.fullName;
  if (d.roleTitle !== undefined) data.roleTitle = d.roleTitle;
  if (d.department !== undefined) data.department = d.department;
  if (d.annualLeaveDays !== undefined) data.annualLeaveDays = d.annualLeaveDays;
  if (d.grossSalary !== undefined || d.costMode !== undefined) {
    const gross = d.grossSalary ?? toDecimal(e.grossSalary).toFixed(2);
    data.grossSalary = gross;
    data.netSalary = estimateNetSalary(gross, e.employmentType).net;
    data.employerCost = employerCost(gross, e.employmentType, d.costMode ?? "STANDARD");
  }
  if (d.isActive !== undefined) {
    data.isActive = d.isActive;
    data.endDate = d.isActive ? null : dateOnlyToDate(d.endDate ?? todayIstanbul());
  } else if (d.endDate !== undefined) {
    data.endDate = dateOnlyToDate(d.endDate);
  }
  const updated = await prisma.employee.update({ where: { id: e.id }, data });
  return employeeDTO(updated, [], todayIstanbul());
}

/** İşten çıkış: kayıt silinmez (geçmiş bordrolar korunur), pasife alınır. */
export async function deactivateEmployee(actor: Actor, id: string) {
  await authorize(actor, "write");
  const e = await findOwned(actor, id);
  await prisma.employee.update({ where: { id: e.id }, data: { isActive: false, endDate: e.endDate ?? dateOnlyToDate(todayIstanbul()) } });
  return { id: e.id, isActive: false };
}

// -----------------------------------------------------------------------------
// İzinler
// -----------------------------------------------------------------------------

type Tx = Prisma.TransactionClient;

/** Yıllık izin günlerini koşullu düşer: hak yetmezse hiçbir satır değişmez → 422. */
async function consumeAnnualLeave(tx: Tx, employeeId: string, days: number, e: Pick<Employee, "annualLeaveDays" | "usedLeaveDays">) {
  const n = await tx.$executeRaw`
    UPDATE "Employee" SET "usedLeaveDays" = "usedLeaveDays" + ${days}, "updatedAt" = NOW()
    WHERE "id" = ${employeeId} AND "usedLeaveDays" + ${days} <= "annualLeaveDays"`;
  if (n !== 1) {
    throw new ServiceError("VALIDATION", leaveBalanceError(e, "ANNUAL", days) ?? "Yıllık izin hakkı yetersiz.", { endDate: ["Yıllık izin hakkı yetersiz"] });
  }
}

export async function listLeaves(actor: Actor): Promise<LeaveDTO[]> {
  await authorize(actor, "read");
  return (
    await prisma.leaveRequest.findMany({ where: { companyId: actor.companyId }, include: leaveInclude, orderBy: { startDate: "desc" }, take: 500 })
  ).map(leaveDTO);
}

export async function createLeave(actor: Actor, input: unknown): Promise<LeaveDTO> {
  await authorize(actor, "write");
  const d = parseOrThrow(leaveSchema, input);
  const e = await prisma.employee.findFirst({ where: { id: d.employeeId, companyId: actor.companyId } });
  if (!e) throw new ServiceError("NOT_FOUND", "Personel bulunamadı.", { employeeId: ["Personel bulunamadı"] });
  const days = businessDaysBetween(d.startDate, d.endDate);
  const err = leaveBalanceError(e, d.leaveType, days);
  if (err && (days <= 0 || d.status !== "REJECTED")) throw new ServiceError("VALIDATION", err, { endDate: [err] });

  const leave = await prisma.$transaction(async (tx) => {
    if (d.status === "APPROVED" && d.leaveType === "ANNUAL") await consumeAnnualLeave(tx, e.id, days, e);
    return tx.leaveRequest.create({
      data: {
        companyId: actor.companyId,
        employeeId: e.id,
        leaveType: d.leaveType,
        startDate: dateOnlyToDate(d.startDate),
        endDate: dateOnlyToDate(d.endDate),
        days,
        status: d.status,
        notes: d.notes,
      },
      include: leaveInclude,
    });
  });
  return leaveDTO(leave);
}

/** Bekleyen izni onayla / reddet (yalnızca PENDING'den; eşzamanlı ikinci karar 409). */
export async function updateLeaveStatus(actor: Actor, id: string, input: unknown): Promise<LeaveDTO> {
  await authorize(actor, "write");
  const { status } = parseOrThrow(leaveStatusSchema, input);
  const l = await prisma.leaveRequest.findFirst({ where: { id, companyId: actor.companyId }, include: { employee: true } });
  if (!l) throw new ServiceError("NOT_FOUND", "İzin kaydı bulunamadı.");
  if (l.status !== "PENDING") throw new ServiceError("CONFLICT", `Bu izin zaten "${LEAVE_STATUS_LABEL[l.status]}".`);
  await prisma.$transaction(async (tx) => {
    const n = await tx.leaveRequest.updateMany({ where: { id: l.id, status: "PENDING" }, data: { status } });
    if (n.count !== 1) throw new ServiceError("CONFLICT", "İzin kaydı başka bir işlemle güncellendi.");
    if (status === "APPROVED" && l.leaveType === "ANNUAL") await consumeAnnualLeave(tx, l.employeeId, l.days, l.employee);
  });
  return leaveDTO((await prisma.leaveRequest.findUnique({ where: { id: l.id }, include: leaveInclude }))!);
}

/** İzin kaydını siler; onaylı yıllık izinse günler iade edilir. */
export async function deleteLeave(actor: Actor, id: string) {
  await authorize(actor, "write");
  const l = await prisma.leaveRequest.findFirst({ where: { id, companyId: actor.companyId } });
  if (!l) throw new ServiceError("NOT_FOUND", "İzin kaydı bulunamadı.");
  await prisma.$transaction(async (tx) => {
    await tx.leaveRequest.delete({ where: { id: l.id } });
    if (l.status === "APPROVED" && l.leaveType === "ANNUAL") {
      await tx.$executeRaw`UPDATE "Employee" SET "usedLeaveDays" = GREATEST("usedLeaveDays" - ${l.days}, 0), "updatedAt" = NOW() WHERE "id" = ${l.employeeId}`;
    }
  });
  return { id: l.id, deleted: true };
}

// -----------------------------------------------------------------------------
// Toplu maaş gideri
// -----------------------------------------------------------------------------

export type PayrollExpenseResult = {
  expenseId: string;
  period: string;
  amount: string;
  employeeCount: number;
  categoryId: string;
  categoryCreated: boolean;
};

/**
 * Dönemin (varsayılan: bu ay) bordro gideri: aktif personelin aylık işveren maliyeti toplamı,
 * KDV'siz, ödenmemiş gider olarak dönem sonu tarihiyle yazılır. Aynı dönem ikinci kez → 409.
 */
export async function generatePayrollExpense(actor: Actor, input: unknown = {}): Promise<PayrollExpenseResult> {
  await authorize(actor, "write");
  const { period: p } = parseOrThrow(payrollPeriodSchema, input ?? {});
  const period = p ?? todayIstanbul().slice(0, 7);

  const existing = await prisma.expense.findFirst({ where: { companyId: actor.companyId, payrollPeriod: period }, select: { id: true } });
  if (existing) throw new ServiceError("CONFLICT", `${period} dönemi maaş gideri zaten oluşturulmuş.`, { period: ["Bu dönem için bordro gideri var"] });

  const end = monthEnd(period);
  const employees = await prisma.employee.findMany({
    where: {
      companyId: actor.companyId,
      isActive: true,
      startDate: { lte: dateOnlyToDate(end) },
    },
    select: { employerCost: true },
  });
  const total = toDecimal(payrollTotal(employees.map((e) => ({ employerCost: e.employerCost.toString(), isActive: true }))));
  if (employees.length === 0 || total.lte(0)) {
    throw new ServiceError("VALIDATION", "Bu dönemde aktif personel yok; maaş gideri oluşturulamadı.");
  }

  const before = await prisma.expenseCategory.findUnique({
    where: { companyId_name: { companyId: actor.companyId, name: PAYROLL_CATEGORY_NAME } },
    select: { id: true },
  });
  const category =
    before ??
    (await prisma.expenseCategory.upsert({
      where: { companyId_name: { companyId: actor.companyId, name: PAYROLL_CATEGORY_NAME } },
      create: { companyId: actor.companyId, name: PAYROLL_CATEGORY_NAME },
      update: {},
      select: { id: true },
    }));

  const amount = total.toFixed(2);
  try {
    const expense = await prisma.expense.create({
      data: {
        companyId: actor.companyId,
        categoryId: category.id,
        status: "ODENMEDI",
        expenseDate: dateOnlyToDate(end),
        dueDate: dateOnlyToDate(end),
        description: `${period} dönemi personel maaş gideri (${employees.length} personel, işveren maliyeti)`,
        currency: "TRY",
        exchangeRate: "1",
        netAmount: amount,
        vatRate: "0",
        vatAmount: "0",
        totalAmount: amount,
        payableAmount: amount,
        payrollPeriod: period,
      },
      select: { id: true },
    });
    return { expenseId: expense.id, period, amount, employeeCount: employees.length, categoryId: category.id, categoryCreated: !before };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new ServiceError("CONFLICT", `${period} dönemi maaş gideri zaten oluşturulmuş.`, { period: ["Bu dönem için bordro gideri var"] });
    }
    throw e;
  }
}

/** Simülatör ve YERNEX AI için: aktif ekip maliyeti (yetki kontrolü çağıranda). */
export async function getTeamCost(companyId: string) {
  const rows = await prisma.employee.findMany({ where: { companyId, isActive: true }, select: { employerCost: true } });
  const total = rows.reduce((a, r) => a.plus(r.employerCost.toString()), new Decimal(0));
  return { monthlyTeamCost: total.toFixed(2), activeCount: rows.length, avgCost: rows.length ? total.div(rows.length).toFixed(2) : null };
}

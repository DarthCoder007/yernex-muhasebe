"use server";

import { getActor } from "@/lib/active-company";
import { toFormState, type FormState } from "@/lib/form-state";
import {
  createEmployee,
  createLeave,
  deactivateEmployee,
  deleteLeave,
  generatePayrollExpense,
  updateLeaveStatus,
} from "@/services/team.service";

export async function createEmployeeAction(payload: unknown): Promise<FormState> {
  const actor = await getActor();
  try {
    const e = await createEmployee(actor, payload);
    return { success: true, id: e.id };
  } catch (err) {
    return toFormState(err);
  }
}

export async function deactivateEmployeeAction(id: string): Promise<FormState> {
  const actor = await getActor();
  try {
    await deactivateEmployee(actor, id);
    return { success: true, id };
  } catch (err) {
    return toFormState(err);
  }
}

export async function createLeaveAction(payload: unknown): Promise<FormState> {
  const actor = await getActor();
  try {
    const l = await createLeave(actor, payload);
    return { success: true, id: l.id };
  } catch (err) {
    return toFormState(err);
  }
}

export async function setLeaveStatusAction(id: string, status: "APPROVED" | "REJECTED"): Promise<FormState> {
  const actor = await getActor();
  try {
    await updateLeaveStatus(actor, id, { status });
    return { success: true, id };
  } catch (err) {
    return toFormState(err);
  }
}

export async function deleteLeaveAction(id: string): Promise<FormState> {
  const actor = await getActor();
  try {
    await deleteLeave(actor, id);
    return { success: true };
  } catch (err) {
    return toFormState(err);
  }
}

export async function generatePayrollAction(): Promise<FormState & { amount?: string; period?: string }> {
  const actor = await getActor();
  try {
    const r = await generatePayrollExpense(actor, {});
    return { success: true, id: r.expenseId, amount: r.amount, period: r.period };
  } catch (err) {
    return toFormState(err);
  }
}

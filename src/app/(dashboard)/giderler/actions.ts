"use server";

import { getActor } from "@/lib/active-company";
import { toFormState, type FormState } from "@/lib/form-state";
import { addExpensePayment, createExpense, deleteExpense } from "@/services/expense.service";

export async function createExpenseAction(_: FormState, formData: FormData): Promise<FormState> {
  const actor = await getActor();
  const file = formData.get("receipt");
  const receipt = file instanceof File && file.size > 0 ? file : null;
  const input = Object.fromEntries([...formData.entries()].filter(([k, v]) => k !== "receipt" && typeof v === "string"));
  try {
    const expense = await createExpense(actor, input, receipt);
    return { success: true, id: expense.id };
  } catch (err) {
    return toFormState(err, formData);
  }
}

export async function addExpensePaymentAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const actor = await getActor();
  try {
    const res = await addExpensePayment(actor, id, Object.fromEntries(formData));
    return { success: true, id: res.transaction.id };
  } catch (err) {
    return toFormState(err, formData);
  }
}

export async function deleteExpenseAction(id: string): Promise<FormState> {
  const actor = await getActor();
  try {
    await deleteExpense(actor, id);
    return { success: true };
  } catch (err) {
    return toFormState(err);
  }
}

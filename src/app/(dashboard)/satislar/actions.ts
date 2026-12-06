"use server";

import { getActor } from "@/lib/active-company";
import { toFormState, type FormState } from "@/lib/form-state";
import {
  addInvoicePayment,
  createInvoice,
  deleteInvoice,
  updateInvoiceStatus,
} from "@/services/invoice.service";
import {
  createRecurringInvoice,
  deleteRecurringInvoice,
  generateRecurringInvoiceNow,
  setRecurringInvoiceActive,
} from "@/services/recurring-invoice.service";

/** Fatura formu iç içe satırlar içerdiği için FormData yerine JSON gövde ile çağrılır. */
export async function createInvoiceAction(payload: unknown, approve: boolean): Promise<FormState & { warning?: string }> {
  const actor = await getActor();
  let id: string;
  try {
    id = (await createInvoice(actor, payload)).id;
  } catch (err) {
    return toFormState(err);
  }
  if (approve) {
    try {
      await updateInvoiceStatus(actor, id, { status: "ONAYLANDI" });
    } catch (err) {
      return { success: true, id, warning: `Taslak kaydedildi ancak onaylanamadı: ${toFormState(err).error}` };
    }
  }
  return { success: true, id };
}

export async function updateInvoiceStatusAction(id: string, status: "ONAYLANDI" | "IPTAL"): Promise<FormState> {
  const actor = await getActor();
  try {
    await updateInvoiceStatus(actor, id, { status });
    return { success: true, id };
  } catch (err) {
    return toFormState(err);
  }
}

export async function deleteInvoiceAction(id: string): Promise<FormState> {
  const actor = await getActor();
  try {
    await deleteInvoice(actor, id);
    return { success: true };
  } catch (err) {
    return toFormState(err);
  }
}

export async function addInvoicePaymentAction(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const actor = await getActor();
  try {
    const res = await addInvoicePayment(actor, id, Object.fromEntries(formData));
    return { success: true, id: res.transaction.id };
  } catch (err) {
    return toFormState(err, formData);
  }
}

// -----------------------------------------------------------------------------
// Tekrarlayan faturalar (V2.1-B3)
// -----------------------------------------------------------------------------

/** Şablon formu da iç içe kalemler içerdiği için JSON gövde ile çağrılır. */
export async function createRecurringInvoiceAction(payload: unknown): Promise<FormState> {
  const actor = await getActor();
  try {
    const r = await createRecurringInvoice(actor, payload);
    return { success: true, id: r.id };
  } catch (err) {
    return toFormState(err);
  }
}

export async function generateRecurringInvoiceAction(id: string): Promise<FormState & { count?: number; warning?: string }> {
  const actor = await getActor();
  try {
    const r = await generateRecurringInvoiceNow(actor, id);
    const last = r.generated.at(-1);
    return {
      success: true,
      id: last?.invoiceId,
      count: r.generated.length,
      warning: [...r.generated.flatMap((g) => (g.warning ? [g.warning] : [])), ...r.errors.map((e) => e.message)][0],
    };
  } catch (err) {
    return toFormState(err);
  }
}

export async function setRecurringInvoiceActiveAction(id: string, active: boolean): Promise<FormState> {
  const actor = await getActor();
  try {
    await setRecurringInvoiceActive(actor, id, active);
    return { success: true, id };
  } catch (err) {
    return toFormState(err);
  }
}

export async function deleteRecurringInvoiceAction(id: string): Promise<FormState> {
  const actor = await getActor();
  try {
    await deleteRecurringInvoice(actor, id);
    return { success: true };
  } catch (err) {
    return toFormState(err);
  }
}

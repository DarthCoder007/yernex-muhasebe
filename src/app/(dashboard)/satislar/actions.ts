"use server";

import { getActor } from "@/lib/active-company";
import { toFormState, type FormState } from "@/lib/form-state";
import {
  addInvoicePayment,
  createInvoice,
  deleteInvoice,
  updateInvoiceStatus,
} from "@/services/invoice.service";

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

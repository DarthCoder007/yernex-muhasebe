"use server";

import { getActor } from "@/lib/active-company";
import { toFormState, type FormState } from "@/lib/form-state";
import { convertProposalToInvoice, createProposal, deleteProposal, updateProposalStatus } from "@/services/proposal.service";

/** Teklif formu iç içe kalemler içerdiği için JSON gövde ile çağrılır. */
export async function createProposalAction(payload: unknown): Promise<FormState> {
  const actor = await getActor();
  try {
    const p = await createProposal(actor, payload);
    return { success: true, id: p.id };
  } catch (err) {
    return toFormState(err);
  }
}

export async function setProposalStatusAction(id: string, status: "SENT" | "ACCEPTED" | "REJECTED"): Promise<FormState> {
  const actor = await getActor();
  try {
    await updateProposalStatus(actor, id, { status });
    return { success: true, id };
  } catch (err) {
    return toFormState(err);
  }
}

export async function convertProposalAction(id: string): Promise<FormState> {
  const actor = await getActor();
  try {
    const r = await convertProposalToInvoice(actor, id);
    return { success: true, id: r.invoiceId };
  } catch (err) {
    return toFormState(err);
  }
}

export async function deleteProposalAction(id: string): Promise<FormState> {
  const actor = await getActor();
  try {
    await deleteProposal(actor, id);
    return { success: true };
  } catch (err) {
    return toFormState(err);
  }
}

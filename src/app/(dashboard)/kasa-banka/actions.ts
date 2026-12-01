"use server";

import { getActor } from "@/lib/active-company";
import { toFormState, type FormState } from "@/lib/form-state";
import { createAccount } from "@/services/account.service";
import { createTransfer } from "@/services/transaction.service";

export async function createAccountAction(_: FormState, formData: FormData): Promise<FormState> {
  const actor = await getActor();
  const input = Object.fromEntries(formData) as Record<string, string>;
  // Formda kredi kartı için "güncel kart borcu" pozitif girilir; hesapta borç negatif bakiyedir.
  const ob = (input.openingBalance ?? "").trim();
  if (input.type === "KREDI_KARTI" && ob && !ob.startsWith("-")) input.openingBalance = `-${ob}`;
  try {
    const account = await createAccount(actor, input);
    return { success: true, id: account.id };
  } catch (err) {
    return toFormState(err, formData);
  }
}

export async function transferAction(_: FormState, formData: FormData): Promise<FormState> {
  const actor = await getActor();
  try {
    const tx = await createTransfer(actor, Object.fromEntries(formData));
    return { success: true, id: tx.id };
  } catch (err) {
    return toFormState(err, formData);
  }
}

"use server";

import { getActor } from "@/lib/active-company";
import { toFormState, type FormState } from "@/lib/form-state";
import { setTaxObligationStatus } from "@/services/tax-calendar.service";

export async function setTaxStatusAction(key: string, done: boolean): Promise<FormState> {
  const actor = await getActor();
  try {
    await setTaxObligationStatus(actor, { key, done });
    return { success: true };
  } catch (err) {
    return toFormState(err);
  }
}

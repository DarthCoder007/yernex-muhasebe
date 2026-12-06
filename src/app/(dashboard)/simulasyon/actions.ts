"use server";

import { getActor } from "@/lib/active-company";
import { toFormState, type FormState } from "@/lib/form-state";
import { createGoal, deleteGoal } from "@/services/simulation.service";

export async function createGoalAction(payload: unknown): Promise<FormState> {
  const actor = await getActor();
  try {
    const g = await createGoal(actor, payload);
    return { success: true, id: g.id };
  } catch (err) {
    return toFormState(err);
  }
}

export async function deleteGoalAction(id: string): Promise<FormState> {
  const actor = await getActor();
  try {
    await deleteGoal(actor, id);
    return { success: true };
  } catch (err) {
    return toFormState(err);
  }
}

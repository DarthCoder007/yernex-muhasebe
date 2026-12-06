"use server";

import { getActor } from "@/lib/active-company";
import { toFormState, type FormState } from "@/lib/form-state";
import { createMarketAnalysis } from "@/services/market-analysis.service";

/** Analizi üretir; başarıda id döner, istemci ?id= ile sonuca gider. */
export async function createMarketAnalysisAction(formData: FormData): Promise<FormState> {
  const actor = await getActor();
  try {
    const analysis = await createMarketAnalysis(actor, Object.fromEntries(formData));
    return { success: true, id: analysis.id };
  } catch (err) {
    return toFormState(err, formData);
  }
}

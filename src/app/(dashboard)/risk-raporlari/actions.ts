"use server";

import { getActor } from "@/lib/active-company";
import { toFormState, type FormState } from "@/lib/form-state";
import { generateRiskReport } from "@/services/risk-report.service";

export async function generateRiskReportAction(periodType: "WEEKLY" | "MONTHLY"): Promise<FormState> {
  const actor = await getActor();
  try {
    const report = await generateRiskReport(actor, { periodType });
    return { success: true, id: report.id };
  } catch (err) {
    return toFormState(err);
  }
}

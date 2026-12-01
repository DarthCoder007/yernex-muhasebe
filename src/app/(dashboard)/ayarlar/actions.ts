"use server";

import { revalidatePath } from "next/cache";
import { getActor } from "@/lib/active-company";
import { toFormState, type FormState } from "@/lib/form-state";
import { updateCompany } from "@/services/company.service";

export async function updateCompanyAction(_: FormState, formData: FormData): Promise<FormState> {
  const actor = await getActor();
  try {
    const c = await updateCompany(actor, Object.fromEntries(formData));
    revalidatePath("/", "layout");
    return { success: true, id: c.id };
  } catch (err) {
    return toFormState(err, formData);
  }
}

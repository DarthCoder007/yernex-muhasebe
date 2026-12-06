"use server";

import { redirect } from "next/navigation";
import { requireUser, setActiveCompanyCookie } from "@/lib/auth/session";
import { TAX_NUMBER_TAKEN_MESSAGE, createCompanyForUser, isCompanyTaxNumberTaken } from "@/services/company.service";
import { toFormState, type FormState } from "@/lib/form-state";

export async function createCompanyAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const company = await createCompanyForUser(user.id, Object.fromEntries(formData));
    await setActiveCompanyCookie(company.id);
  } catch (err) {
    return toFormState(err, formData);
  }
  redirect("/");
}

/** Sihirbaz 2. adım: "Devam"a basılınca VKN/TCKN çakışmasını erkenden bildirir. */
export async function checkTaxNumberAction(taxNumber: string): Promise<{ taken: boolean; message?: string }> {
  await requireUser();
  const taken = await isCompanyTaxNumberTaken(String(taxNumber ?? "").trim());
  return taken ? { taken, message: TAX_NUMBER_TAKEN_MESSAGE } : { taken };
}

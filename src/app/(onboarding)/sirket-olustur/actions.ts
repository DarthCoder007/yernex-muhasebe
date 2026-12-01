"use server";

import { redirect } from "next/navigation";
import { requireUser, setActiveCompanyCookie } from "@/lib/auth/session";
import { createCompanyForUser } from "@/services/company.service";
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

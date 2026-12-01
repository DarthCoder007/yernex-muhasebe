"use server";

import { revalidatePath } from "next/cache";
import { requireUser, setActiveCompanyCookie } from "@/lib/auth/session";
import { assertMembership } from "@/services/company.service";

export async function switchCompanyAction(companyId: string) {
  const user = await requireUser();
  await assertMembership(user.id, companyId);
  await setActiveCompanyCookie(companyId);
  revalidatePath("/", "layout");
}

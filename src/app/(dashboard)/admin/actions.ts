"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { toFormState, type FormState } from "@/lib/form-state";
import { resetUserPassword, updateAdminUser } from "@/services/admin.service";

export async function setUserFlagsAction(targetId: string, flags: { isActive?: boolean; isSuperAdmin?: boolean }): Promise<FormState> {
  const user = await requireUser();
  try {
    await updateAdminUser(user.id, targetId, flags);
    revalidatePath("/admin");
    return { success: true };
  } catch (err) {
    return toFormState(err);
  }
}

/** Geçici şifre yalnızca bu yanıtta bir kez döner. */
export async function resetPasswordAction(targetId: string): Promise<FormState & { tempPassword?: string; email?: string }> {
  const user = await requireUser();
  try {
    const r = await resetUserPassword(user.id, targetId);
    revalidatePath("/admin");
    return { success: true, tempPassword: r.tempPassword, email: r.email };
  } catch (err) {
    return toFormState(err);
  }
}

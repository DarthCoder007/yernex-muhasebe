"use server";

import { redirect } from "next/navigation";
import { endSession, startSession } from "@/lib/auth/session";
import { authenticateUser, changePassword, registerUser } from "@/services/auth.service";
import { requireUser } from "@/lib/auth/session";
import { toFormState, type FormState } from "@/lib/form-state";

/** Açık yönlendirmeyi önlemek için yalnızca site içi göreli yolları kabul eder. */
function safeNext(value: FormDataEntryValue | null) {
  const v = typeof value === "string" ? value : "";
  return v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : "/";
}

export async function loginAction(_: FormState, formData: FormData): Promise<FormState> {
  try {
    const session = await authenticateUser(Object.fromEntries(formData));
    await startSession(session);
  } catch (err) {
    return toFormState(err, formData);
  }
  redirect(safeNext(formData.get("next")));
}

export async function registerAction(_: FormState, formData: FormData): Promise<FormState> {
  try {
    const session = await registerUser(Object.fromEntries(formData));
    await startSession(session);
  } catch (err) {
    return toFormState(err, formData);
  }
  // Yeni kullanıcının şirketi olmadığından dashboard layout'u sihirbaza yönlendirir.
  redirect("/sirket-olustur");
}

export async function changePasswordAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    // Yeni oturum token'ı passwordChangedAt'ten sonra imzalanır; eski oturumlar düşer.
    await startSession(await changePassword(user.id, Object.fromEntries(formData)));
  } catch (err) {
    return toFormState(err, formData);
  }
  redirect("/");
}

export async function logoutAction() {
  await endSession();
  redirect("/giris");
}

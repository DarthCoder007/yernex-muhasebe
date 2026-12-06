"use server";

import { redirect } from "next/navigation";
import { endSession, startSession } from "@/lib/auth/session";
import { authenticateUser, changePassword, registerUser } from "@/services/auth.service";
import { requireUser } from "@/lib/auth/session";
import { toFormState, type FormState } from "@/lib/form-state";
import { DEMO_EMAIL, DEMO_PASSWORD, isDemoLock } from "@/lib/demo";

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

/** Demo kilidinde "Örnek Şirket Hesabıyla Hızlı Giriş": demo hesabıyla oturum açar. */
export async function demoLoginAction(): Promise<FormState> {
  if (!isDemoLock()) return { error: "Hızlı giriş yalnızca demo sürümünde kullanılabilir." };
  try {
    await startSession(await authenticateUser({ email: DEMO_EMAIL, password: DEMO_PASSWORD }));
  } catch (err) {
    return toFormState(err);
  }
  redirect("/");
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

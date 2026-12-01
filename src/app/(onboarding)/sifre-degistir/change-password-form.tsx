"use client";

import { useActionState } from "react";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { changePasswordAction } from "@/app/(auth)/actions";

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState(changePasswordAction, {});
  const fe = state.fieldErrors;
  return (
    <form action={action} className="grid gap-4 rounded-xl border bg-card p-6" noValidate>
      <FormAlert message={state.error} />
      <Field label="Mevcut / geçici şifre" htmlFor="currentPassword" error={fe?.currentPassword?.[0]}>
        <Input id="currentPassword" name="currentPassword" type="password" autoComplete="current-password" className="h-10" />
      </Field>
      <Field label="Yeni şifre" htmlFor="password" error={fe?.password?.[0]} hint="En az 8 karakter, harf ve rakam içermeli">
        <Input id="password" name="password" type="password" autoComplete="new-password" className="h-10" />
      </Field>
      <Field label="Yeni şifre (tekrar)" htmlFor="passwordConfirm" error={fe?.passwordConfirm?.[0]}>
        <Input id="passwordConfirm" name="passwordConfirm" type="password" autoComplete="new-password" className="h-10" />
      </Field>
      <Button type="submit" className="mt-2 h-10" disabled={pending}>
        {pending && <Loader2Icon className="animate-spin" />}
        Şifreyi Kaydet
      </Button>
    </form>
  );
}

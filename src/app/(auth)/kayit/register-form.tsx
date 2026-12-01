"use client";

import { useActionState } from "react";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { registerAction } from "../actions";

export function RegisterForm() {
  const [state, action, pending] = useActionState(registerAction, {});
  const fe = state.fieldErrors;

  return (
    <form action={action} className="grid gap-4" noValidate>
      <FormAlert message={state.error} />
      <Field label="Ad Soyad" htmlFor="name" error={fe?.name?.[0]}>
        <Input
          id="name"
          name="name"
          autoComplete="name"
          defaultValue={state.values?.name}
          aria-invalid={!!fe?.name}
          className="h-10"
          required
        />
      </Field>
      <Field label="E-posta" htmlFor="email" error={fe?.email?.[0]}>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="ornek@sirket.com"
          defaultValue={state.values?.email}
          aria-invalid={!!fe?.email}
          className="h-10"
          required
        />
      </Field>
      <Field
        label="Şifre"
        htmlFor="password"
        error={fe?.password?.[0]}
        hint="En az 8 karakter; en az bir harf ve bir rakam."
      >
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          aria-invalid={!!fe?.password}
          className="h-10"
          required
        />
      </Field>
      <Field label="Şifre (tekrar)" htmlFor="passwordConfirm" error={fe?.passwordConfirm?.[0]}>
        <Input
          id="passwordConfirm"
          name="passwordConfirm"
          type="password"
          autoComplete="new-password"
          aria-invalid={!!fe?.passwordConfirm}
          className="h-10"
          required
        />
      </Field>
      <Button type="submit" size="lg" className="mt-2 h-10" disabled={pending}>
        {pending && <Loader2Icon className="animate-spin" />}
        Hesap Oluştur
      </Button>
    </form>
  );
}

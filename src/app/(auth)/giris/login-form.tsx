"use client";

import { useActionState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { loginAction } from "../actions";

export function LoginForm() {
  const params = useSearchParams();
  const next = params.get("next");
  const ended = params.has("oturum");
  const [state, action, pending] = useActionState(loginAction, {});
  const fe = state.fieldErrors;

  return (
    <form action={action} className="grid gap-4" noValidate>
      {next && <input type="hidden" name="next" value={next} />}
      <FormAlert
        message={
          state.error ??
          (ended ? "Oturumunuz sonlandırıldı (hesap durumu veya şifre değişti). Lütfen tekrar giriş yapın." : undefined)
        }
      />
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
      <Field label="Şifre" htmlFor="password" error={fe?.password?.[0]}>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          aria-invalid={!!fe?.password}
          className="h-10"
          required
        />
      </Field>
      <Button type="submit" size="lg" className="mt-2 h-10" disabled={pending}>
        {pending && <Loader2Icon className="animate-spin" />}
        Giriş Yap
      </Button>
    </form>
  );
}

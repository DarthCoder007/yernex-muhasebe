"use client";

import { useActionState } from "react";
import { Loader2Icon, SparklesIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/forms/form-alert";
import { demoLoginAction } from "../actions";

/** Demo sürümü: tek tıkla örnek şirket hesabıyla giriş. */
export function DemoLoginButton({ email, company }: { email: string; company: string }) {
  const [state, action, pending] = useActionState(demoLoginAction, {});
  return (
    <form action={action} className="grid gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4" data-testid="demo-login">
      <div className="space-y-1">
        <p className="text-sm font-semibold">Demo sürümü</p>
        <p className="text-xs text-muted-foreground">
          {company} örnek verileriyle tüm modülleri inceleyin. Hesap: <span className="font-mono">{email}</span>
        </p>
      </div>
      <FormAlert message={state.error} />
      <Button type="submit" size="lg" className="h-11 w-full" disabled={pending}>
        {pending ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
        Örnek Şirket Hesabıyla Hızlı Giriş Yap
      </Button>
    </form>
  );
}

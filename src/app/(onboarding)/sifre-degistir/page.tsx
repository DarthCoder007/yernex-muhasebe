import type { Metadata } from "next";
import { Suspense } from "react";
import { KeyRoundIcon } from "lucide-react";
import { BrandLogo } from "@/components/brand";
import { requireUser } from "@/lib/auth/session";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "Şifre Değiştir" };

export default function ChangePasswordPage() {
  return (
    <div className="min-h-screen bg-muted/40">
      <header className="flex h-16 items-center border-b bg-background px-8">
        <BrandLogo />
      </header>
      <main className="mx-auto max-w-md px-6 py-12">
        <div className="mb-8 space-y-2">
          <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
            <KeyRoundIcon className="size-5" />
          </span>
          <h1 className="text-2xl font-semibold tracking-tight">Şifrenizi değiştirin</h1>
          <Suspense fallback={<p className="h-5 w-64 animate-pulse rounded bg-muted" />}>
            <Reason />
          </Suspense>
        </div>
        <ChangePasswordForm />
      </main>
    </div>
  );
}

async function Reason() {
  const user = await requireUser();
  return (
    <p className="text-sm text-muted-foreground">
      {user.mustChangePassword
        ? "Hesabınız için geçici bir şifre oluşturuldu. Devam etmeden önce kendinize ait yeni bir şifre belirleyin."
        : "Yeni şifreniz diğer cihazlardaki oturumları sonlandırır."}
    </p>
  );
}

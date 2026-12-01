import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Giriş Yap" };

export default function LoginPage() {
  return (
    <div className="space-y-8">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight">YERNEX’e tekrar hoş geldiniz</h1>
        <p className="text-sm text-muted-foreground">Hesabınıza giriş yapın ve finanslarınızı yönetmeye devam edin.</p>
      </div>
      {/* LoginForm ?next= parametresini okur; Cache Components için Suspense gerekir. */}
      <Suspense fallback={<div className="h-56 animate-pulse rounded-lg bg-muted/50" />}>
        <LoginForm />
      </Suspense>
      <p className="text-center text-sm text-muted-foreground">
        Hesabınız yok mu?{" "}
        <Link href="/kayit" className="font-medium text-foreground underline-offset-4 hover:underline">
          Ücretsiz kayıt olun
        </Link>
      </p>
    </div>
  );
}

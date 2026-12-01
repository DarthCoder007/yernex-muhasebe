import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, cache } from "react";
import { BrandLogo } from "@/components/brand";
import { requireUser } from "@/lib/auth/session";
import { listUserCompanies } from "@/services/company.service";
import { CompanyWizard } from "./company-wizard";

export const metadata: Metadata = { title: "Yeni Şirket Oluştur" };

export default function CreateCompanyPage() {
  return (
    <div className="min-h-screen bg-muted/40">
      <header className="flex h-16 items-center justify-between border-b bg-background px-8">
        <BrandLogo />
        <Suspense>
          <BackLink />
        </Suspense>
      </header>
      <main className="mx-auto max-w-2xl px-6 py-12">
        <div className="mb-8 space-y-1.5">
          <Suspense fallback={<div className="h-8 w-72 animate-pulse rounded bg-muted" />}>
            <Greeting />
          </Suspense>
          <p className="text-sm text-muted-foreground">
            Faturalarınızda ve beyan raporlarınızda kullanılacak şirket bilgilerini tanımlayın. Bu bilgileri daha sonra
            Ayarlar&apos;dan değiştirebilirsiniz.
          </p>
        </div>
        <CompanyWizard />
      </main>
    </div>
  );
}

const getOnboardingContext = cache(async () => {
  const user = await requireUser();
  const hasCompany = (await listUserCompanies(user.id)).length > 0;
  return { user, hasCompany };
});

async function Greeting() {
  const { user, hasCompany } = await getOnboardingContext();
  return (
    <h1 className="text-2xl font-semibold tracking-tight">
      {hasCompany ? "Yeni şirket ekleyin" : `Hoş geldiniz, ${user.name.split(" ")[0]}`}
    </h1>
  );
}

async function BackLink() {
  const { hasCompany } = await getOnboardingContext();
  if (!hasCompany) return null;
  return (
    <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">
      Vazgeç ve panele dön
    </Link>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, cache } from "react";
import { ArrowLeftIcon } from "lucide-react";
import { BrandLogo } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { SwitchAccountButton } from "@/components/layout/switch-account-button";
import { requireUser } from "@/lib/auth/session";
import { listUserCompanies } from "@/services/company.service";
import { CompanyWizard } from "./company-wizard";

export const metadata: Metadata = { title: "Yeni Şirket Oluştur" };

export default function CreateCompanyPage() {
  return (
    <div className="min-h-screen bg-muted/40">
      <header className="flex min-h-16 flex-wrap items-center justify-between gap-3 border-b bg-background px-4 py-3 sm:px-8">
        <BrandLogo />
        <nav aria-label="Hesap" className="flex flex-wrap items-center gap-2">
          <Suspense>
            <BackToPanel />
          </Suspense>
          <SwitchAccountButton />
        </nav>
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

        {/* Alt gezinme: yanlış hesapla girildiyse ya da kurulumdan vazgeçildiyse çıkış yolu. */}
        <footer className="mt-8 flex flex-col gap-3 rounded-xl border bg-background p-4 sm:flex-row sm:items-center sm:justify-between">
          <Suspense fallback={<p className="h-5 w-56 animate-pulse rounded bg-muted" />}>
            <SignedInAs />
          </Suspense>
          <div className="flex flex-wrap gap-2">
            <Suspense>
              <BackToPanel />
            </Suspense>
            <SwitchAccountButton variant="ghost" />
          </div>
        </footer>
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

async function SignedInAs() {
  const { user } = await getOnboardingContext();
  return (
    <p className="text-sm text-muted-foreground">
      <span className="font-medium text-foreground">{user.email}</span> olarak giriş yaptınız. Yanlış hesapta mısınız?
    </p>
  );
}

/** Kullanıcının üyesi olduğu en az bir şirket varsa panele dönüş açıktır. */
async function BackToPanel() {
  const { hasCompany } = await getOnboardingContext();
  if (!hasCompany) return null;
  return (
    <Button variant="ghost" render={<Link href="/" />}>
      <ArrowLeftIcon /> Panele Dön
    </Button>
  );
}

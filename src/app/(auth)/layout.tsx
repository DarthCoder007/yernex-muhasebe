import { BrandMark } from "@/components/brand";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-primary p-12 text-primary-foreground lg:flex">
        <BrandMark className="text-primary-foreground" />
        <div className="max-w-md space-y-4">
          <h2 className="text-3xl font-semibold leading-tight tracking-tight">
            Faturadan nakit akışına, işletmenizin tüm ön muhasebesi tek yerde.
          </h2>
          <p className="text-primary-foreground/70">
            e-Fatura / e-Arşiv, cari hesaplar, KDV · stopaj · tevkifat hesaplamaları ve mali müşavirinizle paylaşılabilir
            raporlar.
          </p>
        </div>
        <p className="text-xs text-primary-foreground/50">Startup ve KOBİ&apos;ler için ön muhasebe</p>
      </aside>
      <main className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}

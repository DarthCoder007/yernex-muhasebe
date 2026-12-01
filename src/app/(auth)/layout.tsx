import { BRAND, BrandLogo } from "@/components/brand";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-zinc-950 p-12 text-white lg:flex">
        {/* Dekoratif degrade ışıklar */}
        <div aria-hidden className="pointer-events-none absolute -top-32 -left-24 size-[28rem] rounded-full bg-violet-600/30 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -right-24 -bottom-40 size-[30rem] rounded-full bg-indigo-500/25 blur-3xl" />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(to_right,white_1px,transparent_1px),linear-gradient(to_bottom,white_1px,transparent_1px)] [background-size:44px_44px]"
        />

        <BrandLogo size="lg" className="relative" />
        <div className="relative max-w-md space-y-5">
          <h2 className="text-3xl leading-tight font-semibold tracking-tight">
            Faturadan nakit akışına, işletmenizin tüm ön muhasebesi tek yerde.
          </h2>
          <p className="text-white/65">
            e-Fatura / e-Arşiv, cari hesaplar, KDV · stopaj · tevkifat hesaplamaları, mali müşavir raporları ve size Türkçe
            yanıt veren <span className="font-medium text-white">YERNEX AI</span> finans asistanı.
          </p>
          <div className="flex flex-wrap gap-2 text-xs text-white/70">
            {["Ctrl K ile YERNEX AI", "Canlı KDV & runway", "Excel / CSV müşavir raporu"].map((t) => (
              <span key={t} className="rounded-full border border-white/15 bg-white/5 px-3 py-1 backdrop-blur-sm">
                {t}
              </span>
            ))}
          </div>
        </div>
        <p className="relative text-xs text-white/45">
          © {BRAND.name} {BRAND.byline} · {BRAND.tagline}
        </p>
      </aside>
      <main className="flex flex-col items-center justify-center gap-10 p-6 sm:p-12">
        <BrandLogo size="lg" className="lg:hidden" />
        <div className="yx-rise w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}

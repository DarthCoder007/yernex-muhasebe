import { Suspense } from "react";
import { AiAssistantProvider } from "@/components/ai/ai-assistant";
import { AppHeader } from "@/components/layout/app-header";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { getDashboardContext } from "@/lib/active-company";

/**
 * Cache Components: Sidebar statik kabuğa prerender edilir ve anında görünür.
 * Oturum/şirket okuyan kısım (header, AI sağlayıcısı, sayfa içeriği) Suspense
 * sınırı arkasında istek anında stream edilir.
 */
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen bg-muted/30 print:block print:bg-white">
      <AppSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Suspense fallback={<DashboardSkeleton />}>
          <DashboardFrame>{children}</DashboardFrame>
        </Suspense>
      </div>
    </div>
  );
}

async function DashboardFrame({ children }: { children: React.ReactNode }) {
  // Oturum yoksa /giris'e, şirket yoksa /sirket-olustur'a yönlendirir.
  const { user, companies, activeCompany } = await getDashboardContext();

  return (
    <AiAssistantProvider companyName={activeCompany.name}>
      <AppHeader companies={companies} activeCompanyId={activeCompany.id} user={user} />
      <main className="mx-auto w-full max-w-[1600px] flex-1 px-8 py-8 print:max-w-none print:p-0">{children}</main>
    </AiAssistantProvider>
  );
}

function DashboardSkeleton() {
  return (
    <>
      <div className="flex h-16 items-center gap-4 border-b bg-background px-8">
        <div className="h-10 w-72 animate-pulse rounded-lg bg-muted" />
        <div className="ml-auto flex gap-3">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-10 w-48 animate-pulse rounded-lg bg-muted" />
          <div className="size-9 animate-pulse rounded-full bg-muted" />
        </div>
      </div>
      <div className="mx-auto w-full max-w-[1600px] px-8 py-8">
        <div className="mb-8 h-8 w-64 animate-pulse rounded bg-muted" />
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      </div>
    </>
  );
}

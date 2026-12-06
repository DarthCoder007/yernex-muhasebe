import Link from "next/link";
import { Suspense } from "react";
import { BrandLogo } from "@/components/brand";
import { getCurrentUser } from "@/lib/auth/session";
import { ActiveNavLinks, NavLinks, OpsNavHeading, StrategyNavHeading } from "./nav-links";

/**
 * Statik kabuğa prerender edilir. Aktif menü vurgusu `usePathname()` gerektirdiğinden
 * (dinamik rotalarda prerender anında bilinmez) Suspense içinde stream edilir;
 * o ana kadar vurgusuz bağlantılar gösterilir.
 */
export function AppSidebar() {
  return (
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground lg:flex print:hidden">
      <div className="flex h-16 items-center px-5">
        <Link href="/" className="rounded-lg transition-opacity hover:opacity-85">
          <BrandLogo />
        </Link>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Ana menü">
        <Suspense fallback={<NavLinks group="main" pathname={null} />}>
          <ActiveNavLinks group="main" />
        </Suspense>
        <OpsNavHeading />
        <div className="space-y-1">
          <Suspense fallback={<NavLinks group="ops" pathname={null} />}>
            <ActiveNavLinks group="ops" />
          </Suspense>
        </div>
        <StrategyNavHeading />
        <div className="space-y-1 rounded-xl border border-sidebar-primary/15 bg-sidebar-primary/[0.04] p-1">
          <Suspense fallback={<NavLinks group="strategy" pathname={null} />}>
            <ActiveNavLinks group="strategy" />
          </Suspense>
        </div>
      </nav>

      <div className="space-y-1 border-t px-3 py-3">
        <Suspense fallback={<NavLinks group="footer" pathname={null} />}>
          <ActiveNavLinks group="footer" />
        </Suspense>
        <Suspense fallback={null}>
          <AdminNavSlot />
        </Suspense>
      </div>
    </aside>
  );
}

/** Oturum okuyan dinamik parça: yalnızca süper adminde "Üstün Göz" bağlantısı. */
async function AdminNavSlot() {
  const user = await getCurrentUser();
  if (!user?.isSuperAdmin) return null;
  return <ActiveNavLinks group="admin" />;
}

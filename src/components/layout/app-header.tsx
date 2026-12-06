import { Suspense } from "react";
import { AiAssistantButton } from "@/components/ai/ai-assistant";
import { CompanySwitcher } from "./company-switcher";
import { FxBadge } from "./fx-badge";
import { UserMenu } from "./user-menu";
import { MobileNav } from "./mobile-nav";
import { ThemeToggle } from "./theme-toggle";
import { NotificationBell } from "./notification-bell";
import type { CompanySummary } from "@/services/company.service";
import { isDemoLock } from "@/lib/demo";

export function AppHeader({
  companies,
  activeCompanyId,
  user,
}: {
  companies: CompanySummary[];
  activeCompanyId: string;
  user: { name: string; email: string; isSuperAdmin?: boolean };
}) {
  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur-md supports-backdrop-filter:bg-background/70 sm:gap-4 lg:px-8 print:hidden">
      <MobileNav isSuperAdmin={!!user.isSuperAdmin} />
      <div className="min-w-0">
        <CompanySwitcher companies={companies} activeId={activeCompanyId} canCreate={!isDemoLock()} />
      </div>
      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <div className="hidden xl:block">
          <Suspense fallback={<div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />}>
            <FxBadge />
          </Suspense>
        </div>
        <ThemeToggle />
        <NotificationBell />
        <AiAssistantButton />
        <UserMenu name={user.name} email={user.email} />
      </div>
    </header>
  );
}

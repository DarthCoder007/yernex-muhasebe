import { Suspense } from "react";
import { AiAssistantButton } from "@/components/ai/ai-assistant";
import { CompanySwitcher } from "./company-switcher";
import { FxBadge } from "./fx-badge";
import { UserMenu } from "./user-menu";
import type { CompanySummary } from "@/services/company.service";

export function AppHeader({
  companies,
  activeCompanyId,
  user,
}: {
  companies: CompanySummary[];
  activeCompanyId: string;
  user: { name: string; email: string };
}) {
  return (
    <header className="sticky top-0 z-30 flex h-16 print:hidden items-center gap-4 border-b bg-background/80 px-8 backdrop-blur supports-backdrop-filter:bg-background/70">
      <CompanySwitcher companies={companies} activeId={activeCompanyId} />
      <div className="ml-auto flex items-center gap-3">
        <Suspense fallback={<div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />}>
          <FxBadge />
        </Suspense>
        <AiAssistantButton />
        <UserMenu name={user.name} email={user.email} />
      </div>
    </header>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { NAV_ADMIN, NAV_FOOTER, NAV_MAIN, NAV_OPS, NAV_OPS_TITLE, NAV_STRATEGY, NAV_STRATEGY_TITLE, type NavItem } from "./nav-items";

type NavGroup = "main" | "ops" | "strategy" | "footer" | "admin";
const GROUPS: Record<NavGroup, NavItem[]> = { main: NAV_MAIN, ops: NAV_OPS, strategy: NAV_STRATEGY, footer: NAV_FOOTER, admin: NAV_ADMIN };

function NavHeading({ title, badge }: { title: string; badge?: string }) {
  return (
    <p className="mt-5 mb-1.5 flex items-center gap-2 px-3 text-[11px] font-semibold tracking-wider text-sidebar-foreground/45 uppercase">
      {title}
      {badge && <span className="rounded-full bg-sidebar-primary/15 px-1.5 py-px text-[9px] tracking-normal text-sidebar-primary normal-case">{badge}</span>}
    </p>
  );
}

/** İş & Operasyon grubunun başlığı (V3.0). */
export function OpsNavHeading() {
  return <NavHeading title={NAV_OPS_TITLE} badge="Yeni" />;
}

/** Karar destek grubunun başlığı: muhasebe modüllerinden görsel olarak ayırır. */
export function StrategyNavHeading() {
  return <NavHeading title={NAV_STRATEGY_TITLE} />;
}

export function ActiveNavLinks({ group }: { group: NavGroup }) {
  const pathname = usePathname();
  return <NavLinks group={group} pathname={pathname} />;
}

export function NavLinks({ group, pathname }: { group: NavGroup; pathname: string | null }) {
  const items = GROUPS[group];
  const isActive = (href: string) =>
    pathname !== null && (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

  return items.map((item) => {
    const Icon = item.icon;
    const active = isActive(item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
          active && "bg-sidebar-accent text-sidebar-accent-foreground",
        )}
      >
        <Icon className={cn("size-4 shrink-0", active ? "text-sidebar-primary" : "text-sidebar-foreground/50")} />
        {item.label}
      </Link>
    );
  });
}

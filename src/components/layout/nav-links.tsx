"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { NAV_ADMIN, NAV_FOOTER, NAV_MAIN, type NavItem } from "./nav-items";

type NavGroup = "main" | "footer" | "admin";
const GROUPS: Record<NavGroup, NavItem[]> = { main: NAV_MAIN, footer: NAV_FOOTER, admin: NAV_ADMIN };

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

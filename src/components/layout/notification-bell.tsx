"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BellIcon, CalendarClockIcon, FileClockIcon, FileWarningIcon, ShieldAlertIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { AppNotification } from "@/services/tax-calendar.service";

const POLL_MS = 5 * 60_000;
const NOTIFIED_KEY = "yx-notified";

function isElectron() {
  return typeof navigator !== "undefined" && navigator.userAgent.includes("Electron");
}

/** Masaüstü (Electron) uygulamasında her bildirim günde bir kez yerel bildirim olarak gösterilir. */
function fireDesktopNotifications(items: AppNotification[]) {
  if (!isElectron() || typeof Notification === "undefined") return;
  const today = new Date().toISOString().slice(0, 10);
  let seen: Record<string, string> = {};
  try {
    seen = JSON.parse(localStorage.getItem(NOTIFIED_KEY) ?? "{}");
  } catch {
    seen = {};
  }
  const send = () => {
    for (const n of items) {
      if (seen[n.id] === today) continue;
      new Notification(n.title, { body: n.detail, tag: n.id });
      seen[n.id] = today;
    }
    // Eski günlerin kayıtlarını at
    for (const k of Object.keys(seen)) if (seen[k] !== today) delete seen[k];
    try {
      localStorage.setItem(NOTIFIED_KEY, JSON.stringify(seen));
    } catch {
      /* depolama yoksa yine çalışır */
    }
  };
  if (Notification.permission === "granted") send();
  else if (Notification.permission !== "denied") void Notification.requestPermission().then((p) => p === "granted" && send());
}

async function fetchNotifications(): Promise<AppNotification[] | null> {
  try {
    const res = await fetch("/api/v1/notifications", { cache: "no-store" });
    if (!res.ok) return null;
    const { data } = (await res.json()) as { data: { count: number; items: AppNotification[] } };
    return data.items;
  } catch {
    return null; // ağ hatası: bir sonraki turda tekrar denenir
  }
}

export function NotificationBell() {
  const router = useRouter();
  const pathname = usePathname();
  const [items, setItems] = useState<AppNotification[]>([]);

  useEffect(() => {
    let cancelled = false;
    const tick = () =>
      fetchNotifications().then((data) => {
        if (cancelled || !data) return;
        setItems(data);
        fireDesktopNotifications(data);
      });
    void tick();
    const t = setInterval(() => void tick(), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [pathname]);

  const count = items.length;
  const critical = items.some((i) => i.severity === "critical");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="relative grid size-9 place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        aria-label={count > 0 ? `Bildirimler (${count})` : "Bildirimler"}
        data-testid="notification-bell"
      >
        <BellIcon className="size-[18px]" />
        {count > 0 && (
          <span
            data-testid="notification-count"
            className={cn(
              "absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] leading-none font-semibold text-white tabular-nums ring-2 ring-background",
              critical ? "bg-amber-600" : "bg-emerald-600",
            )}
          >
            {count > 9 ? "9+" : count}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Bildirimler</DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {count === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">Yaklaşan vergi, gecikmiş fatura veya süresi dolan evrak yok.</p>
        ) : (
          <DropdownMenuGroup>
            {items.map((n) => {
              const Icon = n.kind === "TAX" ? CalendarClockIcon : n.kind === "RISK" ? ShieldAlertIcon : n.kind === "DOCUMENT" ? FileClockIcon : FileWarningIcon;
              return (
                <DropdownMenuItem key={n.id} onClick={() => router.push(n.href)} className="items-start gap-2.5 py-2">
                  <Icon className={cn("mt-0.5", n.severity === "critical" ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400")} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{n.title}</span>
                    <span className="block text-xs text-muted-foreground">{n.detail}</span>
                  </span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push("/vergi-takvimi")} className="justify-center text-xs text-muted-foreground">
          Vergi takvimini aç
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

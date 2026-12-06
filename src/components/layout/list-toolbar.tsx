"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2Icon, SearchIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

type Option = { value: string; label: string };

/** URL arama parametreleriyle çalışan liste filtresi: sekmeler + seçim filtreleri + debounce'lu arama. */
export function ListToolbar({
  tabs,
  filters = [],
  searchPlaceholder,
}: {
  tabs?: { param: string; options: Option[] };
  filters?: { param: string; label: string; options: Option[] }[];
  /** Verilmezse arama kutusu gösterilmez. */
  searchPlaceholder?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const first = useRef(true);

  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, val] of Object.entries(patch)) {
      if (val) next.set(k, val);
      else next.delete(k);
    }
    next.delete("sayfa");
    const qs = next.toString();
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => update({ q: query.trim() }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const currentTab = tabs ? (params.get(tabs.param) ?? "") : "";

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {tabs && (
          <div className="inline-flex rounded-lg border bg-background p-1" role="tablist">
            {tabs.options.map((t) => (
              <button
                key={t.value}
                type="button"
                role="tab"
                aria-selected={currentTab === t.value}
                onClick={() => update({ [tabs.param]: t.value })}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
                  currentTab === t.value && "bg-muted text-foreground shadow-xs",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
        {filters.map((f) => {
          const items = [{ value: "__all__", label: f.label }, ...f.options];
          return (
            <Select
              key={f.param}
              items={items}
              value={params.get(f.param) || "__all__"}
              onValueChange={(v) => update({ [f.param]: !v || v === "__all__" ? "" : (v as string) })}
            >
              <SelectTrigger className="h-10 min-w-40 bg-background" aria-label={f.label}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {items.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          );
        })}
      </div>
      {searchPlaceholder && (
        <div className="relative w-full max-w-sm">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            className="h-10 bg-background pr-9 pl-9"
            aria-label="Ara"
          />
          {pending && (
            <Loader2Icon className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          )}
        </div>
      )}
    </div>
  );
}

/** Liste sayfalarının üstündeki özet kartı. */
export function StatCard({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "danger" | "success" }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 text-xl font-semibold tabular-nums",
          tone === "danger" && "text-rose-700 dark:text-rose-400",
          tone === "success" && "text-emerald-700 dark:text-emerald-400",
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

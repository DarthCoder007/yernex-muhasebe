"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CalendarIcon, Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PERIOD_PRESETS, matchPreset, periodForPreset, type PeriodPreset } from "@/lib/report-calc";
import { cn } from "@/lib/utils";

/** Rapor dönemi seçici: hızlı seçim butonları + başlangıç/bitiş tarihi (URL: ?bas=&bit=). */
export function PeriodPicker({ from, to, today }: { from: string; to: string; today: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState({ from, to });
  const active = matchPreset(from, to, today);

  const go = (f: string, t: string) => {
    setDraft({ from: f, to: t });
    startTransition(() => router.replace(`${pathname}?bas=${f}&bit=${t}`, { scroll: false }));
  };
  const pick = (p: PeriodPreset) => {
    const r = periodForPreset(p, today);
    go(r.from, r.to);
  };
  const invalid = !draft.from || !draft.to || draft.to < draft.from;
  const dirty = draft.from !== from || draft.to !== to;

  return (
    <div className="flex flex-wrap items-center gap-3 print:hidden">
      <div className="inline-flex rounded-lg border bg-background p-1" role="group" aria-label="Hızlı dönem seçimi">
        {PERIOD_PRESETS.map((p) => (
          <button
            key={p.value}
            type="button"
            aria-pressed={active === p.value}
            onClick={() => pick(p.value)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
              active === p.value && "bg-muted text-foreground shadow-xs",
            )}
          >
            {p.label}
          </button>
        ))}
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid) go(draft.from, draft.to);
        }}
      >
        <CalendarIcon className="size-4 text-muted-foreground" aria-hidden />
        <Input
          type="date"
          aria-label="Başlangıç tarihi"
          value={draft.from}
          max={draft.to || undefined}
          onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
          className="h-10 w-40 bg-background"
        />
        <span className="text-muted-foreground">–</span>
        <Input
          type="date"
          aria-label="Bitiş tarihi"
          value={draft.to}
          min={draft.from || undefined}
          onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
          className="h-10 w-40 bg-background"
          aria-invalid={invalid}
        />
        <Button type="submit" variant="outline" className="h-10" disabled={invalid || !dirty || pending}>
          {pending && <Loader2Icon className="animate-spin" />} Uygula
        </Button>
      </form>
    </div>
  );
}

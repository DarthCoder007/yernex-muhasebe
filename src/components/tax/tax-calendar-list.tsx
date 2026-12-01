"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2Icon, CircleIcon, Undo2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AnimatePresence, LayoutGroup, motion } from "@/components/motion/motion";
import { formatDateTr } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { setTaxStatusAction } from "@/app/(dashboard)/vergi-takvimi/actions";
import type { TaxCalendarItem } from "@/services/tax-calendar.service";

type Filter = "OPEN" | "DONE" | "ALL";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "OPEN", label: "Bekleyen" },
  { value: "DONE", label: "Ödendi" },
  { value: "ALL", label: "Tümü" },
];

/** ≤ 3 gün / gecikmiş → uyarı (amber), aksi halde zümrüt; ödenmişse nötr. */
export function DaysLeftBadge({ item }: { item: Pick<TaxCalendarItem, "daysLeft" | "status"> }) {
  const { daysLeft, status } = item;
  const text =
    status === "DONE" ? "Ödendi" : daysLeft < 0 ? `${-daysLeft} gün gecikti` : daysLeft === 0 ? "Bugün son gün" : `${daysLeft} gün kaldı`;
  const toneKey = status === "DONE" ? "done" : daysLeft <= 3 ? "warning" : "ok";
  return (
    <span
      data-testid="days-left"
      data-tone={toneKey}
      className={cn(
        "inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium whitespace-nowrap ring-1",
        toneKey === "done" && "bg-muted text-muted-foreground ring-transparent",
        toneKey === "warning" && "bg-amber-500/15 text-amber-800 ring-amber-600/25 dark:text-amber-300",
        toneKey === "ok" && "bg-emerald-500/12 text-emerald-800 ring-emerald-600/20 dark:text-emerald-300",
      )}
    >
      {text}
    </span>
  );
}

export function TaxCalendarList({ items: initial, canWrite }: { items: TaxCalendarItem[]; canWrite: boolean }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("OPEN");
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [pending, startTransition] = useTransition();
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const items = useMemo(
    () =>
      initial.map((i): TaxCalendarItem => {
        if (!(i.key in overrides)) return i;
        return { ...i, status: overrides[i.key] ? "DONE" : i.daysLeft < 0 ? "OVERDUE" : "UPCOMING" };
      }),
    [initial, overrides],
  );
  const visible = items.filter((i) => (filter === "ALL" ? true : filter === "DONE" ? i.status === "DONE" : i.status !== "DONE"));

  const toggle = (item: TaxCalendarItem) => {
    const done = item.status !== "DONE";
    setBusyKey(item.key);
    setOverrides((o) => ({ ...o, [item.key]: done }));
    startTransition(async () => {
      const res = await setTaxStatusAction(item.key, done);
      setBusyKey(null);
      if (res.error) {
        setOverrides((o) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== item.key)));
        toast.error(res.error);
        return;
      }
      toast.success(done ? `${item.title} ödendi olarak işaretlendi` : "İşaret kaldırıldı");
      router.refresh();
    });
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <CardTitle className="text-base">Yükümlülükler</CardTitle>
        <LayoutGroup id="tax-filter">
          <div role="tablist" aria-label="Filtre" className="flex rounded-lg bg-muted p-0.5">
            {FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                role="tab"
                aria-selected={filter === f.value}
                onClick={() => setFilter(f.value)}
                className={cn(
                  "relative rounded-md px-3 py-1 text-xs font-medium transition-colors",
                  filter === f.value ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {filter === f.value && <motion.span layoutId="tax-filter-pill" className="absolute inset-0 rounded-md bg-background shadow-sm" />}
                <span className="relative">{f.label}</span>
              </button>
            ))}
          </div>
        </LayoutGroup>
      </CardHeader>
      <CardContent>
        {visible.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-10 text-center text-sm text-muted-foreground">
            {filter === "DONE" ? "Henüz ödendi olarak işaretlenen kalem yok." : "Bu aralıkta bekleyen yükümlülük yok."}
          </p>
        ) : (
          <motion.ul layout className="divide-y" data-testid="tax-calendar">
            <AnimatePresence initial={false} mode="popLayout">
              {visible.map((item, idx) => (
                <motion.li
                  key={item.key}
                  layout
                  data-key={item.key}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0, transition: { delay: Math.min(idx, 10) * 0.04 } }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 py-3", item.status === "DONE" && "opacity-70")}
                >
                  <div className="w-24 shrink-0">
                    <p className="text-sm font-semibold tabular-nums">{formatDateTr(item.dueDate)}</p>
                    {item.shifted && (
                      <p className="text-[11px] text-muted-foreground" title={`Yasal son gün ${formatDateTr(item.legalDueDate)}`}>
                        ↳ {formatDateTr(item.legalDueDate)} tatil
                      </p>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {item.title}
                      <span className="text-xs font-normal text-muted-foreground">{item.periodLabel}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">{item.note ?? item.description}</p>
                  </div>
                  <div className="w-36 text-right">
                    {item.amount ? (
                      <>
                        <p className="text-sm font-semibold tabular-nums" data-testid="tax-amount">
                          {formatMoney(item.amount.value)}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {item.amount.label}
                          {item.amount.estimated ? " · tahmini" : ""}
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground">Tutar yok</p>
                    )}
                  </div>
                  <DaysLeftBadge item={item} />
                  {canWrite ? (
                    <Button
                      size="sm"
                      variant={item.status === "DONE" ? "ghost" : "outline"}
                      disabled={pending && busyKey === item.key}
                      onClick={() => toggle(item)}
                      className="w-36"
                    >
                      {item.status === "DONE" ? <Undo2Icon /> : <CircleIcon />}
                      {item.status === "DONE" ? "Geri al" : "Ödendi İşaretle"}
                    </Button>
                  ) : (
                    item.status === "DONE" && <CheckCircle2Icon className="size-4 text-emerald-600" />
                  )}
                </motion.li>
              ))}
            </AnimatePresence>
          </motion.ul>
        )}
      </CardContent>
    </Card>
  );
}

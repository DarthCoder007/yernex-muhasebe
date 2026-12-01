"use client";

import { useState } from "react";
import { BarChart3Icon, TableIcon } from "lucide-react";
import { Decimal, formatMoney } from "@/lib/money";
import { monthLabel } from "@/lib/report-calc";
import { cn } from "@/lib/utils";

type Point = { month: string; income: string; expense: string };

const SERIES = [
  { key: "income", label: "Gelir", color: "var(--viz-income)" },
  { key: "expense", label: "Gider", color: "var(--viz-expense)" },
] as const;

/** Eksen üst sınırı: 1-2-2.5-5 × 10^n "yuvarlak" değer. */
function niceMax(v: number) {
  if (v <= 0) return 1000;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

const compact = new Intl.NumberFormat("tr-TR", { notation: "compact", maximumFractionDigits: 1 });

/**
 * Son 6 ay onaylı satışlar vs giderler (TL, KDV hariç).
 * Gruplanmış sütunlar: ≤ 24px, üstte 4px yuvarlak uç, sütunlar arası 2px boşluk;
 * ay grubunun tamamı hover/odak alanı; tablo görünümü erişilebilirlik ve kontrast için.
 */
export function IncomeExpenseChart({ data }: { data: Point[] }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const [active, setActive] = useState<number | null>(null);
  const max = niceMax(Math.max(...data.flatMap((d) => [Number(d.income), Number(d.expense)])));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const empty = data.every((d) => Number(d.income) === 0 && Number(d.expense) === 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4 text-sm" aria-label="Seriler">
          {SERIES.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5 text-muted-foreground">
              <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} aria-hidden />
              {s.label}
            </span>
          ))}
        </div>
        <div className="inline-flex rounded-lg border p-0.5" role="tablist" aria-label="Görünüm">
          {(
            [
              ["chart", "Grafik", BarChart3Icon],
              ["table", "Tablo", TableIcon],
            ] as const
          ).map(([v, label, Icon]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground",
                view === v && "bg-muted text-foreground",
              )}
            >
              <Icon className="size-3.5" /> {label}
            </button>
          ))}
        </div>
      </div>

      {view === "table" ? (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-2 font-medium">Ay</th>
              <th className="py-2 text-right font-medium">Gelir</th>
              <th className="py-2 text-right font-medium">Gider</th>
              <th className="py-2 text-right font-medium">Net</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => {
              const net = new Decimal(d.income).minus(d.expense);
              return (
                <tr key={d.month} className="border-b last:border-0">
                  <td className="py-2">{monthLabel(d.month, true)}</td>
                  <td className="py-2 text-right tabular-nums">{formatMoney(d.income)}</td>
                  <td className="py-2 text-right tabular-nums">{formatMoney(d.expense)}</td>
                  <td className={cn("py-2 text-right font-medium tabular-nums", net.isNeg() && "text-rose-700 dark:text-rose-400")}>
                    {formatMoney(net)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <div className="relative pl-12">
          {/* Izgara + y ekseni (geri planda) */}
          <div className="pointer-events-none absolute top-0 right-0 bottom-7 left-12">
            {ticks.map((t) => (
              <div key={t} className="absolute inset-x-0 border-t border-border/60" style={{ bottom: `${(t / max) * 100}%` }}>
                <span className="absolute -top-2 -left-12 w-10 text-right text-[11px] text-muted-foreground tabular-nums">
                  {compact.format(t)}
                </span>
              </div>
            ))}
          </div>

          <div className="relative grid h-60 grid-cols-6" role="list" aria-label="Aylık gelir ve gider">
            {data.map((d, i) => {
              const net = new Decimal(d.income).minus(d.expense);
              const label = `${monthLabel(d.month, true)}: gelir ${formatMoney(d.income)}, gider ${formatMoney(d.expense)}`;
              return (
                <div
                  key={d.month}
                  role="listitem"
                  tabIndex={0}
                  aria-label={label}
                  onMouseEnter={() => setActive(i)}
                  onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  className="group relative flex flex-col outline-none"
                >
                  <div
                    className={cn(
                      "relative flex flex-1 items-end justify-center gap-0.5 rounded-md transition-colors",
                      active === i && "bg-muted/60",
                    )}
                  >
                    {SERIES.map((s) => {
                      const v = Number(d[s.key]);
                      return (
                        <div
                          key={s.key}
                          className="w-[min(24px,30%)] rounded-t-[4px]"
                          style={{ height: v > 0 ? `max(${(v / max) * 100}%, 2px)` : 0, background: s.color }}
                        />
                      );
                    })}

                    {active === i && (
                      <div
                        className={cn(
                          // Çizim alanı içinde kalır (kart overflow-hidden): grubun üst kenarına sabitlenir.
                          "pointer-events-none absolute top-1 z-10 w-52 rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-md",
                          i < 2 ? "left-0" : i > 3 ? "right-0" : "left-1/2 -translate-x-1/2",
                        )}
                        role="tooltip"
                      >
                        <p className="mb-1.5 font-medium">{monthLabel(d.month, true)}</p>
                        {SERIES.map((s) => (
                          <p key={s.key} className="flex items-center justify-between gap-3">
                            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                              <span className="size-2 rounded-[2px]" style={{ background: s.color }} />
                              {s.label}
                            </span>
                            <span className="tabular-nums">{formatMoney(d[s.key])}</span>
                          </p>
                        ))}
                        <p className="mt-1.5 flex justify-between gap-3 border-t pt-1.5 font-medium">
                          <span>Net</span>
                          <span className="tabular-nums">{formatMoney(net)}</span>
                        </p>
                      </div>
                    )}
                  </div>
                  <span className="mt-2 h-5 text-center text-xs text-muted-foreground">{monthLabel(d.month)}</span>
                </div>
              );
            })}
            {empty && (
              <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-sm text-muted-foreground">
                Son 6 ayda onaylı satış veya gider yok.
              </p>
            )}
          </div>
        </div>
      )}
      <p className="text-xs text-muted-foreground">TL karşılığı, KDV hariç. Gelir: onaylı satış faturaları · Gider: onaylı alış faturaları + giderler.</p>
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";
import { Loader2Icon, RotateCcwIcon, SparklesIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatMoney } from "@/lib/money";
import { formatDateTr } from "@/lib/labels";
import { monthLabel } from "@/lib/report-calc";
import { cn } from "@/lib/utils";
import { DEFAULT_PARAMS, SIMULATION_LIMITS, simulate, type SimulationBaseline, type SimulationParams } from "@/lib/simulation/whatif";

const runwayText = (v: number | null) => (v === null ? "Sürdürülebilir" : `${v.toLocaleString("tr-TR")} ay`);

/** Kaydırıcılar istemcide `simulate()` ile anında hesaplanır; AI yorumu için API'ye gidilir. */
export function WhatIfSimulator({ baseline }: { baseline: SimulationBaseline }) {
  const [p, setP] = useState<SimulationParams>(DEFAULT_PARAMS);
  const [comment, setComment] = useState<{ text: string; source: "ai" | "rules" } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const current = useMemo(() => simulate(baseline), [baseline]);
  const r = useMemo(() => simulate(baseline, p), [baseline, p]);
  const set = <K extends keyof SimulationParams>(k: K, v: SimulationParams[K]) => {
    setP((prev) => ({ ...prev, [k]: v }));
    setComment(null);
  };
  const delta = r.runwayMonths !== null && current.runwayMonths !== null ? Math.round((r.runwayMonths - current.runwayMonths) * 10) / 10 : null;
  const maxAbs = Math.max(1, ...r.projection.map((x) => Math.abs(x.cash)), Math.abs(r.startingCash));

  const askAi = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/simulation", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...p, withComment: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Yorum alınamadı");
      setComment((json.data ?? json).comment ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Yorum alınamadı");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card data-testid="what-if">
      <CardHeader>
        <CardTitle>What-If Nakit Ömrü Simülatörü</CardTitle>
        <CardDescription>
          Taban: net nakit {formatMoney(baseline.netCash)} · son 3 ay ({baseline.months.map((m) => monthLabel(m)).join(", ")}) ortalaması · {baseline.activeEmployees} aktif personel
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="space-y-5">
          <Slider
            id="sim-hires"
            label="Yeni işe alım"
            value={p.newHires}
            min={SIMULATION_LIMITS.newHires.min}
            max={20}
            step={1}
            display={`+${p.newHires} kişi × ${formatMoney(p.hireCost ?? baseline.avgEmployeeCost)}`}
            onChange={(v) => set("newHires", v)}
          />
          <div className="grid gap-1.5">
            <label htmlFor="sim-hire-cost" className="text-xs text-muted-foreground">
              Kişi başı aylık maliyet (boş: ekip ortalaması {formatMoney(baseline.avgEmployeeCost)})
            </label>
            <Input
              id="sim-hire-cost"
              inputMode="decimal"
              className="h-9"
              value={p.hireCost ?? ""}
              onChange={(e) => {
                const v = e.target.value.replace(/[^\d]/g, "");
                set("hireCost", v ? Number(v) : null);
              }}
            />
          </div>
          <Slider
            id="sim-revenue"
            label="Aylık gelir değişimi"
            value={p.revenueChangePct}
            min={SIMULATION_LIMITS.revenueChangePct.min}
            max={SIMULATION_LIMITS.revenueChangePct.max}
            step={5}
            display={`${p.revenueChangePct > 0 ? "+" : ""}%${p.revenueChangePct}`}
            onChange={(v) => set("revenueChangePct", v)}
          />
          <Slider
            id="sim-fx"
            label="Kur artışı (USD/EUR)"
            value={p.fxChangePct}
            min={SIMULATION_LIMITS.fxChangePct.min}
            max={SIMULATION_LIMITS.fxChangePct.max}
            step={5}
            display={`+%${p.fxChangePct} · döviz payı gelir %${Math.round(baseline.fxRevenueShare * 100)} / gider %${Math.round(baseline.fxExpenseShare * 100)}`}
            onChange={(v) => set("fxChangePct", v)}
          />
          <Slider
            id="sim-onetime"
            label="Tek seferlik yatırım / ekstra harcama"
            value={p.oneTimeSpend}
            min={0}
            max={Math.max(1_000_000, Math.ceil(Math.max(baseline.netCash, 0) / 100_000) * 100_000)}
            step={10_000}
            display={formatMoney(p.oneTimeSpend)}
            onChange={(v) => set("oneTimeSpend", v)}
          />
          <Button variant="ghost" size="sm" onClick={() => { setP(DEFAULT_PARAMS); setComment(null); }}>
            <RotateCcwIcon /> Sıfırla
          </Button>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3" aria-live="polite">
            <Metric label="Yeni aylık net yakım" value={r.monthlyNetBurn > 0 ? formatMoney(r.monthlyNetBurn) : `+${formatMoney(-r.monthlyNetBurn)}`} hint={r.monthlyNetBurn > 0 ? "Gider − gelir" : "Nakit artıyor"} tone={r.monthlyNetBurn > 0 ? "danger" : "success"} />
            <Metric
              label="Yeni nakit ömrü"
              value={runwayText(r.runwayMonths)}
              hint={delta === null ? `Bugün: ${runwayText(current.runwayMonths)}` : `${delta >= 0 ? "+" : ""}${delta.toLocaleString("tr-TR")} ay · bugün ${runwayText(current.runwayMonths)}`}
              tone={r.runwayMonths === null ? "success" : r.runwayMonths < 6 ? "danger" : undefined}
              testId="sim-runway"
            />
            <Metric label="Kritik nakit bitiş tarihi" value={r.cashOutDate ? formatDateTr(r.cashOutDate) : "—"} hint={r.cashOutDate ? "Bu gidişle kasa sıfırlanır" : "Öngörülen bitiş yok"} tone={r.cashOutDate ? "danger" : undefined} />
            <Metric label="Aylık gelir / gider" value={`${formatMoney(r.monthlyRevenue)}`} hint={`Gider ${formatMoney(r.monthlyExpense)} (ekip ${formatMoney(r.monthlyTeamCost)})`} />
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">12 aylık ay sonu nakit projeksiyonu</p>
            <div className="flex h-28 items-center gap-1" role="img" aria-label="12 aylık nakit projeksiyonu">
              {r.projection.map((x) => (
                <div key={x.month} className="flex h-full flex-1 flex-col justify-center" title={`${monthLabel(x.month)}: ${formatMoney(x.cash)}`}>
                  <div className="flex h-1/2 items-end">
                    {x.cash > 0 && <div className="w-full rounded-t-sm bg-emerald-500/70" style={{ height: `${(x.cash / maxAbs) * 100}%` }} />}
                  </div>
                  <div className="flex h-1/2 items-start border-t border-border">
                    {x.cash < 0 && <div className="w-full rounded-b-sm bg-rose-500/70" style={{ height: `${(-x.cash / maxAbs) * 100}%` }} />}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
              <span>{monthLabel(r.projection[0].month)}</span>
              <span>{monthLabel(r.projection[11].month)}</span>
            </div>
          </div>

          <div className="rounded-lg border bg-muted/40 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-sm font-medium">
                <SparklesIcon className="size-4 text-primary" /> YERNEX AI senaryo yorumu
              </p>
              <Button size="sm" variant="outline" onClick={askAi} disabled={loading}>
                {loading && <Loader2Icon className="animate-spin" />} Yorumla
              </Button>
            </div>
            {error && <p className="mt-2 text-sm text-rose-700 dark:text-rose-400">{error}</p>}
            {comment ? (
              <p className="mt-2 text-sm leading-relaxed" data-testid="sim-comment">
                {comment.text}
                <span className="mt-1 block text-xs text-muted-foreground">{comment.source === "ai" ? "YERNEX AI" : "Kural tabanlı analiz (AI çevrimdışı)"}</span>
              </p>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">Kaydırıcıları ayarlayın ve senaryonun etkisini yorumlatın.</p>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function Slider({ id, label, value, min, max, step, display, onChange }: { id: string; label: string; value: number; min: number; max: number; step: number; display: string; onChange: (v: number) => void }) {
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <span className="text-right text-xs text-muted-foreground tabular-nums">{display}</span>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-primary" />
    </div>
  );
}

function Metric({ label, value, hint, tone, testId }: { label: string; value: string; hint?: string; tone?: "danger" | "success"; testId?: string }) {
  return (
    <div className="rounded-xl border bg-card p-3" data-testid={testId}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-lg font-semibold tabular-nums", tone === "danger" && "text-rose-700 dark:text-rose-400", tone === "success" && "text-emerald-700 dark:text-emerald-400")}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

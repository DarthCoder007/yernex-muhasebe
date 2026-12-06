import type { Metadata } from "next";
import { TargetIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/layout/page-header";
import { GoalStateBadge } from "@/components/finance/status-badges";
import { DeleteGoalButton, GoalFormDialog } from "@/components/simulation/goal-form-dialog";
import { WhatIfSimulator } from "@/components/simulation/what-if-simulator";
import { getActor } from "@/lib/active-company";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { todayIstanbul } from "@/lib/validations/common";
import { getSimulationOverview, type GoalDTO } from "@/services/simulation.service";

export const metadata: Metadata = { title: "Hedefler & Simülatör" };

function fmt(g: GoalDTO, v: number | null) {
  if (v === null) return g.unit === "months" ? "Sürdürülebilir" : "—";
  if (g.unit === "money") return formatMoney(v);
  if (g.unit === "months") return `${v.toLocaleString("tr-TR")} ay`;
  return v.toLocaleString("tr-TR");
}

const BAR = { ACHIEVED: "bg-emerald-500", ON_TRACK: "bg-sky-500", BEHIND: "bg-amber-500", NOT_STARTED: "bg-muted-foreground/40", MISSED: "bg-rose-500" } as const;

export default async function SimulationPage() {
  const actor = await getActor();
  const canWrite = actor.role !== "VIEWER";
  const { baseline, goals } = await getSimulationOverview(actor);

  return (
    <>
      <PageHeader
        title="Hedefler & Simülatör"
        description="Dönemsel şirket hedefleri (OKR) ve gerçek veriye dayalı What-If nakit ömrü senaryoları"
        actions={canWrite && <GoalFormDialog today={todayIstanbul()} />}
      />
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>Hedefler</CardTitle>
          </CardHeader>
          <CardContent>
            {goals.length === 0 ? (
              <div className="grid place-items-center gap-2 py-8 text-center">
                <TargetIcon className="size-5 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">Henüz hedef yok. Çeyreklik ciro, net kâr, yeni müşteri veya nakit ömrü hedefi ekleyin.</p>
              </div>
            ) : (
              <ul className="grid gap-4 md:grid-cols-2" data-testid="goal-list">
                {goals.map((g) => (
                  <li key={g.id} className="rounded-xl border p-4" data-testid="goal-item">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{g.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {g.metricLabel} · {g.periodLabel}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <GoalStateBadge state={g.state} label={g.stateLabel} />
                        {canWrite && <DeleteGoalButton id={g.id} title={g.title} />}
                      </div>
                    </div>
                    <div
                      className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.min(100, g.progressPct)}
                      aria-label={`${g.title} ilerlemesi`}
                    >
                      <div className={cn("h-full rounded-full", BAR[g.state])} style={{ width: `${Math.min(100, g.progressPct)}%` }} />
                    </div>
                    <p className="mt-2 flex justify-between text-xs tabular-nums">
                      <span>
                        {fmt(g, g.currentValue)} / {fmt(g, g.targetValue)}
                      </span>
                      <span className="font-medium">%{g.progressPct.toLocaleString("tr-TR")}</span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <WhatIfSimulator baseline={baseline} />
      </div>
    </>
  );
}

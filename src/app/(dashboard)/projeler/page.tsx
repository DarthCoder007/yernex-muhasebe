import type { Metadata } from "next";
import Link from "next/link";
import { BriefcaseBusinessIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/layout/page-header";
import { StatCard } from "@/components/layout/list-toolbar";
import { ProjectStatusBadge } from "@/components/finance/status-badges";
import { BudgetBar } from "@/components/projects/budget-bar";
import { ProjectFormDialog } from "@/components/projects/project-form-dialog";
import { getActor } from "@/lib/active-company";
import { formatMoney } from "@/lib/money";
import { formatDateTr } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { todayIstanbul } from "@/lib/validations/common";
import { listContactOptions } from "@/services/contact.service";
import { listProjects } from "@/services/project.service";

export const metadata: Metadata = { title: "Projeler" };

const pct = (v: number | null) => (v === null ? "—" : `%${v.toLocaleString("tr-TR")}`);

export default async function ProjectsPage() {
  const actor = await getActor();
  const canWrite = actor.role !== "VIEWER";
  const [{ items, summary }, customers] = await Promise.all([
    listProjects(actor),
    canWrite ? listContactOptions(actor, "MUSTERI") : Promise.resolve([]),
  ]);

  return (
    <>
      <PageHeader
        title="Projeler"
        description="İş bazında gelir, maliyet, net kâr ve kâr marjı · bütçe takibi"
        actions={canWrite && <ProjectFormDialog customers={customers} today={todayIstanbul()} />}
      />

      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Aktif Proje" value={String(summary.activeCount)} hint={`${items.length} proje toplam`} />
          <StatCard label="Proje Geliri (TL)" value={formatMoney(summary.revenueTry)} hint="Onaylı satış faturaları, KDV hariç" />
          <StatCard
            label="Proje Net Kârı (TL)"
            value={formatMoney(summary.profitTry)}
            hint={`Maliyet ${formatMoney(summary.costTry)}`}
            tone={summary.profitTry.startsWith("-") ? "danger" : "success"}
          />
          <StatCard
            label="Ortalama Kâr Marjı"
            value={pct(summary.marginPct)}
            hint={summary.overBudgetCount ? `${summary.overBudgetCount} proje bütçeyi aştı` : "Bütçe aşımı yok"}
            tone={summary.overBudgetCount ? "danger" : undefined}
          />
        </div>

        {items.length === 0 ? (
          <Card className="grid place-items-center gap-3 px-6 py-20 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-muted">
              <BriefcaseBusinessIcon className="size-5 text-muted-foreground" />
            </span>
            <div className="space-y-1">
              <p className="font-medium">Henüz proje yok</p>
              <p className="text-sm text-muted-foreground">Bir proje oluşturun; fatura ve gider formlarında projeyi seçerek kârlılığını izleyin.</p>
            </div>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3" data-testid="project-grid">
            {items.map((p) => {
              const loss = p.figures.profitTry.startsWith("-");
              return (
                <Link
                  key={p.id}
                  href={`/projeler/${p.id}`}
                  className="group rounded-xl border bg-card p-5 transition-colors hover:border-primary/40 hover:bg-accent/30"
                  data-testid="project-card"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold group-hover:underline">{p.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {p.contact?.name ?? "İç proje"}
                        {p.dueDate && <> · teslim {formatDateTr(p.dueDate)}</>}
                      </p>
                    </div>
                    <ProjectStatusBadge status={p.status} />
                  </div>
                  <dl className="mt-4 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <dt className="text-muted-foreground">Gelir</dt>
                      <dd className="mt-0.5 font-medium tabular-nums">{formatMoney(p.figures.revenueTry)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Maliyet</dt>
                      <dd className="mt-0.5 font-medium tabular-nums">{formatMoney(p.figures.costTry)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Net kâr</dt>
                      <dd className={cn("mt-0.5 font-semibold tabular-nums", loss ? "text-rose-700 dark:text-rose-400" : "text-emerald-700 dark:text-emerald-400")}>
                        {formatMoney(p.figures.profitTry)}
                      </dd>
                    </div>
                  </dl>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Kâr marjı <span className="font-medium text-foreground">{pct(p.figures.marginPct)}</span> · {p.invoiceCount} fatura · {p.expenseCount} gider
                  </p>
                  <div className="mt-4">
                    <BudgetBar costTry={p.figures.costTry} budgetTry={p.figures.budgetTry} usedPct={p.figures.budgetUsedPct} overBudget={p.figures.overBudget} />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { HistoryIcon, ShieldCheckIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/layout/page-header";
import { GenerateRiskReportButton } from "@/components/strategy/generate-risk-report-button";
import { RiskLevelBadge, RiskReportView } from "@/components/strategy/risk-report-view";
import { getActor } from "@/lib/active-company";
import { cn } from "@/lib/utils";
import { ensureCurrentRiskReport, listRiskReports } from "@/services/risk-report.service";

export const metadata: Metadata = { title: "Risk Raporları" };

const TABS = [
  { value: "haftalik", type: "WEEKLY", label: "Haftalık" },
  { value: "aylik", type: "MONTHLY", label: "Aylık" },
] as const;

export default async function RiskReportsPage({ searchParams }: PageProps<"/risk-raporlari">) {
  const sp = await searchParams;
  const tab = TABS.find((t) => t.value === sp.donem) ?? TABS[0];
  const actor = await getActor();
  const canWrite = actor.role !== "VIEWER";

  // Bu dönemin raporu yoksa otomatik üretilir (yazma yetkisi varsa); güncellemek için buton.
  const current = await ensureCurrentRiskReport(actor, tab.type);
  const history = await listRiskReports(actor, { periodType: tab.type, limit: 12 });

  return (
    <>
      <PageHeader
        title="Finansal Risk Raporları"
        description="Nakit ömrü, tahsilat gecikmesi, vergi baskısı ve gider sapmasına göre deterministik risk puanı ve rakamlara dayalı tavsiyeler."
        actions={canWrite ? <GenerateRiskReportButton periodType={tab.type} label={tab.label} /> : undefined}
      />

      <nav aria-label="Rapor dönemi" className="mb-6 inline-flex rounded-lg bg-muted p-1">
        {TABS.map((t) => (
          <Link
            key={t.value}
            href={`/risk-raporlari?donem=${t.value}`}
            aria-current={t.value === tab.value ? "page" : undefined}
            className={cn(
              "rounded-md px-4 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
              t.value === tab.value && "bg-background text-foreground shadow-sm",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      <div className="grid gap-6 xl:grid-cols-[1fr_18rem]">
        <div className="min-w-0">
          {current ? (
            <RiskReportView report={current} />
          ) : (
            <div className="grid place-items-center rounded-xl border border-dashed bg-background px-6 py-16 text-center">
              <div className="max-w-sm space-y-2">
                <ShieldCheckIcon className="mx-auto size-8 text-muted-foreground" />
                <p className="text-sm font-medium">Bu dönem için rapor yok</p>
                <p className="text-sm text-muted-foreground">Raporu şirket sahibi veya muhasebe yetkilisi oluşturabilir.</p>
              </div>
            </div>
          )}
        </div>

        <Card className="h-fit xl:sticky xl:top-20">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <HistoryIcon className="size-4 text-muted-foreground" /> {tab.label} geçmiş
            </CardTitle>
          </CardHeader>
          <CardContent>
            {history.length === 0 ? (
              <p className="text-sm text-muted-foreground">Kayıtlı rapor yok.</p>
            ) : (
              <ul className="space-y-2" data-testid="risk-history">
                {history.map((h) => (
                  <li key={h.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className={cn(h.id === current?.id && "font-semibold")}>{h.periodTitle}</span>
                    <RiskLevelBadge level={h.riskLevel} score={h.riskScore} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

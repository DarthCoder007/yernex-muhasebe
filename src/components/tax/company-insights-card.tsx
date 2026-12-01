import Link from "next/link";
import { AlertTriangleIcon, InfoIcon, ScaleIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { CompanyInsights } from "@/services/company-insights.service";

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("tabular-nums", strong && "font-semibold")}>{value}</span>
    </div>
  );
}

/** Şirket türüne göre vergi içgörüleri (Dashboard, Raporlar, Vergi Takvimi). */
export function CompanyInsightsCard({ insights: i, compact = false }: { insights: CompanyInsights; compact?: boolean }) {
  return (
    <Card data-testid="company-insights" data-type={i.type}>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <ScaleIcon className="size-4 text-primary" />
          {i.typeLabel} · Vergi Görünümü
        </CardTitle>
        <span className="text-[11px] text-muted-foreground">YBB · {i.period.monthsElapsed} ay</span>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Row label="YBB kazanç" value={formatMoney(i.ytd.profitTry)} />
          <Row label="KKEG" value={formatMoney(i.ytd.kkegTry)} />
          <Row label="YBB vergi matrahı" value={formatMoney(i.ytd.taxBaseTry)} strong />
          <Row label="Yıl sonu tahmini matrah" value={formatMoney(i.projectedBaseTry)} />
        </div>

        {i.incomeTax && (
          <div className="space-y-1.5 rounded-lg bg-muted/50 p-3">
            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Gelir vergisi ({i.incomeTax.year} tarifesi)</p>
            <Row label="Tahmini yıllık vergi" value={formatMoney(i.incomeTax.projectedTax)} strong />
            <Row label="Gireceği dilim" value={`%${i.incomeTax.marginalRate}`} />
            <Row label="Efektif oran" value={`%${i.incomeTax.effectiveRate.replace(".", ",")}`} />
          </div>
        )}

        {i.corporateTax && (
          <div className="space-y-1.5 rounded-lg bg-muted/50 p-3">
            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Kurumlar vergisi (%{i.corporateTax.rate})</p>
            <Row label="YBB karşılık" value={formatMoney(i.corporateTax.ytdProvision)} strong />
            <Row label="Yıl sonu tahmini" value={formatMoney(i.corporateTax.projectedTax)} />
            {i.corporate && (
              <>
                <Row label="Sermaye" value={i.corporate.capitalTry ? formatMoney(i.corporate.capitalTry) : "—"} />
                <Row label="Ortak / YK üyesi" value={`${i.corporate.partnerCount} / ${i.corporate.boardCount}`} />
              </>
            )}
          </div>
        )}

        {i.distribution && (
          <div className="space-y-2 rounded-lg bg-muted/50 p-3">
            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Kâr/zarar dağılımı (YBB matrah)</p>
            {i.distribution.partners.length === 0 ? (
              <p className="text-xs text-muted-foreground">Ortak payları tanımlı değil.</p>
            ) : (
              <ul className="space-y-1.5" data-testid="profit-distribution">
                {i.distribution.partners.map((p) => (
                  <li key={`${p.name}-${p.taxNumber}`} className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate">
                      {p.name} <span className="text-xs text-muted-foreground">%{p.sharePercent.replace(".", ",")}</span>
                    </span>
                    <span className="text-right">
                      <span className="block font-medium tabular-nums">{formatMoney(p.amount)}</span>
                      <span className="block text-[11px] text-muted-foreground">tahmini GV {formatMoney(p.projectedIncomeTax)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {!compact && i.notes.length > 0 && (
          <ul className="space-y-2">
            {i.notes.map((n) => (
              <li
                key={n.title}
                className={cn(
                  "flex gap-2 rounded-lg border p-2.5 text-xs leading-relaxed",
                  n.tone === "warning" ? "border-amber-500/30 bg-amber-500/5" : "bg-background",
                )}
              >
                {n.tone === "warning" ? (
                  <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
                ) : (
                  <InfoIcon className="mt-0.5 size-3.5 shrink-0 text-primary" />
                )}
                <span>
                  <span className="font-medium">{n.title}: </span>
                  <span className="text-muted-foreground">{n.text}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-[11px] text-muted-foreground">
          Bilgi amaçlı tahmindir; kesin beyan için mali müşavirinize danışın.{" "}
          {compact && (
            <Link href="/vergi-takvimi" className="underline-offset-2 hover:underline">
              Ayrıntılar
            </Link>
          )}
        </p>
      </CardContent>
    </Card>
  );
}

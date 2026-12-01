import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangleIcon, ChevronRightIcon, FlameIcon, LandmarkIcon, PercentIcon, ReceiptIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/layout/page-header";
import { DueBadge, KkegBadge } from "@/components/finance/status-badges";
import { CountUp } from "@/components/finance/count-up";
import { IncomeExpenseChart } from "@/components/dashboard/income-expense-chart";
import { getActor, getDashboardContext } from "@/lib/active-company";
import { Decimal, formatMoney, type CurrencyCode } from "@/lib/money";
import { formatDateTr } from "@/lib/labels";
import { monthLabel } from "@/lib/report-calc";
import { cn } from "@/lib/utils";
import { getDashboard } from "@/services/report.service";

export const metadata: Metadata = { title: "Genel Bakış" };

export default async function OverviewPage() {
  const [{ user, activeCompany }, actor] = await Promise.all([getDashboardContext(), getActor()]);
  const d = await getDashboard(actor);
  const netCash = new Decimal(d.cash.netCashTry);
  const burnMonths = `${monthLabel(d.burn.months[0])} – ${monthLabel(d.burn.months[d.burn.months.length - 1])}`;

  return (
    <>
      <PageHeader title={`Merhaba, ${user.name.split(" ")[0]}`} description={`${activeCompany.name} için finansal özet`} />

      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi
            index={0}
            icon={LandmarkIcon}
            label="Net Nakit Durumu"
            value={formatMoney(netCash)}
            tone={netCash.isNeg() ? "danger" : undefined}
            lines={[
              `Kasa, banka & POS ${formatMoney(d.cash.liquidTry)}`,
              `Kredi kartları ${formatMoney(d.cash.cardTry)}`,
              `TCMB alış kuru · ${formatDateTr(d.cash.fxDate)}${d.cash.fxSource === "ORNEK" ? " (örnek)" : ""}`,
            ]}
            href="/kasa-banka"
          />
          <Kpi
            index={1}
            icon={FlameIcon}
            label="Runway & Burn Rate"
            value={d.burn.sustainable ? "Sürdürülebilir / Kârlı" : `${d.burn.runwayMonths!.replace(".", ",")} ay`}
            tone={d.burn.sustainable ? "success" : Number(d.burn.runwayMonths) < 6 ? "danger" : undefined}
            valueClassName={d.burn.sustainable ? "text-lg tracking-normal" : undefined}
            lines={[
              d.burn.sustainable
                ? `Aylık net nakit üretimi ${formatMoney(new Decimal(d.burn.monthlyNetBurn).abs())}`
                : `Aylık net yakım ${formatMoney(d.burn.monthlyNetBurn)}`,
              `Ort. gelir ${formatMoney(d.burn.avgIncome)} · gider ${formatMoney(d.burn.avgExpense)}`,
              `Son 3 tam ay: ${burnMonths}`,
            ]}
          />
          <Kpi
            index={2}
            icon={PercentIcon}
            label={d.vat.kind === "ODENECEK" ? "Bu Ay Tahmini Ödenecek KDV" : "Bu Ay Devreden KDV"}
            value={formatMoney(d.vat.amount)}
            tone={d.vat.kind === "DEVREDEN" ? "success" : undefined}
            lines={[
              `Hesaplanan (tevkifat sonrası) ${formatMoney(d.vat.outputVat)}`,
              `İndirilecek ${formatMoney(d.vat.inputVat)}`,
              monthLabel(d.vat.month, true),
            ]}
            href="/raporlar"
          />
          <Kpi
            index={3}
            icon={AlertTriangleIcon}
            label="Vadesi Geçmiş Alacaklar"
            value={formatMoney(d.overdue.amountTry)}
            tone={d.overdue.count > 0 ? "danger" : undefined}
            lines={[d.overdue.count > 0 ? `${d.overdue.count} fatura tahsil edilmeyi bekliyor` : "Gecikmiş alacak yok"]}
            href="/satislar?durum=gecikmis"
          />
        </div>

        <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Aylık Gelir vs Gider</CardTitle>
            </CardHeader>
            <CardContent>
              <IncomeExpenseChart data={d.monthly} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Aksiyon Gerektirenler</CardTitle>
              <Link href="/satislar?durum=acik" className="text-xs text-muted-foreground hover:text-foreground">
                Tüm açık faturalar
              </Link>
            </CardHeader>
            <CardContent className="space-y-1">
              <p className="pb-1 text-xs font-medium text-muted-foreground">Vadesi geçen veya 7 gün içinde dolan tahsilatlar</p>
              {d.actionInvoices.length === 0 ? (
                <p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">Bekleyen tahsilat yok.</p>
              ) : (
                <ul className="divide-y">
                  {d.actionInvoices.map((i) => (
                    <li key={i.id}>
                      <Link href={`/satislar/${i.id}`} className="group flex items-center gap-3 py-2.5 hover:bg-muted/40">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{i.contactName}</p>
                          <p className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span className="font-mono">{i.invoiceNumber}</span>
                            <DueBadge dueInDays={i.dueInDays} />
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-medium tabular-nums">{formatMoney(i.remaining, i.currency as CurrencyCode)}</p>
                          <p className="text-[11px] text-muted-foreground">vade {formatDateTr(i.dueDate)}</p>
                        </div>
                        <ChevronRightIcon className="size-4 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex items-center justify-between pt-4 pb-1">
                <p className="text-xs font-medium text-muted-foreground">Son gider hareketleri</p>
                <Link href="/giderler" className="text-xs text-muted-foreground hover:text-foreground">
                  Tümü
                </Link>
              </div>
              {d.recentExpenses.length === 0 ? (
                <p className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">Henüz gider yok.</p>
              ) : (
                <ul className="divide-y">
                  {d.recentExpenses.map((e) => (
                    <li key={e.id} className="flex items-center gap-3 py-2.5">
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted">
                        <ReceiptIcon className="size-3.5 text-muted-foreground" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 text-sm">
                          <span className="truncate">{e.description ?? e.category.name}</span>
                          {e.isKkeg && <KkegBadge />}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {e.category.name} · {formatDateTr(e.expenseDate)}
                        </p>
                      </div>
                      <p className="text-sm tabular-nums">{formatMoney(e.payableAmount, e.currency)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

function Kpi({
  index,
  icon: Icon,
  label,
  value,
  lines,
  tone,
  href,
  valueClassName,
}: {
  index: number;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  lines: string[];
  tone?: "danger" | "success";
  href?: string;
  valueClassName?: string;
}) {
  const body = (
    <Card
      className={cn("yx-edge yx-stagger h-full", href && "yx-lift")}
      style={{ "--i": index } as React.CSSProperties}
    >
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-[11px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">{label}</CardTitle>
        <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary ring-1 ring-primary/15">
          <Icon className="size-4" />
        </span>
      </CardHeader>
      <CardContent>
        <p
          className={cn(
            "text-[1.75rem] leading-tight font-semibold tracking-tight tabular-nums",
            tone === "danger" && "text-rose-700 dark:text-rose-400",
            tone === "success" && "text-emerald-700 dark:text-emerald-400",
            valueClassName,
          )}
        >
          <CountUp value={value} />
        </p>
        <div className="mt-2 space-y-0.5">
          {lines.map((l) => (
            <p key={l} className="text-xs text-muted-foreground">
              {l}
            </p>
          ))}
        </div>
      </CardContent>
    </Card>
  );
  return href ? (
    <Link href={href} className="block rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
      {body}
    </Link>
  ) : (
    body
  );
}

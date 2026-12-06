import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRightIcon, FileSignatureIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/layout/page-header";
import { ListToolbar, StatCard } from "@/components/layout/list-toolbar";
import { ProposalStatusBadge } from "@/components/finance/status-badges";
import { Money } from "@/components/finance/amounts";
import { ProposalFormDialog } from "@/components/proposals/proposal-form-dialog";
import { getActor } from "@/lib/active-company";
import { formatMoney } from "@/lib/money";
import { formatDateTr } from "@/lib/labels";
import { todayIstanbul } from "@/lib/validations/common";
import { listContactOptions } from "@/services/contact.service";
import { getTcmbRates } from "@/services/exchange-rate.service";
import { listProjectOptions } from "@/services/project.service";
import { listProposals } from "@/services/proposal.service";

export const metadata: Metadata = { title: "Teklifler (CRM)" };

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

const STATUS_TABS = {
  param: "durum",
  options: [
    { value: "", label: "Tümü" },
    { value: "draft", label: "Taslak" },
    { value: "sent", label: "Gönderildi" },
    { value: "accepted", label: "Kabul" },
    { value: "rejected", label: "Ret" },
    { value: "expired", label: "Süresi doldu" },
  ],
};

export default async function ProposalsPage({ searchParams }: PageProps<"/teklifler">) {
  const sp = await searchParams;
  const durum = str(sp.durum);
  const actor = await getActor();
  const canWrite = actor.role !== "VIEWER";

  const [{ items, funnel }, customers, projects, fx] = await Promise.all([
    listProposals(actor, { status: durum }),
    canWrite ? listContactOptions(actor, "MUSTERI") : Promise.resolve([]),
    canWrite ? listProjectOptions(actor) : Promise.resolve([]),
    canWrite ? getTcmbRates() : Promise.resolve(null),
  ]);

  return (
    <>
      <PageHeader
        title="Teklifler (CRM)"
        description="Müşteri teklifleri, satış hunisi ve kabul edilen tekliflerin tek tıkla faturaya dönüşümü"
        actions={canWrite && fx && <ProposalFormDialog customers={customers} projects={projects} rates={fx.rates} today={todayIstanbul()} />}
      />

      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="proposal-funnel">
          <StatCard label="Açık Teklif Tutarı (TL)" value={formatMoney(funnel.openTotalTry)} hint={`${funnel.openCount} açık teklif`} />
          <StatCard
            label="Kazanma Oranı"
            value={funnel.winRate === null ? "—" : `%${funnel.winRate.toLocaleString("tr-TR")}`}
            hint={`${funnel.acceptedCount} kabul · ${funnel.rejectedCount} ret · ${funnel.expiredCount} süresi doldu`}
            tone={funnel.winRate !== null && funnel.winRate >= 50 ? "success" : undefined}
          />
          <StatCard label="Kabul Edilen (TL)" value={formatMoney(funnel.acceptedTotalTry)} hint={`${funnel.convertedCount} teklif faturaya dönüştü`} />
          <StatCard label="Toplam Teklif" value={String(funnel.total)} />
        </div>

        <ListToolbar tabs={STATUS_TABS} />

        <Card className="py-0">
          {items.length === 0 ? (
            <div className="grid place-items-center gap-3 px-6 py-20 text-center">
              <span className="grid size-11 place-items-center rounded-full bg-muted">
                <FileSignatureIcon className="size-5 text-muted-foreground" />
              </span>
              <div className="space-y-1">
                <p className="font-medium">{durum ? "Bu durumda teklif yok" : "Henüz teklif yok"}</p>
                <p className="text-sm text-muted-foreground">
                  {durum ? "Başka bir sekme seçin." : "İlk teklifinizi hazırlayın; kabul edildiğinde tek tıkla satış faturasına dönüştürün."}
                </p>
              </div>
            </div>
          ) : (
            <Table data-testid="proposal-table">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-6">Teklif</TableHead>
                  <TableHead>Müşteri</TableHead>
                  <TableHead>Tarih / Geçerlilik</TableHead>
                  <TableHead>Durum</TableHead>
                  <TableHead className="text-right">Tutar</TableHead>
                  <TableHead className="w-10 pr-6" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((p) => (
                  <TableRow key={p.id} className="group relative">
                    <TableCell className="py-3 pl-6">
                      <Link href={`/teklifler/${p.id}`} className="font-mono text-sm font-medium after:absolute after:inset-0 after:content-[''] hover:underline">
                        {p.proposalNo}
                      </Link>
                      <div className="mt-0.5 max-w-72 truncate text-xs text-muted-foreground">
                        {p.title}
                        {p.project && <> · {p.project.name}</>}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-56 truncate text-sm">{p.contact.name}</TableCell>
                    <TableCell className="text-sm tabular-nums">
                      <div>{formatDateTr(p.issueDate)}</div>
                      <div className="text-xs text-muted-foreground">{formatDateTr(p.validUntil)}</div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col items-start gap-1">
                        <ProposalStatusBadge status={p.status} />
                        {p.convertedInvoice && <span className="text-[11px] text-muted-foreground">Faturaya dönüştü</span>}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <Money value={p.grandTotal} currency={p.currency} className="font-medium" />
                      {p.currency !== "TRY" && <div className="text-[11px] text-muted-foreground">{formatMoney(p.grandTotalTry)}</div>}
                    </TableCell>
                    <TableCell className="pr-6">
                      <ChevronRightIcon className="size-4 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}

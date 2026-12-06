import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { ProposalStatusBadge } from "@/components/finance/status-badges";
import { ProposalDocument } from "@/components/proposals/proposal-document";
import { ProposalActions } from "@/components/proposals/proposal-actions";
import { getActor } from "@/lib/active-company";
import { ServiceError } from "@/lib/errors";
import { formatMoney } from "@/lib/money";
import { formatDateTr } from "@/lib/labels";
import { getProposal } from "@/services/proposal.service";

export const metadata: Metadata = { title: "Teklif" };

export default async function ProposalDetailPage({ params }: PageProps<"/teklifler/[id]">) {
  const { id } = await params;
  const actor = await getActor();
  const canWrite = actor.role !== "VIEWER";

  let p;
  try {
    p = await getProposal(actor, id);
  } catch (err) {
    if (err instanceof ServiceError && err.code === "NOT_FOUND") notFound();
    throw err;
  }

  const validity =
    p.status === "EXPIRED"
      ? `Geçerlilik ${-p.daysLeft} gün önce doldu`
      : p.status === "DRAFT" || p.status === "SENT"
        ? p.daysLeft === 0
          ? "Geçerlilik bugün bitiyor"
          : `Geçerliliğin bitmesine ${p.daysLeft} gün`
        : null;

  return (
    <>
      <div className="print:hidden">
        <Link href="/teklifler" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeftIcon className="size-4" /> Teklifler
        </Link>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <h1 className="font-mono text-2xl font-semibold tracking-tight">{p.proposalNo}</h1>
              <ProposalStatusBadge status={p.status} />
            </div>
            <p className="text-sm text-muted-foreground">
              {p.title} ·{" "}
              <Link href={`/cariler/${p.contact.id}`} className="hover:underline">
                {p.contact.name}
              </Link>{" "}
              · {formatDateTr(p.issueDate)}
            </p>
          </div>
          <ProposalActions id={p.id} proposalNo={p.proposalNo} status={p.status} convertedInvoiceId={p.convertedInvoice?.id ?? null} canWrite={canWrite} />
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_20rem] print:block">
        <div className="overflow-x-auto rounded-xl bg-muted/40 p-4 print:overflow-visible print:bg-transparent print:p-0">
          <ProposalDocument proposal={p} />
        </div>

        <aside className="space-y-4 print:hidden">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Teklif Özeti</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <Line label="Ara Toplam" value={formatMoney(p.subtotal, p.currency)} />
              <Line label="KDV" value={formatMoney(p.vatTotal, p.currency)} />
              <Separator />
              <Line strong label="Genel Toplam" value={formatMoney(p.grandTotal, p.currency)} />
              {p.currency !== "TRY" && <Line label="TL Karşılığı" value={formatMoney(p.grandTotalTry)} />}
              {validity && <p className="pt-2 text-xs text-muted-foreground">{validity}</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Bağlantılar</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <Line label="Proje" value={p.project ? p.project.name : "—"} href={p.project ? `/projeler/${p.project.id}` : undefined} />
              <Line
                label="Fatura"
                value={p.convertedInvoice ? (p.convertedInvoice.invoiceNumber ?? "Taslak fatura") : "Dönüştürülmedi"}
                href={p.convertedInvoice ? `/satislar/${p.convertedInvoice.id}` : undefined}
              />
              {p.status === "ACCEPTED" && !p.convertedInvoice && (
                <p className="pt-2 text-xs text-muted-foreground">Kabul edilen teklif tek tıkla taslak satış faturasına dönüştürülebilir.</p>
              )}
              {!canWrite && <p className="pt-2 text-xs text-muted-foreground">Salt okunur erişim: teklif durumunu değiştiremezsiniz.</p>}
            </CardContent>
          </Card>
        </aside>
      </div>
    </>
  );
}

function Line({ label, value, strong, href }: { label: string; value: string; strong?: boolean; href?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={strong ? "font-medium" : "text-muted-foreground"}>{label}</span>
      {href ? (
        <Link href={href} className="truncate font-medium hover:underline">
          {value}
        </Link>
      ) : (
        <span className={strong ? "text-base font-semibold tabular-nums" : "truncate tabular-nums"}>{value}</span>
      )}
    </div>
  );
}

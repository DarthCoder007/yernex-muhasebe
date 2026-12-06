import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { InvoiceDocument } from "@/components/invoices/invoice-document";
import { InvoiceActions } from "@/components/invoices/invoice-actions";
import { PaymentDialog } from "@/components/finance/payment-dialog";
import { DueBadge, InvoiceStatusBadge } from "@/components/finance/status-badges";
import { getActor } from "@/lib/active-company";
import { ServiceError } from "@/lib/errors";
import { formatMoney } from "@/lib/money";
import { INVOICE_TYPE_LABEL, formatDateTr } from "@/lib/labels";
import { todayIstanbul } from "@/lib/validations/common";
import { listAccounts } from "@/services/account.service";
import { getTcmbRates } from "@/services/exchange-rate.service";
import { getInvoice } from "@/services/invoice.service";
import { listProjectOptions } from "@/services/project.service";
import { ProjectLinkSelect } from "@/components/projects/project-link-select";
import { addInvoicePaymentAction } from "../actions";

export const metadata: Metadata = { title: "Fatura" };

export default async function InvoiceDetailPage({ params }: PageProps<"/satislar/[id]">) {
  const { id } = await params;
  const actor = await getActor();
  const canWrite = actor.role !== "VIEWER";

  let invoice;
  try {
    invoice = await getInvoice(actor, id);
  } catch (err) {
    if (err instanceof ServiceError && err.code === "NOT_FOUND") notFound();
    throw err;
  }

  const isSale = invoice.direction === "SATIS";
  const payable =
    canWrite &&
    invoice.type !== "PROFORMA" &&
    (invoice.status === "ONAYLANDI" || invoice.status === "KISMI_ODENDI");
  const [accounts, fx] = payable ? await Promise.all([listAccounts(actor), getTcmbRates()]) : [[], null];
  const projects = canWrite ? await listProjectOptions(actor) : [];
  const backHref = isSale ? "/satislar" : "/satislar?yon=alis";
  const docLabel = invoice.invoiceNumber ?? `${INVOICE_TYPE_LABEL[invoice.type]} taslağı`;

  return (
    <>
      <div className="print:hidden">
        <Link href={backHref} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeftIcon className="size-4" /> {isSale ? "Satış Faturaları" : "Alış Faturaları"}
        </Link>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <h1 className="font-mono text-2xl font-semibold tracking-tight">{invoice.invoiceNumber ?? "Numarasız taslak"}</h1>
              <InvoiceStatusBadge status={invoice.status} />
              <DueBadge dueInDays={invoice.dueInDays} />
            </div>
            <p className="text-sm text-muted-foreground">
              {INVOICE_TYPE_LABEL[invoice.type]} · {isSale ? "Satış" : "Alış"} ·{" "}
              <Link href={`/cariler/${invoice.contact.id}`} className="hover:underline">
                {invoice.contact.name}
              </Link>{" "}
              · {formatDateTr(invoice.issueDate)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <InvoiceActions
              id={invoice.id}
              status={invoice.status}
              hasPayments={invoice.payments.length > 0}
              canWrite={canWrite}
              backHref={backHref}
            />
            {payable && fx && (
              <PaymentDialog
                kind={isSale ? "TAHSILAT" : "ODEME"}
                documentLabel={docLabel}
                currency={invoice.currency}
                remaining={invoice.remaining}
                accounts={accounts}
                rates={fx.rates}
                today={todayIstanbul()}
                action={addInvoicePaymentAction.bind(null, invoice.id)}
              />
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_20rem] print:block">
        <div className="overflow-x-auto rounded-xl bg-muted/40 p-4 print:overflow-visible print:bg-transparent print:p-0">
          <InvoiceDocument invoice={invoice} />
        </div>

        <aside className="space-y-4 print:hidden">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{isSale ? "Tahsilat Durumu" : "Ödeme Durumu"}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <Line label="Ödenecek Tutar" value={formatMoney(invoice.payableTotal, invoice.currency)} />
              <Line label={isSale ? "Tahsil Edilen" : "Ödenen"} value={formatMoney(invoice.paidAmount, invoice.currency)} />
              <Separator />
              <Line strong label="Kalan" value={formatMoney(invoice.remaining, invoice.currency)} />
              {invoice.currency !== "TRY" && <Line label="Genel Toplam (TL)" value={formatMoney(invoice.grandTotalTry)} />}
              {invoice.type === "PROFORMA" && (
                <p className="pt-2 text-xs text-muted-foreground">Proforma faturalar cari bakiyeyi etkilemez ve tahsil edilemez.</p>
              )}
              {invoice.status === "TASLAK" && (
                <p className="pt-2 text-xs text-muted-foreground">Taslak faturalar cari bakiyeye yansımaz. Onayladığınızda numara atanır.</p>
              )}
            </CardContent>
          </Card>

          {(canWrite || invoice.project || invoice.fromProposal) && (
            <Card data-testid="invoice-links">
              <CardHeader>
                <CardTitle className="text-base">Bağlantılar</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="grid gap-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">Proje</span>
                    {invoice.project && (
                      <Link href={`/projeler/${invoice.project.id}`} className="truncate font-medium hover:underline">
                        {invoice.project.name}
                      </Link>
                    )}
                  </div>
                  {canWrite && <ProjectLinkSelect kind="invoices" recordId={invoice.id} projectId={invoice.project?.id ?? null} projects={projects} />}
                </div>
                {invoice.fromProposal && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">Kaynak teklif</span>
                    <Link href={`/teklifler/${invoice.fromProposal.id}`} className="font-mono font-medium hover:underline">
                      {invoice.fromProposal.proposalNo}
                    </Link>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{isSale ? "Tahsilatlar" : "Ödemeler"}</CardTitle>
            </CardHeader>
            <CardContent>
              {invoice.payments.length === 0 ? (
                <p className="text-sm text-muted-foreground">Henüz kayıt yok.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {invoice.payments.map((p) => (
                    <li key={p.allocationId} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{p.transaction.account.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatDateTr(p.transaction.transactionDate)}
                          {p.transaction.referenceNo && <> · {p.transaction.referenceNo}</>}
                        </p>
                      </div>
                      <div className="text-right tabular-nums">
                        <p className="font-medium">{formatMoney(p.amount, invoice.currency)}</p>
                        {p.transaction.currency !== invoice.currency && (
                          <p className="text-xs text-muted-foreground">{formatMoney(p.transaction.amount, p.transaction.currency)}</p>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={strong ? "font-medium" : "text-muted-foreground"}>{label}</span>
      <span className={strong ? "text-base font-semibold tabular-nums" : "tabular-nums"}>{value}</span>
    </div>
  );
}

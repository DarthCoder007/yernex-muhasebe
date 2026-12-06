import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRightIcon, FileTextIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { ListToolbar, StatCard } from "@/components/layout/list-toolbar";
import { DueBadge, InvoiceStatusBadge } from "@/components/finance/status-badges";
import { Money } from "@/components/finance/amounts";
import { getActor } from "@/lib/active-company";
import { formatMoney } from "@/lib/money";
import { INVOICE_TYPE_LABEL, formatDateTr } from "@/lib/labels";
import { getInvoiceStats, listInvoices } from "@/services/invoice.service";
import { listContactOptions } from "@/services/contact.service";
import { listRecurringInvoices } from "@/services/recurring-invoice.service";
import { todayIstanbul } from "@/lib/validations/common";
import { RecurringInvoicesPanel } from "@/components/invoices/recurring-invoices-panel";
import { RecurringInvoiceFormDialog } from "@/components/invoices/recurring-invoice-form-dialog";
import { RecurringAutoRun } from "@/components/invoices/recurring-auto-run";

export const metadata: Metadata = { title: "Satışlar & Faturalar" };

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

const STATUS_FILTER = [
  { value: "acik", label: "Açık (ödenmemiş)" },
  { value: "gecikmis", label: "Vadesi geçmiş" },
  { value: "taslak", label: "Taslak" },
  { value: "onaylandi", label: "Onaylandı" },
  { value: "kismi_odendi", label: "Kısmi ödendi" },
  { value: "odendi", label: "Ödendi" },
  { value: "iptal", label: "İptal" },
];

const INVOICE_TABS = {
  param: "yon",
  options: [
    { value: "", label: "Satış Faturaları" },
    { value: "alis", label: "Alış Faturaları" },
    { value: "tekrarlayan", label: "Tekrarlayan Faturalar" },
  ],
};

export default async function InvoicesPage({ searchParams }: PageProps<"/satislar">) {
  const sp = await searchParams;
  const isRecurring = str(sp.yon) === "tekrarlayan";
  const isPurchase = str(sp.yon) === "alis";
  const direction = isPurchase ? "ALIS" : "SATIS";
  const durum = str(sp.durum);
  const q = str(sp.q);

  const actor = await getActor();
  const canWrite = actor.role !== "VIEWER";

  if (isRecurring) {
    const today = todayIstanbul();
    const [items, customers, suppliers] = await Promise.all([
      listRecurringInvoices(actor),
      canWrite ? listContactOptions(actor, "MUSTERI") : Promise.resolve([]),
      canWrite ? listContactOptions(actor, "TEDARIKCI") : Promise.resolve([]),
    ]);
    return (
      <>
        <PageHeader
          title="Satışlar & Faturalar"
          description="Abonelik ve düzenli faturalar günü gelince otomatik üretilir"
          actions={canWrite && <RecurringInvoiceFormDialog customers={customers} suppliers={suppliers} today={today} />}
        />
        <div className="space-y-4">
          {canWrite && <RecurringAutoRun />}
          <ListToolbar tabs={INVOICE_TABS} />
          <RecurringInvoicesPanel items={items} canWrite={canWrite} today={today} />
        </div>
      </>
    );
  }

  const [data, stats] = await Promise.all([
    listInvoices(actor, { direction, status: durum, q, page: str(sp.sayfa) }),
    getInvoiceStats(actor, direction),
  ]);
  const filtered = !!(durum || q);

  const hrefFor = (page: number) => {
    const p = new URLSearchParams();
    if (isPurchase) p.set("yon", "alis");
    if (durum) p.set("durum", durum);
    if (q) p.set("q", q);
    if (page > 1) p.set("sayfa", String(page));
    const qs = p.toString();
    return qs ? `/satislar?${qs}` : "/satislar";
  };

  return (
    <>
      <PageHeader
        title="Satışlar & Faturalar"
        description="Satış ve alış faturaları, e-Fatura / e-Arşiv, ihracat ve proformalar"
        actions={
          canWrite && (
            <Button render={<Link href={isPurchase ? "/satislar/yeni?yon=alis" : "/satislar/yeni"} />} className="h-9">
              <PlusIcon /> {isPurchase ? "Alış Faturası Gir" : "Yeni Satış Faturası"}
            </Button>
          )
        }
      />

      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard label={isPurchase ? "Açık Borç (TL)" : "Açık Alacak (TL)"} value={formatMoney(stats.openTry)} />
          <StatCard
            label="Vadesi Geçmiş"
            value={formatMoney(stats.overdueTry)}
            hint={stats.overdueCount > 0 ? `${stats.overdueCount} fatura` : "Gecikmiş fatura yok"}
            tone={stats.overdueCount > 0 ? "danger" : undefined}
          />
          <StatCard label={isPurchase ? "Bu Ay Alış (TL)" : "Bu Ay Satış (TL)"} value={formatMoney(stats.monthTry)} />
        </div>

        {canWrite && <RecurringAutoRun />}
        <ListToolbar
          tabs={INVOICE_TABS}
          filters={[{ param: "durum", label: "Tüm durumlar", options: STATUS_FILTER }]}
          searchPlaceholder="Fatura no veya cari unvanı ara"
        />

        <Card className="py-0">
          {data.items.length === 0 ? (
            <div className="grid place-items-center gap-3 px-6 py-20 text-center">
              <span className="grid size-11 place-items-center rounded-full bg-muted">
                <FileTextIcon className="size-5 text-muted-foreground" />
              </span>
              <div className="space-y-1">
                <p className="font-medium">{filtered ? "Sonuç bulunamadı" : "Henüz fatura yok"}</p>
                <p className="text-sm text-muted-foreground">
                  {filtered
                    ? "Filtreleri veya arama terimini değiştirmeyi deneyin."
                    : isPurchase
                      ? "Tedarikçilerinizden gelen faturaları girerek borçlarınızı takip edin."
                      : "İlk satış faturanızı oluşturun; KDV, tevkifat ve stopaj otomatik hesaplanır."}
                </p>
              </div>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-6">Fatura</TableHead>
                  <TableHead>{isPurchase ? "Tedarikçi" : "Müşteri"}</TableHead>
                  <TableHead>Tarih / Vade</TableHead>
                  <TableHead>Durum</TableHead>
                  <TableHead className="text-right">Tutar</TableHead>
                  <TableHead className="text-right">Kalan</TableHead>
                  <TableHead className="w-10 pr-6" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((inv) => (
                  <TableRow key={inv.id} className="group relative">
                    <TableCell className="py-3 pl-6">
                      <Link
                        href={`/satislar/${inv.id}`}
                        className="font-mono text-sm font-medium after:absolute after:inset-0 after:content-[''] hover:underline"
                      >
                        {inv.invoiceNumber ?? <span className="font-sans text-muted-foreground italic">{inv.series ?? ""} · numarasız taslak</span>}
                      </Link>
                      <div className="mt-0.5 text-xs text-muted-foreground">{INVOICE_TYPE_LABEL[inv.type]}</div>
                    </TableCell>
                    <TableCell className="max-w-64 truncate text-sm">{inv.contact.name}</TableCell>
                    <TableCell className="text-sm tabular-nums">
                      <div>{formatDateTr(inv.issueDate)}</div>
                      <div className="text-xs text-muted-foreground">{inv.dueDate ? formatDateTr(inv.dueDate) : "—"}</div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col items-start gap-1">
                        <InvoiceStatusBadge status={inv.status} />
                        <DueBadge dueInDays={inv.dueInDays} />
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <Money value={inv.payableTotal} currency={inv.currency} className="font-medium" />
                    </TableCell>
                    <TableCell className="text-right">
                      {inv.status === "TASLAK" || inv.status === "IPTAL" || inv.type === "PROFORMA" ? (
                        <span className="text-muted-foreground/60">—</span>
                      ) : (
                        <Money value={inv.remaining} currency={inv.currency} muteZero />
                      )}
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

        <Pagination page={data.page} pageCount={data.pageCount} total={data.total} hrefFor={hrefFor} />
      </div>
    </>
  );
}

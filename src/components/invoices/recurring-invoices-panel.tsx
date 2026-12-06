import Link from "next/link";
import { RepeatIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatCard } from "@/components/layout/list-toolbar";
import { Money } from "@/components/finance/amounts";
import { RecurringInvoiceActions } from "@/components/invoices/recurring-invoice-actions";
import { INVOICE_TYPE_LABEL, formatDateTr } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { FREQUENCY_LABEL } from "@/lib/recurring/schedule";
import { cn } from "@/lib/utils";
import { summarizeRecurring, type RecurringInvoiceDTO } from "@/services/recurring-invoice.service";

const STATUS = {
  ACTIVE: { label: "Aktif", className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" },
  PAUSED: { label: "Duraklatıldı", className: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400" },
  ENDED: { label: "Tamamlandı", className: "text-muted-foreground" },
} as const;

export function RecurringInvoicesPanel({ items, canWrite, today }: { items: RecurringInvoiceDTO[]; canWrite: boolean; today: string }) {
  const s = summarizeRecurring(items, today);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Aktif Şablon" value={String(s.activeCount)} hint={`${items.length} şablon toplam`} />
        <StatCard label="Günü Gelen" value={String(s.dueCount)} hint={s.dueCount ? "Sayfa açılışında üretilir" : "Bekleyen dönem yok"} tone={s.dueCount ? "danger" : undefined} />
        <StatCard label="30 Gün İçinde Kesilecek Satış (TL)" value={formatMoney(s.upcomingSalesTry)} tone="success" />
      </div>

      <Card className="py-0">
        {items.length === 0 ? (
          <div className="grid place-items-center gap-3 px-6 py-20 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-muted">
              <RepeatIcon className="size-5 text-muted-foreground" />
            </span>
            <div className="space-y-1">
              <p className="font-medium">Henüz tekrarlayan fatura yok</p>
              <p className="text-sm text-muted-foreground">Abonelik, kira veya bakım sözleşmesi gibi düzenli faturalarınızı bir kez tanımlayın; günü gelince otomatik üretilsin.</p>
            </div>
          </div>
        ) : (
          <Table data-testid="recurring-table">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-6">Şablon</TableHead>
                <TableHead>Cari</TableHead>
                <TableHead>Sonraki Kesim</TableHead>
                <TableHead>Durum</TableHead>
                <TableHead className="text-right">Tutar</TableHead>
                <TableHead className="pr-6" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((r) => (
                <TableRow key={r.id} data-testid="recurring-row">
                  <TableCell className="py-3 pl-6">
                    <div className="font-medium">{r.name}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {r.direction === "SATIS" ? "Satış" : "Alış"} · {INVOICE_TYPE_LABEL[r.invoiceType]}
                      {r.autoApprove ? " · otomatik onay" : " · taslak"}
                      {r.generatedCount > 0 && (
                        <>
                          {" · "}
                          {r.lastInvoiceId ? (
                            <Link href={`/satislar/${r.lastInvoiceId}`} className="hover:underline">
                              {r.generatedCount} fatura üretildi
                            </Link>
                          ) : (
                            `${r.generatedCount} fatura üretildi`
                          )}
                        </>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-48 truncate text-sm">{r.contact.name}</TableCell>
                  <TableCell className="text-sm tabular-nums">
                    <span className={cn(r.isDue && "font-medium text-rose-700 dark:text-rose-400")}>{r.status === "ENDED" ? "—" : formatDateTr(r.nextRunDate)}</span>
                    <div className="text-xs text-muted-foreground">{FREQUENCY_LABEL[r.frequency]} · {r.endDate ? `bitiş ${formatDateTr(r.endDate)}` : "süresiz"}</div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" className={STATUS[r.status].className}>
                      {STATUS[r.status].label}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Money value={r.payableTotal} currency={r.currency} className="font-medium" />
                    <div className="text-[11px] text-muted-foreground">{r.itemCount} kalem · KDV dahil</div>
                  </TableCell>
                  <TableCell className="pr-6">{canWrite && <RecurringInvoiceActions id={r.id} name={r.name} status={r.status} />}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </>
  );
}

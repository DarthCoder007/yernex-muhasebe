import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftRightIcon, PaperclipIcon, ReceiptIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { ListToolbar, StatCard } from "@/components/layout/list-toolbar";
import { ExpenseStatusBadge, KkegBadge } from "@/components/finance/status-badges";
import { Money } from "@/components/finance/amounts";
import { PaymentDialog } from "@/components/finance/payment-dialog";
import { ExpenseFormDialog } from "@/components/expenses/expense-form-dialog";
import { DeleteExpenseButton } from "@/components/expenses/delete-expense-button";
import { getActor } from "@/lib/active-company";
import { formatMoney } from "@/lib/money";
import { formatDateTr } from "@/lib/labels";
import { todayIstanbul } from "@/lib/validations/common";
import { listAccounts } from "@/services/account.service";
import { listContactOptions } from "@/services/contact.service";
import { getTcmbRates } from "@/services/exchange-rate.service";
import { getExpenseStats, listExpenseCategories, listExpenses } from "@/services/expense.service";
import { listProjectOptions } from "@/services/project.service";
import { ProjectLinkSelect } from "@/components/projects/project-link-select";
import { addExpensePaymentAction } from "./actions";

export const metadata: Metadata = { title: "Giderler & Fişler" };

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function ExpensesPage({ searchParams }: PageProps<"/giderler">) {
  const sp = await searchParams;
  const kategori = str(sp.kategori);
  const durum = str(sp.durum);
  const kkeg = str(sp.kkeg);
  const q = str(sp.q);

  const actor = await getActor();
  const canWrite = actor.role !== "VIEWER";
  const [data, stats, categories] = await Promise.all([
    listExpenses(actor, { categoryId: kategori, status: durum, kkeg, q, page: str(sp.sayfa) }),
    getExpenseStats(actor),
    listExpenseCategories(actor),
  ]);
  const [contacts, accounts, fx, projects] = canWrite
    ? await Promise.all([listContactOptions(actor, "TEDARIKCI"), listAccounts(actor), getTcmbRates(), listProjectOptions(actor)])
    : [[], [], null, []];
  const today = todayIstanbul();
  const filtered = !!(kategori || durum || kkeg || q);
  const showProject = projects.length > 0 || data.items.some((e) => e.project);

  const hrefFor = (page: number) => {
    const p = new URLSearchParams();
    if (kategori) p.set("kategori", kategori);
    if (durum) p.set("durum", durum);
    if (kkeg) p.set("kkeg", kkeg);
    if (q) p.set("q", q);
    if (page > 1) p.set("sayfa", String(page));
    const qs = p.toString();
    return qs ? `/giderler?${qs}` : "/giderler";
  };

  return (
    <>
      <PageHeader
        title="Giderler & Fişler"
        description="Gider fişleri, KDV / stopaj hesapları ve KKEG takibi"
        actions={canWrite && fx && <ExpenseFormDialog categories={categories} contacts={contacts} accounts={accounts} rates={fx.rates} today={today} projects={projects} initialProjectId={str(sp.proje)} />}
      />

      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Bu Ay Toplam Gider (TL)" value={formatMoney(stats.monthTotalTry)} />
          <StatCard label="Bu Ay İndirilecek KDV" value={formatMoney(stats.monthDeductibleVatTry)} hint="KKEG giderlerin KDV'si hariç" tone="success" />
          <StatCard label="Bu Ay KKEG" value={formatMoney(stats.monthKkegTry)} hint="Matrahtan düşülemez" />
          <StatCard label="Ödenmemiş Giderler" value={formatMoney(stats.unpaidTry)} tone={stats.unpaidTry !== "0.00" ? "danger" : undefined} />
        </div>

        <ListToolbar
          tabs={{
            param: "kkeg",
            options: [
              { value: "", label: "Tümü" },
              { value: "1", label: "Yalnız KKEG" },
            ],
          }}
          filters={[
            { param: "kategori", label: "Tüm kategoriler", options: categories.map((c) => ({ value: c.id, label: c.name })) },
            {
              param: "durum",
              label: "Tüm durumlar",
              options: [
                { value: "odenmedi", label: "Ödenmedi" },
                { value: "kismi_odendi", label: "Kısmi ödendi" },
                { value: "odendi", label: "Ödendi" },
              ],
            },
          ]}
          searchPlaceholder="Açıklama, belge no veya tedarikçi ara"
        />

        <Card className="py-0">
          {data.items.length === 0 ? (
            <div className="grid place-items-center gap-3 px-6 py-20 text-center">
              <span className="grid size-11 place-items-center rounded-full bg-muted">
                <ReceiptIcon className="size-5 text-muted-foreground" />
              </span>
              <div className="space-y-1">
                <p className="font-medium">{filtered ? "Sonuç bulunamadı" : "Henüz gider yok"}</p>
                <p className="text-sm text-muted-foreground">
                  {filtered ? "Filtreleri değiştirmeyi deneyin." : "Fişlerinizi ekleyin; KDV ve KKEG otomatik ayrıştırılır."}
                </p>
              </div>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-6">Gider</TableHead>
                  <TableHead>Kategori</TableHead>
                  {showProject && <TableHead>Proje</TableHead>}
                  <TableHead>Tarih</TableHead>
                  <TableHead>Durum</TableHead>
                  <TableHead className="text-right">KDV</TableHead>
                  <TableHead className="text-right">Toplam</TableHead>
                  <TableHead className="text-right">Kalan</TableHead>
                  <TableHead className="w-28 pr-6" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((e) => {
                  const label = e.description ?? e.category.name;
                  return (
                    <TableRow key={e.id}>
                      <TableCell className="py-3 pl-6">
                        <div className="flex items-center gap-1.5">
                          <span className="max-w-72 truncate font-medium">{label}</span>
                          {e.fromTransfer && (
                            <span title="Virman banka masrafından otomatik oluşturuldu">
                              <ArrowLeftRightIcon className="size-3.5 text-muted-foreground" />
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                          {e.contact ? (
                            <Link href={`/cariler/${e.contact.id}`} className="hover:underline">
                              {e.contact.name}
                            </Link>
                          ) : (
                            <span>Cari yok</span>
                          )}
                          {e.documentNumber && <span className="font-mono">· {e.documentNumber}</span>}
                          {e.receiptUrl && (
                            <a href={e.receiptUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-primary hover:underline">
                              <PaperclipIcon className="size-3" /> Fiş
                            </a>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5 text-sm">
                          {e.category.name}
                          {e.isKkeg && <KkegBadge />}
                        </div>
                      </TableCell>
                      {showProject && (
                        <TableCell data-testid="expense-project">
                          {canWrite ? (
                            <ProjectLinkSelect kind="expenses" recordId={e.id} projectId={e.project?.id ?? null} projects={projects} className="w-40" compact />
                          ) : e.project ? (
                            <Link href={`/projeler/${e.project.id}`} className="text-sm hover:underline">
                              {e.project.name}
                            </Link>
                          ) : (
                            <span className="text-sm text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      )}
                      <TableCell className="text-sm tabular-nums">{formatDateTr(e.expenseDate)}</TableCell>
                      <TableCell>
                        <ExpenseStatusBadge status={e.status} />
                      </TableCell>
                      <TableCell className="text-right text-sm">
                        <Money value={e.vatAmount} currency={e.currency} muteZero className={e.isKkeg ? "text-muted-foreground line-through" : undefined} />
                        <div className="text-[11px] text-muted-foreground">%{e.vatRate}</div>
                      </TableCell>
                      <TableCell className="text-right">
                        <Money value={e.payableAmount} currency={e.currency} className="font-medium" />
                      </TableCell>
                      <TableCell className="text-right">
                        <Money value={e.remaining} currency={e.currency} muteZero />
                      </TableCell>
                      <TableCell className="pr-6">
                        {canWrite && fx && (
                          <div className="flex items-center justify-end gap-1">
                            {e.status !== "ODENDI" && (
                              <PaymentDialog
                                kind="ODEME"
                                documentLabel={label}
                                currency={e.currency}
                                remaining={e.remaining}
                                accounts={accounts}
                                rates={fx.rates}
                                today={today}
                                action={addExpensePaymentAction.bind(null, e.id)}
                                triggerLabel="Öde"
                                triggerVariant="outline"
                              />
                            )}
                            {!e.fromTransfer && (
                              <DeleteExpenseButton id={e.id} label={label} hasPayments={e.paidAmount !== "0.00"} />
                            )}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Card>

        <Pagination page={data.page} pageCount={data.pageCount} total={data.total} hrefFor={hrefFor} />
      </div>
    </>
  );
}

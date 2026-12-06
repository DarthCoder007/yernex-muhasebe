import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon, FilePlusIcon, ReceiptIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatCard } from "@/components/layout/list-toolbar";
import { ExpenseStatusBadge, InvoiceStatusBadge, KkegBadge, ProjectStatusBadge, ProposalStatusBadge } from "@/components/finance/status-badges";
import { BudgetBar } from "@/components/projects/budget-bar";
import { ProjectControls } from "@/components/projects/project-controls";
import { getActor } from "@/lib/active-company";
import { ServiceError } from "@/lib/errors";
import { formatMoney } from "@/lib/money";
import { formatDateTr } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { getProject } from "@/services/project.service";

export const metadata: Metadata = { title: "Proje" };

const pct = (v: number | null) => (v === null ? "—" : `%${v.toLocaleString("tr-TR")}`);

export default async function ProjectDetailPage({ params }: PageProps<"/projeler/[id]">) {
  const { id } = await params;
  const actor = await getActor();
  const canWrite = actor.role !== "VIEWER";

  let p;
  try {
    p = await getProject(actor, id);
  } catch (err) {
    if (err instanceof ServiceError && err.code === "NOT_FOUND") notFound();
    throw err;
  }
  const f = p.figures;
  const sales = p.invoices.filter((i) => i.direction === "SATIS");
  const purchases = p.invoices.filter((i) => i.direction === "ALIS");

  return (
    <>
      <Link href="/projeler" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-4" /> Projeler
      </Link>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{p.name}</h1>
            <ProjectStatusBadge status={p.status} />
          </div>
          <p className="text-sm text-muted-foreground">
            {p.contact ? (
              <Link href={`/cariler/${p.contact.id}`} className="hover:underline">
                {p.contact.name}
              </Link>
            ) : (
              "İç proje"
            )}
            {p.startDate && <> · başlangıç {formatDateTr(p.startDate)}</>}
            {p.dueDate && <> · teslim {formatDateTr(p.dueDate)}</>}
          </p>
        </div>
        {canWrite && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" className="h-9" render={<Link href={`/satislar/yeni?proje=${p.id}`} />}>
              <FilePlusIcon /> Satış Faturası
            </Button>
            <Button variant="outline" className="h-9" render={<Link href={`/satislar/yeni?yon=alis&proje=${p.id}`} />}>
              <FilePlusIcon /> Alış Faturası
            </Button>
            <Button variant="outline" className="h-9" render={<Link href={`/giderler?proje=${p.id}`} />}>
              <ReceiptIcon /> Gider
            </Button>
            <ProjectControls id={p.id} name={p.name} status={p.status} />
          </div>
        )}
      </div>

      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="project-figures">
          <StatCard label="Gelir (TL, KDV hariç)" value={formatMoney(f.revenueTry)} hint={`${sales.length} satış faturası`} />
          <StatCard label="Maliyet (TL)" value={formatMoney(f.costTry)} hint={`Alış ${formatMoney(f.invoiceCostTry)} · Gider ${formatMoney(f.expenseCostTry)}`} />
          <StatCard label="Net Kâr (TL)" value={formatMoney(f.profitTry)} tone={f.profitTry.startsWith("-") ? "danger" : "success"} />
          <StatCard label="Kâr Marjı" value={pct(f.marginPct)} hint={f.marginPct === null ? "Henüz onaylı gelir yok" : "Net kâr / gelir"} />
        </div>

        <Card>
          <CardContent className="space-y-3">
            <BudgetBar costTry={f.costTry} budgetTry={f.budgetTry} usedPct={f.budgetUsedPct} overBudget={f.overBudget} />
            {p.budgetAmount && p.currency !== "TRY" && (
              <p className="text-xs text-muted-foreground">
                Bütçe {formatMoney(p.budgetAmount, p.currency)} · güncel TCMB satış kuruyla TL&apos;ye çevrildi.
              </p>
            )}
            {f.draftInvoiceCount > 0 && (
              <p className="text-xs text-muted-foreground">{f.draftInvoiceCount} taslak fatura onaylanana kadar kârlılığa dahil edilmez.</p>
            )}
            {p.notes && <p className="text-sm whitespace-pre-line text-muted-foreground">{p.notes}</p>}
          </CardContent>
        </Card>

        <div className="grid gap-4 xl:grid-cols-2">
          <InvoiceTable title="Gelir · Satış Faturaları" rows={sales} empty="Projeye bağlı satış faturası yok." />
          <InvoiceTable title="Maliyet · Alış Faturaları" rows={purchases} empty="Projeye bağlı alış faturası yok." />
        </div>

        <Card className="py-0">
          <CardHeader className="pt-5">
            <CardTitle className="text-base">Maliyet · Giderler</CardTitle>
          </CardHeader>
          {p.expenses.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">Projeye bağlı gider yok.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-6">Tarih</TableHead>
                  <TableHead>Kategori / Açıklama</TableHead>
                  <TableHead>Durum</TableHead>
                  <TableHead className="pr-6 text-right">Net (TL)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {p.expenses.map((e) => (
                  <TableRow key={e.id} className={cn(!e.counted && "opacity-60")}>
                    <TableCell className="pl-6 text-sm tabular-nums">{formatDateTr(e.expenseDate)}</TableCell>
                    <TableCell className="text-sm">
                      <div className="flex items-center gap-1.5">
                        {e.categoryName} {e.isKkeg && <KkegBadge />}
                      </div>
                      {e.description && <div className="max-w-80 truncate text-xs text-muted-foreground">{e.description}</div>}
                    </TableCell>
                    <TableCell>
                      <ExpenseStatusBadge status={e.status as "ODENMEDI" | "KISMI_ODENDI" | "ODENDI" | "IPTAL"} />
                    </TableCell>
                    <TableCell className="pr-6 text-right font-medium tabular-nums">{formatMoney(e.netTry)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>

        {p.proposals.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Teklifler</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y text-sm">
                {p.proposals.map((x) => (
                  <li key={x.id} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                    <Link href={`/teklifler/${x.id}`} className="min-w-0 truncate hover:underline">
                      <span className="font-mono">{x.proposalNo}</span> · {x.title}
                    </Link>
                    <span className="flex shrink-0 items-center gap-2">
                      <ProposalStatusBadge status={x.status as "DRAFT" | "SENT" | "ACCEPTED" | "REJECTED" | "EXPIRED"} />
                      <span className="tabular-nums">{formatMoney(x.grandTotal, x.currency)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}

function InvoiceTable({ title, rows, empty }: { title: string; rows: Awaited<ReturnType<typeof getProject>>["invoices"]; empty: string }) {
  return (
    <Card className="py-0">
      <CardHeader className="pt-5">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      {rows.length === 0 ? (
        <p className="px-6 pb-6 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-6">Fatura</TableHead>
              <TableHead>Durum</TableHead>
              <TableHead className="pr-6 text-right">Matrah (TL)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((i) => (
              <TableRow key={i.id} className={cn("relative", !i.counted && "opacity-60")}>
                <TableCell className="py-2.5 pl-6">
                  <Link href={`/satislar/${i.id}`} className="font-mono text-sm after:absolute after:inset-0 hover:underline">
                    {i.invoiceNumber ?? "Taslak"}
                  </Link>
                  <div className="max-w-56 truncate text-xs text-muted-foreground">
                    {i.contactName} · {formatDateTr(i.issueDate)}
                  </div>
                </TableCell>
                <TableCell>
                  <InvoiceStatusBadge status={i.status as "TASLAK" | "ONAYLANDI" | "KISMI_ODENDI" | "ODENDI" | "IPTAL"} />
                </TableCell>
                <TableCell className="pr-6 text-right font-medium tabular-nums">{formatMoney(i.netTry)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Card>
  );
}

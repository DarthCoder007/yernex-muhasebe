import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/layout/page-header";
import { FormAlert } from "@/components/forms/form-alert";
import { KkegBadge } from "@/components/finance/status-badges";
import { PeriodPicker } from "@/components/reports/period-picker";
import { ExportButtons } from "@/components/reports/export-buttons";
import { getActor } from "@/lib/active-company";
import { ServiceError } from "@/lib/errors";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { formatDateTr } from "@/lib/labels";
import type { ReportSummary } from "@/lib/report-calc";
import { cn } from "@/lib/utils";
import { todayIstanbul } from "@/lib/validations/common";
import { getAccountantReport, type AccountantReport } from "@/services/report.service";
import { getCompanyInsights } from "@/services/company-insights.service";
import { CompanyInsightsCard } from "@/components/tax/company-insights-card";

export const metadata: Metadata = { title: "Mali Müşavir Raporları" };

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const tl = (v: string) => formatMoney(v);

export default async function ReportsPage({ searchParams }: PageProps<"/raporlar">) {
  const sp = await searchParams;
  const actor = await getActor();
  const today = todayIstanbul();

  let report: AccountantReport;
  let periodError: string | undefined;
  try {
    report = await getAccountantReport(actor, { from: str(sp.bas), to: str(sp.bit) });
  } catch (err) {
    if (!(err instanceof ServiceError) || err.code !== "VALIDATION") throw err;
    periodError = Object.values(err.fieldErrors ?? {}).flat()[0] ?? err.message;
    report = await getAccountantReport(actor, {});
  }
  const { period, summary: s } = report;
  const insights = await getCompanyInsights(actor);

  return (
    <>
      <PageHeader
        title="Mali Müşavir Raporları"
        description="Dönemsel satış, alış ve gider dökümü; KDV, stopaj ve KKEG icmali"
        actions={<ExportButtons from={period.from} to={period.to} />}
      />

      <div className="space-y-5">
        <PeriodPicker key={`${period.from}_${period.to}`} from={period.from} to={period.to} today={today} />
        {periodError && <FormAlert message={`${periodError} — içinde bulunulan ay gösteriliyor.`} />}

        <div className="print:hidden">
          <CompanyInsightsCard insights={insights} compact />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Mini label="Satış matrahı" value={tl(s.sales.netTry)} hint={`${s.sales.count} fatura`} />
          <Mini label="Alış & gider matrahı" value={tl(s.purchases.netTry)} hint={`${s.purchases.invoiceCount} fatura · ${s.purchases.expenseCount} gider`} />
          <Mini
            label={s.vat.kind === "ODENECEK" ? "Ödenecek KDV" : "Devreden KDV"}
            value={tl(s.vat.amount)}
            tone={s.vat.kind === "DEVREDEN" ? "success" : undefined}
            hint={`Hesaplanan ${tl(s.vat.outputVat)} − İndirilecek ${tl(s.vat.inputVat)}`}
          />
          <Mini label="KKEG toplamı" value={tl(s.kkeg.totalTry)} hint={`${s.kkeg.count} kayıt · KDV dahil`} />
        </div>

        <Tabs defaultValue="satislar">
          <TabsList>
            <TabsTrigger value="satislar">Satışlar ({report.sales.length})</TabsTrigger>
            <TabsTrigger value="alislar">Alışlar & Giderler ({report.purchases.length})</TabsTrigger>
            <TabsTrigger value="icmal">KDV & Stopaj Özeti</TabsTrigger>
          </TabsList>

          <TabsContent value="satislar">
            <Card className="py-0">
              {report.sales.length === 0 ? (
                <Empty text="Bu dönemde onaylı satış faturası yok." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="pl-6">Fatura No / ETTN</TableHead>
                      <TableHead>Tarih</TableHead>
                      <TableHead>Cari</TableHead>
                      <TableHead className="text-right">Matrah</TableHead>
                      <TableHead>KDV</TableHead>
                      <TableHead className="text-right">Hesaplanan KDV</TableHead>
                      <TableHead className="text-right">Tevkifat</TableHead>
                      <TableHead className="text-right">Stopaj</TableHead>
                      <TableHead className="pr-6 text-right">Genel Toplam (TL)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.sales.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="pl-6">
                          <Link href={`/satislar/${r.id}`} className="font-mono text-sm hover:underline">
                            {r.invoiceNumber}
                          </Link>
                          <div className="max-w-56 truncate font-mono text-[11px] text-muted-foreground">{r.ettn ?? r.type}</div>
                        </TableCell>
                        <TableCell className="text-sm tabular-nums">{formatDateTr(r.issueDate)}</TableCell>
                        <TableCell className="text-sm">
                          <div className="max-w-56 truncate">{r.contactName}</div>
                          <div className="font-mono text-[11px] text-muted-foreground">{r.taxNumber ?? "—"}</div>
                        </TableCell>
                        <Amount tl={r.netTry} doc={r.net} currency={r.currency} />
                        <TableCell className="text-xs text-muted-foreground">{r.vatRates}</TableCell>
                        <Amount tl={r.vatTry} doc={r.vat} currency={r.currency} />
                        <Amount tl={r.tevkifatTry} doc={r.tevkifat} currency={r.currency} mute />
                        <Amount tl={r.stopajTry} doc={r.stopaj} currency={r.currency} mute />
                        <Amount tl={r.grandTotalTry} doc={r.grandTotal} currency={r.currency} strong className="pr-6" />
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={3} className="pl-6 font-medium">Toplam (TL)</TableCell>
                      <TableCell className="text-right tabular-nums">{tl(s.sales.netTry)}</TableCell>
                      <TableCell />
                      <TableCell className="text-right tabular-nums">{tl(s.sales.outputVatTry)}</TableCell>
                      <TableCell className="text-right tabular-nums">{tl(s.sales.tevkifatTry)}</TableCell>
                      <TableCell className="text-right tabular-nums">{tl(s.sales.stopajTry)}</TableCell>
                      <TableCell className="pr-6 text-right font-semibold tabular-nums">{tl(s.sales.grandTotalTry)}</TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="alislar">
            <Card className="py-0">
              {report.purchases.length === 0 ? (
                <Empty text="Bu dönemde alış faturası veya gider yok." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="pl-6">Belge Tarihi</TableHead>
                      <TableHead>Kategori</TableHead>
                      <TableHead>Cari / Açıklama</TableHead>
                      <TableHead className="text-right">Net Tutar</TableHead>
                      <TableHead className="text-right">İndirilecek KDV</TableHead>
                      <TableHead className="text-right">Stopaj</TableHead>
                      <TableHead className="text-right">Toplam (TL)</TableHead>
                      <TableHead className="pr-6">KKEG</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.purchases.map((r) => (
                      <TableRow key={r.id} className={cn(r.isKkeg && "bg-rose-500/[0.03]")}>
                        <TableCell className="pl-6 text-sm tabular-nums">
                          {formatDateTr(r.date)}
                          <div className="font-mono text-[11px] text-muted-foreground">{r.documentNumber ?? ""}</div>
                        </TableCell>
                        <TableCell className="text-sm">
                          {r.category}
                          {r.kind === "GIDER" && <div className="text-[11px] text-muted-foreground">Gider · KDV {r.vatRates}</div>}
                          {r.kind === "ALIS_FATURASI" && <div className="text-[11px] text-muted-foreground">KDV {r.vatRates}</div>}
                        </TableCell>
                        <TableCell className="text-sm">
                          <div className="max-w-60 truncate">{r.contactName ?? r.description ?? "—"}</div>
                          {r.contactName && r.description && <div className="max-w-60 truncate text-[11px] text-muted-foreground">{r.description}</div>}
                        </TableCell>
                        <Amount tl={r.netTry} doc={r.net} currency={r.currency} />
                        <TableCell className="text-right text-sm tabular-nums">
                          {r.isKkeg ? (
                            <span className="text-muted-foreground" title={`KDV ${tl(r.vatTry)} indirilemez`}>
                              — <span className="text-[11px] line-through">{tl(r.vatTry)}</span>
                            </span>
                          ) : (
                            tl(r.deductibleVatTry)
                          )}
                        </TableCell>
                        <Amount tl={r.stopajTry} doc={r.stopaj} currency={r.currency} mute />
                        <Amount tl={r.totalTry} doc={r.total} currency={r.currency} strong />
                        <TableCell className="pr-6">{r.isKkeg ? <KkegBadge /> : <span className="text-xs text-muted-foreground">Hayır</span>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={3} className="pl-6 font-medium">Toplam (TL)</TableCell>
                      <TableCell className="text-right tabular-nums">{tl(s.purchases.netTry)}</TableCell>
                      <TableCell className="text-right tabular-nums">{tl(s.purchases.deductibleVatTry)}</TableCell>
                      <TableCell className="text-right tabular-nums">{tl(s.purchases.stopajTry)}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{tl(s.purchases.totalTry)}</TableCell>
                      <TableCell className="pr-6" />
                    </TableRow>
                  </TableFooter>
                </Table>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="icmal">
            <SummaryView s={s} />
          </TabsContent>
        </Tabs>

        <p className="text-xs text-muted-foreground">
          Onaylı (taslak/iptal hariç) faturalar ve iptal edilmemiş giderler dahildir; proformalar hariçtir. Tutarlar belge kuruyla TL&apos;ye
          çevrilmiştir. Bu rapor bilgilendirme amaçlıdır; beyannameler mali müşavir kontrolüyle verilmelidir.
        </p>
      </div>
    </>
  );
}

function SummaryView({ s }: { s: ReportSummary }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Hesaplanan KDV (Satışlar)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {s.sales.byRate.length === 0 && <p className="text-muted-foreground">Kayıt yok.</p>}
          {s.sales.byRate.map((r) => (
            <Line key={r.rate} label={`%${r.rate} · matrah ${tl(r.baseTry)}`} value={tl(r.vatTry)} />
          ))}
          <Line strong label="Toplam hesaplanan KDV" value={tl(s.sales.outputVatTry)} />
          <Line label="Alıcıya tevkif ettirilen KDV" value={`−${tl(s.sales.tevkifatTry)}`} />
          <Line strong label="Satıcıya kalan hesaplanan KDV" value={tl(s.sales.sellerVatTry)} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">İndirilecek KDV (Alışlar & Giderler)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {s.purchases.byRate.map((r) => (
            <Line key={r.rate} label={`%${r.rate} · matrah ${tl(r.baseTry)}`} value={tl(r.deductibleVatTry)} />
          ))}
          <Line label="Alış faturaları" value={tl(s.purchases.inputVatInvoicesTry)} />
          <Line label="Giderler (KKEG hariç)" value={tl(s.purchases.inputVatExpensesTry)} />
          <Line strong label="Toplam indirilecek KDV" value={tl(s.purchases.deductibleVatTry)} />
          <Line label="İndirilemeyen KDV (KKEG)" value={tl(s.purchases.nonDeductibleVatTry)} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">KDV Sonucu & Stopaj</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div
            className={cn(
              "flex items-center justify-between rounded-lg p-3",
              s.vat.kind === "ODENECEK" ? "bg-primary text-primary-foreground" : "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
            )}
          >
            <span className="font-medium">{s.vat.kind === "ODENECEK" ? "Ödenecek KDV (1 No'lu)" : "Sonraki döneme devreden KDV"}</span>
            <span className="text-lg font-semibold tabular-nums">{tl(s.vat.amount)}</span>
          </div>
          <Line label="Sorumlu sıfatıyla ödenecek KDV (2 No'lu · alış tevkifatı)" value={tl(s.purchases.tevkifatTry)} />
          <Line label="Satışlarda müşterilerce kesilen stopaj (mahsup)" value={tl(s.sales.stopajTry)} />
          <Line label="Alış ve giderlerde kesilen stopaj (muhtasar)" value={tl(s.purchases.stopajTry)} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">KKEG İcmali</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {s.kkeg.byCategory.length === 0 && <p className="text-muted-foreground">Bu dönemde KKEG kaydı yok.</p>}
          {s.kkeg.byCategory.map((c) => (
            <Line key={c.category} label={`${c.category} (${c.count})`} value={tl(c.totalTry)} />
          ))}
          <Line strong label="Toplam KKEG (KDV dahil)" value={tl(s.kkeg.totalTry)} />
          <p className="pt-1 text-xs text-muted-foreground">KKEG tutarları kurumlar/gelir vergisi matrahına eklenir; KDV&apos;leri indirilemez.</p>
        </CardContent>
      </Card>
    </div>
  );
}

function Amount({ tl: tlValue, doc, currency, strong, mute, className }: { tl: string; doc: string; currency: string; strong?: boolean; mute?: boolean; className?: string }) {
  const zero = Number(tlValue) === 0;
  return (
    <TableCell className={cn("text-right text-sm tabular-nums", className)}>
      <span className={cn(strong && "font-medium", mute && zero && "text-muted-foreground/60")}>{mute && zero ? "—" : tl(tlValue)}</span>
      {currency !== "TRY" && !zero && <div className="text-[11px] text-muted-foreground">{formatMoney(doc, currency as CurrencyCode)}</div>}
    </TableCell>
  );
}

function Mini({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "success" }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-xl font-semibold tabular-nums", tone === "success" && "text-emerald-700 dark:text-emerald-400")}>{value}</p>
      {hint && <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between gap-3", strong && "border-t pt-2 font-medium")}>
      <span className={strong ? "" : "text-muted-foreground"}>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="px-6 py-16 text-center text-sm text-muted-foreground">{text}</p>;
}

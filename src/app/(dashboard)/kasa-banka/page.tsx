import type { Metadata } from "next";
import { ArrowLeftRightIcon, ArrowRightIcon, BanknoteIcon, CreditCardIcon, LandmarkIcon, MonitorSmartphoneIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/layout/page-header";
import { AccountFormDialog } from "@/components/accounts/account-form-dialog";
import { TransferDialog } from "@/components/accounts/transfer-dialog";
import { getActor } from "@/lib/active-company";
import { ACCOUNT_TYPE_PLURAL, TRANSACTION_TYPE_LABEL, formatDateTr } from "@/lib/labels";
import { Decimal, formatMoney, formatRate, round2, type CurrencyCode } from "@/lib/money";
import { tryValuationRate } from "@/lib/fx";
import { formatIban } from "@/lib/validations/iban";
import { todayIstanbul } from "@/lib/validations/common";
import { cn } from "@/lib/utils";
import { getAccountsSummary, type AccountDTO } from "@/services/account.service";
import { listTransactions } from "@/services/transaction.service";
import { listExpenseCategories } from "@/services/expense.service";
import { ImportStatementDialog } from "@/components/accounts/import-statement-dialog";

export const metadata: Metadata = { title: "Kasa & Banka" };

const TYPE_ICON = {
  KASA: BanknoteIcon,
  BANKA: LandmarkIcon,
  KREDI_KARTI: CreditCardIcon,
  POS: MonitorSmartphoneIcon,
} as const;

const CURRENCY_NAME: Record<CurrencyCode, string> = { TRY: "Türk Lirası", USD: "ABD Doları", EUR: "Euro" };

export default async function AccountsPage() {
  const actor = await getActor();
  const [summary, transactions] = await Promise.all([getAccountsSummary(actor), listTransactions(actor, { limit: 15 })]);
  const { accounts, totalsByCurrency, totalTry, fx } = summary;
  const canWrite = actor.role !== "VIEWER";
  const categories = canWrite ? await listExpenseCategories(actor) : [];
  const groups = (["KASA", "BANKA", "KREDI_KARTI", "POS"] as const)
    .map((type) => ({ type, items: accounts.filter((a) => a.type === type) }))
    .filter((g) => g.items.length > 0);

  return (
    <>
      <PageHeader
        title="Kasa & Banka"
        description="Nakit, banka, kredi kartı ve POS hesaplarınızın güncel durumu"
        actions={
          canWrite && (
            <>
              <TransferDialog accounts={accounts} rates={fx.rates} today={todayIstanbul()} />
              <AccountFormDialog />
            </>
          )
        }
      />

      {/* Özet */}
      <div className="mb-8 grid gap-4 lg:grid-cols-4">
        <Card className="bg-primary text-primary-foreground ring-0">
          <CardHeader>
            <CardDescription className="text-primary-foreground/70">Net Nakit Pozisyonu (TL)</CardDescription>
            <CardTitle className="text-3xl font-semibold tabular-nums">{formatMoney(totalTry)}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-primary-foreground/60">
            {fx.source === "TCMB"
              ? `Dövizler TCMB döviz alış kuru ile · ${formatDateTr(fx.date)}`
              : "TCMB'ye ulaşılamadı — örnek kur kullanıldı"}
          </CardContent>
        </Card>
        {(["TRY", "USD", "EUR"] as const).map((c) => {
          const total = totalsByCurrency[c];
          const rate = tryValuationRate(c, fx.rates);
          return (
            <Card key={c}>
              <CardHeader>
                <CardDescription>{CURRENCY_NAME[c]}</CardDescription>
                <CardTitle className="text-2xl font-semibold tabular-nums">{formatMoney(total, c)}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground tabular-nums">
                {c === "TRY"
                  ? `${accounts.filter((a) => a.currency === "TRY").length} hesap`
                  : `≈ ${formatMoney(round2(new Decimal(total).mul(rate)))} · kur ${formatRate(rate)}`}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Hesap kartları */}
      <div className="space-y-8">
        {groups.map(({ type, items }) => {
          const Icon = TYPE_ICON[type];
          return (
            <section key={type} className="space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <Icon className="size-4" /> {ACCOUNT_TYPE_PLURAL[type]}
                <span className="text-xs">({items.length})</span>
              </h2>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {items.map((a) => (
                  <AccountCard
                    key={a.id}
                    account={a}
                    action={
                      canWrite && a.type !== "KASA" && a.isActive ? (
                        <ImportStatementDialog account={{ id: a.id, name: a.name, currency: a.currency }} categories={categories} />
                      ) : undefined
                    }
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>

      {/* Son hareketler */}
      <Card className="mt-10 pb-0">
        <CardHeader>
          <CardTitle className="text-base">Son Hareketler</CardTitle>
          <CardDescription>Tahsilat, ödeme ve virman kayıtları</CardDescription>
        </CardHeader>
        {transactions.length === 0 ? (
          <div className="grid place-items-center gap-2 border-t px-6 py-14 text-center">
            <ArrowLeftRightIcon className="size-6 text-muted-foreground/60" />
            <p className="text-sm text-muted-foreground">Henüz hareket yok.</p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-6">Tarih</TableHead>
                <TableHead>Tür</TableHead>
                <TableHead>Hesap</TableHead>
                <TableHead>Açıklama</TableHead>
                <TableHead className="text-right">Masraf</TableHead>
                <TableHead className="pr-6 text-right">Tutar</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {transactions.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="pl-6 tabular-nums">{formatDateTr(t.transactionDate)}</TableCell>
                  <TableCell>
                    <Badge variant={t.type === "VIRMAN" ? "secondary" : "outline"}>{TRANSACTION_TYPE_LABEL[t.type]}</Badge>
                  </TableCell>
                  <TableCell className="text-sm">
                    {t.targetAccount ? (
                      <span className="inline-flex items-center gap-1.5">
                        {t.account.name} <ArrowRightIcon className="size-3.5 text-muted-foreground" /> {t.targetAccount.name}
                      </span>
                    ) : (
                      <>
                        {t.account.name}
                        {t.contact && <span className="text-muted-foreground"> · {t.contact.name}</span>}
                      </>
                    )}
                  </TableCell>
                  <TableCell className="max-w-72 truncate text-sm text-muted-foreground">{t.description ?? "—"}</TableCell>
                  <TableCell className="text-right text-sm tabular-nums text-muted-foreground">
                    {new Decimal(t.fee).isZero() ? "—" : formatMoney(t.fee, t.currency)}
                  </TableCell>
                  <TableCell className="pr-6 text-right tabular-nums">
                    <span className={cn("font-medium", t.type === "TAHSILAT" && "text-emerald-700 dark:text-emerald-400", t.type === "ODEME" && "text-rose-700 dark:text-rose-400")}>
                      {formatMoney(t.amount, t.currency)}
                    </span>
                    {t.targetAmount && t.targetAccount && (
                      <div className="text-xs text-muted-foreground">→ {formatMoney(t.targetAmount, t.targetAccount.currency)}</div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </>
  );
}

function AccountCard({ account: a, action }: { account: AccountDTO; action?: React.ReactNode }) {
  const balance = new Decimal(a.currentBalance);
  const isCardDebt = a.type === "KREDI_KARTI" && balance.isNeg();
  return (
    <Card size="sm">
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <CardTitle className="truncate text-sm font-medium">{a.name}</CardTitle>
          <CardDescription className="truncate text-xs">{a.bankName ?? " "}</CardDescription>
        </div>
        <Badge variant="outline" className="shrink-0 font-mono text-[10px]">
          {a.currency}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-2">
        <div>
          {isCardDebt && <p className="text-xs text-muted-foreground">Kart borcu</p>}
          <p
            className={cn(
              "text-2xl font-semibold tabular-nums",
              (isCardDebt || (balance.isNeg() && a.type !== "KREDI_KARTI")) && "text-rose-700 dark:text-rose-400",
            )}
          >
            {formatMoney(isCardDebt ? balance.abs() : balance, a.currency)}
          </p>
        </div>
        <p className="truncate font-mono text-[11px] text-muted-foreground">{a.iban ? formatIban(a.iban) : " "}</p>
        {action}
      </CardContent>
    </Card>
  );
}

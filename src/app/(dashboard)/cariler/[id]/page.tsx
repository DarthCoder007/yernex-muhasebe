import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon, FileTextIcon, MailIcon, MapPinIcon, PhoneIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ContactFormDialog } from "@/components/contacts/contact-form-dialog";
import { DeleteContactButton } from "@/components/contacts/delete-contact-button";
import { formatBA, Money } from "@/components/finance/amounts";
import { getActor } from "@/lib/active-company";
import { ServiceError } from "@/lib/errors";
import { CONTACT_TYPE_LABEL, STATEMENT_KIND_LABEL, formatDateTr } from "@/lib/labels";
import { Decimal, formatMoney, formatRate } from "@/lib/money";
import { cn } from "@/lib/utils";
import { getContactStatement } from "@/services/contact.service";

export const metadata: Metadata = { title: "Cari Detay" };

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function ContactDetailPage({ params, searchParams }: PageProps<"/cariler/[id]">) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const actor = await getActor();

  let statement;
  try {
    statement = await getContactStatement(actor, id, { from: str(sp.baslangic), to: str(sp.bitis) });
  } catch (e) {
    if (e instanceof ServiceError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { contact: c, rows, totals, openingBalance, from, to } = statement;
  const balance = new Decimal(c.balance);
  const canWrite = actor.role !== "VIEWER";

  return (
    <>
      <Link
        href="/cariler"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" /> Cari Hesaplar
      </Link>

      <div className="mb-8 flex items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">{c.name}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{CONTACT_TYPE_LABEL[c.type]}</Badge>
            {c.isEInvoiceUser ? <Badge variant="secondary">e-Fatura mükellefi</Badge> : <Badge variant="ghost">e-Arşiv</Badge>}
            {c.taxNumber && (
              <span className="font-mono text-sm text-muted-foreground">
                {c.taxIdType} {c.taxNumber}
              </span>
            )}
          </div>
        </div>
        {canWrite && (
          <div className="flex gap-2">
            <ContactFormDialog contact={c} />
            <DeleteContactButton id={c.id} name={c.name} />
          </div>
        )}
      </div>

      <div className="grid gap-6 xl:grid-cols-[22rem_1fr]">
        {/* Sol sütun: bakiye + bilgiler */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardDescription>Güncel Bakiye</CardDescription>
              <CardTitle
                className={cn(
                  "text-3xl font-semibold tabular-nums",
                  balance.isPos() && "text-emerald-700 dark:text-emerald-400",
                  balance.isNeg() && "text-rose-700 dark:text-rose-400",
                )}
              >
                {formatMoney(balance.abs())}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {balance.isZero()
                ? "Hesap kapalı; açık borç veya alacak yok."
                : balance.isPos()
                  ? "Cari size borçlu — tahsil edilecek tutar (B)."
                  : "Cariye borçlusunuz — ödenecek tutar (A)."}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Cari Bilgileri</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <InfoRow label={c.taxIdType ?? "VKN/TCKN"} value={c.taxNumber} mono />
              <InfoRow label="Vergi Dairesi" value={c.taxOffice} />
              <Separator />
              <InfoRow icon={<MailIcon />} value={c.email} href={c.email ? `mailto:${c.email}` : undefined} />
              <InfoRow icon={<PhoneIcon />} value={c.phone} href={c.phone ? `tel:${c.phone.replace(/\s/g, "")}` : undefined} />
              <InfoRow
                icon={<MapPinIcon />}
                value={[c.address, [c.postalCode, c.district, c.city].filter(Boolean).join(" "), c.country !== "Türkiye" ? c.country : null]
                  .filter(Boolean)
                  .join(", ") || null}
              />
            </CardContent>
          </Card>
        </div>

        {/* Sağ sütun: ekstre */}
        <Card className="min-w-0 pb-0">
          <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
              <CardTitle className="text-base">Hesap Ekstresi</CardTitle>
              <CardDescription>Tutarlar TL karşılığıdır · B: Borç bakiyesi · A: Alacak bakiyesi</CardDescription>
            </div>
            {/* JS gerektirmeyen GET formu: tarih aralığı URL'e yazılır. */}
            <form className="flex items-end gap-2" action={`/cariler/${c.id}`}>
              <label className="grid gap-1 text-xs text-muted-foreground">
                Başlangıç
                <Input type="date" name="baslangic" defaultValue={from ?? ""} className="h-9 w-38" />
              </label>
              <label className="grid gap-1 text-xs text-muted-foreground">
                Bitiş
                <Input type="date" name="bitis" defaultValue={to ?? ""} className="h-9 w-38" />
              </label>
              <Button type="submit" variant="outline" className="h-9">
                Uygula
              </Button>
              {(from || to) && (
                <Link href={`/cariler/${c.id}`} className={buttonVariants({ variant: "ghost", className: "h-9" })}>
                  Temizle
                </Link>
              )}
            </form>
          </CardHeader>

          {rows.length === 0 && !from ? (
            <div className="grid place-items-center gap-2 border-t px-6 py-16 text-center">
              <FileTextIcon className="size-6 text-muted-foreground/60" />
              <p className="text-sm text-muted-foreground">
                {to ? "Seçilen aralıkta hareket yok." : "Bu cariye ait fatura, gider veya tahsilat/ödeme hareketi yok."}
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-6">Tarih</TableHead>
                  <TableHead>İşlem</TableHead>
                  <TableHead>Belge No</TableHead>
                  <TableHead>Açıklama</TableHead>
                  <TableHead className="text-right">Borç</TableHead>
                  <TableHead className="text-right">Alacak</TableHead>
                  <TableHead className="pr-6 text-right">Bakiye</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {from && (
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableCell className="pl-6 text-muted-foreground">{formatDateTr(from)}</TableCell>
                    <TableCell colSpan={5} className="font-medium">
                      Devreden bakiye
                    </TableCell>
                    <TableCell className="pr-6 text-right font-medium tabular-nums">{formatBA(openingBalance)}</TableCell>
                  </TableRow>
                )}
                {rows.map((r) => (
                  <TableRow key={`${r.kind}-${r.id}`}>
                    <TableCell className="pl-6 tabular-nums">{formatDateTr(r.date)}</TableCell>
                    <TableCell>
                      <Badge variant={r.kind === "TAHSILAT" || r.kind === "ODEME" ? "secondary" : "outline"}>
                        {STATEMENT_KIND_LABEL[r.kind]}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{r.documentNo ?? "—"}</TableCell>
                    <TableCell className="max-w-64">
                      <div className="truncate">{r.description ?? "—"}</div>
                      {r.currency !== "TRY" && (
                        <div className="text-xs text-muted-foreground tabular-nums">
                          {formatMoney(r.originalAmount, r.currency)} × {formatRate(r.exchangeRate)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Money value={r.debit} muteZero />
                    </TableCell>
                    <TableCell className="text-right">
                      <Money value={r.credit} muteZero />
                    </TableCell>
                    <TableCell className="pr-6 text-right font-medium tabular-nums">{formatBA(r.balance)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={4} className="pl-6 font-medium">
                    Toplam
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    <Money value={totals.debit} />
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    <Money value={totals.credit} />
                  </TableCell>
                  <TableCell className="pr-6 text-right font-semibold tabular-nums">
                    {formatBA(totals.closingBalance)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}

function InfoRow({
  label,
  icon,
  value,
  href,
  mono,
}: {
  label?: string;
  icon?: React.ReactNode;
  value: string | null;
  href?: string;
  mono?: boolean;
}) {
  const content = value ? (
    href ? (
      <a href={href} className="hover:underline">
        {value}
      </a>
    ) : (
      value
    )
  ) : (
    <span className="text-muted-foreground/60">—</span>
  );
  return (
    <div className={cn("flex gap-3", label && "justify-between")}>
      {icon && <span className="mt-0.5 text-muted-foreground [&_svg]:size-4">{icon}</span>}
      {label && <span className="text-muted-foreground">{label}</span>}
      <span className={cn("min-w-0 break-words", label && "text-right", mono && "font-mono")}>{content}</span>
    </div>
  );
}

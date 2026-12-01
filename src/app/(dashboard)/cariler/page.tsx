import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRightIcon, UsersIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/layout/page-header";
import { Pagination } from "@/components/layout/pagination";
import { ContactBalance } from "@/components/finance/amounts";
import { ContactFormDialog } from "@/components/contacts/contact-form-dialog";
import { ContactsToolbar } from "@/components/contacts/contacts-toolbar";
import { getActor } from "@/lib/active-company";
import { CONTACT_TYPE_LABEL } from "@/lib/labels";
import { listContacts } from "@/services/contact.service";

export const metadata: Metadata = { title: "Cari Hesaplar" };

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function ContactsPage({ searchParams }: PageProps<"/cariler">) {
  const sp = await searchParams;
  const tip = str(sp.tip);
  const type = tip === "musteri" ? "MUSTERI" : tip === "tedarikci" ? "TEDARIKCI" : undefined;
  const q = str(sp.q);

  const actor = await getActor();
  const data = await listContacts(actor, { type, q, page: str(sp.sayfa) });
  const filtered = !!(type || q);

  const hrefFor = (page: number) => {
    const p = new URLSearchParams();
    if (tip) p.set("tip", tip);
    if (q) p.set("q", q);
    if (page > 1) p.set("sayfa", String(page));
    const qs = p.toString();
    return qs ? `/cariler?${qs}` : "/cariler";
  };

  return (
    <>
      <PageHeader
        title="Cari Hesaplar"
        description="Müşteri ve tedarikçi kartları, güncel bakiyeler ve hesap ekstreleri"
        actions={<ContactFormDialog defaultType={type} />}
      />

      <div className="space-y-4">
        <ContactsToolbar />

        <Card className="py-0">
          {data.items.length === 0 ? (
            <div className="grid place-items-center gap-3 px-6 py-20 text-center">
              <span className="grid size-11 place-items-center rounded-full bg-muted">
                <UsersIcon className="size-5 text-muted-foreground" />
              </span>
              <div className="space-y-1">
                <p className="font-medium">{filtered ? "Sonuç bulunamadı" : "Henüz cari kart yok"}</p>
                <p className="text-sm text-muted-foreground">
                  {filtered
                    ? "Filtreleri veya arama terimini değiştirmeyi deneyin."
                    : "İlk müşteri veya tedarikçinizi ekleyerek başlayın."}
                </p>
              </div>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-6">Unvan</TableHead>
                  <TableHead>Tip</TableHead>
                  <TableHead>İletişim</TableHead>
                  <TableHead>Vergi Dairesi</TableHead>
                  <TableHead className="text-right">Bakiye</TableHead>
                  <TableHead className="w-10 pr-6" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((c) => (
                  <TableRow key={c.id} className="group relative">
                    <TableCell className="py-3 pl-6">
                      {/* Satırın tamamı tıklanabilir: link'in ::after katmanı satırı kaplar. */}
                      <Link
                        href={`/cariler/${c.id}`}
                        className="font-medium after:absolute after:inset-0 after:content-[''] hover:underline"
                      >
                        {c.name}
                      </Link>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                        {c.taxNumber ? (
                          <span className="font-mono">
                            {c.taxIdType} {c.taxNumber}
                          </span>
                        ) : (
                          <span>VKN/TCKN yok</span>
                        )}
                        {c.isEInvoiceUser && (
                          <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                            e-Fatura
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{CONTACT_TYPE_LABEL[c.type]}</Badge>
                    </TableCell>
                    <TableCell className="text-sm">
                      <div className="max-w-56 truncate">{c.email ?? "—"}</div>
                      <div className="text-xs text-muted-foreground">{c.phone ?? ""}</div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{c.taxOffice ?? "—"}</TableCell>
                    <TableCell className="text-right">
                      <ContactBalance value={c.balance} />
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

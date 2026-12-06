import type { Metadata } from "next";
import { ExternalLinkIcon, FileTextIcon, FolderLockIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/layout/page-header";
import { ListToolbar, StatCard } from "@/components/layout/list-toolbar";
import { ExpiryBadge } from "@/components/finance/status-badges";
import { DocumentUploadDialog } from "@/components/documents/document-upload-dialog";
import { DeleteDocumentButton } from "@/components/documents/delete-document-button";
import { getActor } from "@/lib/active-company";
import { formatDateTr } from "@/lib/labels";
import { listContactOptions } from "@/services/contact.service";
import { DOCUMENT_CATEGORY_OPTIONS, listDocuments } from "@/services/document.service";

export const metadata: Metadata = { title: "Evrak Kasası" };

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function DocumentVaultPage({ searchParams }: PageProps<"/evrak-kasasi">) {
  const sp = await searchParams;
  const kategori = str(sp.kategori);
  const durum = str(sp.durum);
  const actor = await getActor();
  const canWrite = actor.role !== "VIEWER";
  const [{ items, stats }, contacts] = await Promise.all([
    listDocuments(actor, { category: kategori, durum }),
    canWrite ? listContactOptions(actor) : Promise.resolve([]),
  ]);
  const filtered = !!(kategori || durum);

  return (
    <>
      <PageHeader
        title="Evrak Kasası"
        description="Kuruluş evrakları, vergi levhası, imza sirküleri, sözleşmeler · bitiş tarihi hatırlatmaları"
        actions={canWrite && <DocumentUploadDialog contacts={contacts} />}
      />

      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard label="Toplam Evrak" value={String(stats.total)} />
          <StatCard
            label="30 Gün İçinde Dolacak"
            value={String(stats.expiring)}
            hint={stats.expiring ? "Bildirim zilinde ve YERNEX AI'da" : "Yaklaşan bitiş yok"}
            tone={stats.expiring ? "danger" : undefined}
          />
          <StatCard label="Süresi Dolmuş" value={String(stats.expired)} tone={stats.expired ? "danger" : undefined} />
        </div>

        <ListToolbar
          tabs={{
            param: "durum",
            options: [
              { value: "", label: "Tümü" },
              { value: "yaklasan", label: "Yaklaşan bitiş" },
              { value: "dolmus", label: "Süresi dolmuş" },
            ],
          }}
          filters={[{ param: "kategori", label: "Tüm kategoriler", options: DOCUMENT_CATEGORY_OPTIONS }]}
        />

        <Card className="py-0">
          {items.length === 0 ? (
            <div className="grid place-items-center gap-3 px-6 py-20 text-center">
              <span className="grid size-11 place-items-center rounded-full bg-muted">
                <FolderLockIcon className="size-5 text-muted-foreground" />
              </span>
              <div className="space-y-1">
                <p className="font-medium">{filtered ? "Sonuç bulunamadı" : "Evrak kasası boş"}</p>
                <p className="text-sm text-muted-foreground">
                  {filtered ? "Filtreleri değiştirmeyi deneyin." : "Sözleşme ve resmi evraklarınızı yükleyin; bitiş tarihleri yaklaşınca hatırlatalım."}
                </p>
              </div>
            </div>
          ) : (
            <Table data-testid="document-table">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-6">Evrak</TableHead>
                  <TableHead>Kategori</TableHead>
                  <TableHead>Cari</TableHead>
                  <TableHead>Bitiş</TableHead>
                  <TableHead className="w-10 pr-6" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="py-3 pl-6">
                      <a href={d.fileUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-medium hover:underline">
                        {d.isExternal ? <ExternalLinkIcon className="size-3.5 text-muted-foreground" /> : <FileTextIcon className="size-3.5 text-muted-foreground" />}
                        {d.title}
                      </a>
                      <div className="mt-0.5 max-w-80 truncate text-xs text-muted-foreground">
                        {d.issueDate ? `Düzenleme ${formatDateTr(d.issueDate)}` : "Düzenleme tarihi yok"}
                        {d.notes && <> · {d.notes}</>}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">{d.categoryLabel}</TableCell>
                    <TableCell className="max-w-48 truncate text-sm">{d.contact?.name ?? "—"}</TableCell>
                    <TableCell className="text-sm tabular-nums">
                      <div className="flex flex-col items-start gap-1">
                        {d.expiryDate ? formatDateTr(d.expiryDate) : "—"}
                        <ExpiryBadge state={d.expiry.state} label={d.expiry.label} />
                      </div>
                    </TableCell>
                    <TableCell className="pr-6">{canWrite && <DeleteDocumentButton id={d.id} title={d.title} />}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}

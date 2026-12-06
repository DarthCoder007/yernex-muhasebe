/**
 * V3-3 · Şirket evrak & sözleşme kasası.
 *
 * Dosyalar `storage/documents/<şirket>/` altında tutulur ve yalnızca yetki kontrollü
 * `/api/v1/documents/:id/file` üzerinden sunulur (alternatif: harici https bağlantısı).
 * Bitişi 30 gün içinde olan (veya son 30 günde dolmuş) evraklar bildirim zilinde ve YERNEX AI bağlamında görünür.
 */
import type { CompanyDocument, DocumentCategory as DbDocumentCategory } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { dateOnlyToDate, todayIstanbul } from "@/lib/validations/common";
import { documentSchema } from "@/lib/validations/document";
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABEL,
  EXPIRED_NOTICE_DAYS,
  EXPIRY_WINDOW_DAYS,
  documentExpiry,
  expiryLabel,
  type DocumentCategory,
  type ExpiryState,
} from "@/lib/documents/expiry";
import { MAX_DOCUMENT_BYTES, STORAGE_PREFIX, deleteStoredFile, readStoredFile, saveStoredFile } from "@/lib/storage";
import { authorize, parseOrThrow, type Actor } from "./context";

export type DocumentDTO = {
  id: string;
  title: string;
  category: DocumentCategory;
  categoryLabel: string;
  contact: { id: string; name: string } | null;
  /** Görüntüleme adresi: yüklenen dosya için yetkili API yolu, harici bağlantı için URL */
  fileUrl: string;
  isExternal: boolean;
  fileName: string | null;
  fileSize: number | null;
  issueDate: string | null;
  expiryDate: string | null;
  expiry: { state: ExpiryState; daysLeft: number | null; label: string };
  notes: string | null;
  createdAt: string;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);
const include = { contact: { select: { id: true, name: true } } } as const;

function toDTO(d: CompanyDocument & { contact: { id: string; name: string } | null }, today: string): DocumentDTO {
  const expiryDate = d.expiryDate ? iso(d.expiryDate) : null;
  const ex = documentExpiry(expiryDate, today);
  const stored = d.fileUrl.startsWith(STORAGE_PREFIX);
  return {
    id: d.id,
    title: d.title,
    category: d.category,
    categoryLabel: DOCUMENT_CATEGORY_LABEL[d.category],
    contact: d.contact,
    fileUrl: stored ? `/api/v1/documents/${d.id}/file` : d.fileUrl,
    isExternal: !stored,
    fileName: d.fileName,
    fileSize: d.fileSize,
    issueDate: d.issueDate ? iso(d.issueDate) : null,
    expiryDate,
    expiry: { ...ex, label: expiryLabel(ex.daysLeft) },
    notes: d.notes,
    createdAt: d.createdAt.toISOString(),
  };
}

export type DocumentListQuery = { category?: string; durum?: string };
export type DocumentStats = { total: number; expiring: number; expired: number };

export async function listDocuments(actor: Actor, query: DocumentListQuery = {}): Promise<{ items: DocumentDTO[]; stats: DocumentStats }> {
  await authorize(actor, "read");
  const today = todayIstanbul();
  const rows = await prisma.companyDocument.findMany({
    where: { companyId: actor.companyId },
    include,
    orderBy: [{ createdAt: "desc" }],
    take: 1000,
  });
  const all = rows.map((r) => toDTO(r, today));
  // Yaklaşan bitişler üstte, sonra en yeni kayıtlar
  all.sort((a, b) => rank(a) - rank(b) || (a.expiry.daysLeft ?? 0) - (b.expiry.daysLeft ?? 0));
  const category = query.category?.toUpperCase();
  const durum = query.durum?.toLowerCase();
  const items = all.filter(
    (d) =>
      (!category || d.category === category) &&
      (!durum || (durum === "yaklasan" && d.expiry.state === "EXPIRING") || (durum === "dolmus" && d.expiry.state === "EXPIRED")),
  );
  return {
    items,
    stats: {
      total: all.length,
      expiring: all.filter((d) => d.expiry.state === "EXPIRING").length,
      expired: all.filter((d) => d.expiry.state === "EXPIRED").length,
    },
  };
}

function rank(d: DocumentDTO) {
  return d.expiry.state === "EXPIRING" ? 0 : d.expiry.state === "EXPIRED" ? 1 : 2;
}

async function findOwned(actor: Actor, id: string) {
  const d = await prisma.companyDocument.findFirst({ where: { id, companyId: actor.companyId }, include });
  if (!d) throw new ServiceError("NOT_FOUND", "Evrak bulunamadı.");
  return d;
}

export async function getDocument(actor: Actor, id: string): Promise<DocumentDTO> {
  await authorize(actor, "read");
  return toDTO(await findOwned(actor, id), todayIstanbul());
}

/** Dosya (multipart `file`) veya harici `fileUrl` ile evrak kaydı. */
export async function createDocument(actor: Actor, input: unknown, file?: File | null): Promise<DocumentDTO> {
  await authorize(actor, "write");
  const d = parseOrThrow(documentSchema, input);
  const hasFile = !!file && file.size > 0;
  if (!hasFile && !d.fileUrl) {
    throw new ServiceError("VALIDATION", "Bir dosya yükleyin veya https bağlantısı girin.", { file: ["Dosya seçin"] });
  }
  if (d.contactId) {
    const c = await prisma.contact.findFirst({ where: { id: d.contactId, companyId: actor.companyId, deletedAt: null }, select: { id: true } });
    if (!c) throw new ServiceError("NOT_FOUND", "Cari bulunamadı.", { contactId: ["Cari bulunamadı"] });
  }

  // Dosya DB kaydından önce yazılır; DB işlemi başarısız olursa silinir.
  const key = hasFile ? await saveStoredFile(actor.companyId, file!, { folder: "documents", maxBytes: MAX_DOCUMENT_BYTES, field: "file" }) : null;
  try {
    const created = await prisma.companyDocument.create({
      data: {
        companyId: actor.companyId,
        contactId: d.contactId,
        title: d.title,
        category: d.category as DbDocumentCategory,
        fileUrl: key ?? d.fileUrl!,
        fileName: hasFile ? file!.name.slice(0, 200) || null : null,
        fileSize: hasFile ? file!.size : null,
        issueDate: d.issueDate ? dateOnlyToDate(d.issueDate) : null,
        expiryDate: d.expiryDate ? dateOnlyToDate(d.expiryDate) : null,
        notes: d.notes,
        createdById: actor.userId,
      },
      include,
    });
    return toDTO(created, todayIstanbul());
  } catch (e) {
    await deleteStoredFile(key);
    throw e;
  }
}

export async function deleteDocument(actor: Actor, id: string) {
  await authorize(actor, "write");
  const d = await findOwned(actor, id);
  await prisma.companyDocument.delete({ where: { id: d.id } });
  await deleteStoredFile(d.fileUrl);
  return { id: d.id, deleted: true };
}

/** Yüklenen evrak dosyasını yetki kontrolüyle döndürür. */
export async function getDocumentFile(actor: Actor, id: string) {
  await authorize(actor, "read");
  const d = await prisma.companyDocument.findFirst({ where: { id, companyId: actor.companyId }, select: { fileUrl: true, fileName: true } });
  if (!d?.fileUrl.startsWith(STORAGE_PREFIX)) throw new ServiceError("NOT_FOUND", "Evrak dosyası bulunamadı.");
  return { ...(await readStoredFile(d.fileUrl)), fileName: d.fileName };
}

export type ExpiringDocument = { id: string; title: string; category: DocumentCategory; expiryDate: string; daysLeft: number; contactName: string | null };

/**
 * Bildirim zili ve YERNEX AI için: bitişi önümüzdeki 30 gün içinde olan veya son 30 günde dolmuş evraklar.
 * (Yetki kontrolü çağıran servistedir.)
 */
export async function getExpiringDocuments(companyId: string, today = todayIstanbul()): Promise<ExpiringDocument[]> {
  const t = dateOnlyToDate(today);
  const from = new Date(t.getTime() - EXPIRED_NOTICE_DAYS * 86_400_000);
  const to = new Date(t.getTime() + EXPIRY_WINDOW_DAYS * 86_400_000);
  const rows = await prisma.companyDocument.findMany({
    where: { companyId, expiryDate: { gte: from, lte: to } },
    select: { id: true, title: true, category: true, expiryDate: true, contact: { select: { name: true } } },
    orderBy: { expiryDate: "asc" },
    take: 50,
  });
  return rows.map((r) => {
    const expiryDate = iso(r.expiryDate!);
    return {
      id: r.id,
      title: r.title,
      category: r.category,
      expiryDate,
      daysLeft: documentExpiry(expiryDate, today).daysLeft!,
      contactName: r.contact?.name ?? null,
    };
  });
}

export const DOCUMENT_CATEGORY_OPTIONS = DOCUMENT_CATEGORIES.map((c) => ({ value: c, label: DOCUMENT_CATEGORY_LABEL[c] }));

import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { ServiceError } from "@/lib/errors";

/**
 * Fiş/fatura görselleri ve şirket evrakları için yerel dosya deposu.
 * Dosyalar herkese açık `public/` yerine `storage/` altında tutulur ve yalnızca
 * yetki kontrollü API (`/api/v1/expenses/:id/receipt`) üzerinden sunulur.
 *
 * NOT: Sunucusuz (Vercel vb.) ortamlarda dosya sistemi kalıcı değildir; üretimde
 * bu modülün arayüzü korunarak Supabase Storage / S3'e taşınmalıdır.
 */

// Çalışma zamanı yolu: derleme izleyicisinin (NFT) tüm projeyi çıktıya eklememesi için izlemeden hariç tutulur.
const ROOT = path.resolve(/* turbopackIgnore: true */ process.env.STORAGE_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), "storage"));
export const STORAGE_PREFIX = "storage:";
export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;

const SIGNATURES: { mime: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { mime: "image/jpeg", ext: "jpg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/png", ext: "png", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/webp", ext: "webp", test: (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" },
  { mime: "application/pdf", ext: "pdf", test: (b) => b.subarray(0, 5).toString() === "%PDF-" },
];

/** Dosya türünü uzantıya/Content-Type'a değil içeriğin ilk baytlarına göre belirler. */
export function sniffReceiptType(buf: Buffer): { mime: string; ext: string } | null {
  const s = SIGNATURES.find((x) => x.test(buf));
  return s ? { mime: s.mime, ext: s.ext } : null;
}

function sniff(buf: Buffer) {
  return SIGNATURES.find((s) => s.test(buf)) ?? null;
}

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

/**
 * Yetki kontrollü depoya dosya yazar (fiş: `receipts/`, evrak: `documents/`).
 * Tür, uzantıya değil içeriğin imzasına göre belirlenir (JPG, PNG, WEBP, PDF).
 */
export async function saveStoredFile(
  companyId: string,
  file: File,
  opts: { folder: "receipts" | "documents"; maxBytes: number; field: string },
): Promise<string> {
  const mb = Math.round(opts.maxBytes / 1024 / 1024);
  if (file.size === 0) throw new ServiceError("VALIDATION", "Dosya boş.", { [opts.field]: ["Dosya boş"] });
  if (file.size > opts.maxBytes) {
    throw new ServiceError("VALIDATION", `Dosya en fazla ${mb} MB olabilir.`, { [opts.field]: [`Dosya en fazla ${mb} MB olabilir`] });
  }
  const buf = Buffer.from(await file.arrayBuffer());
  const kind = sniff(buf);
  if (!kind) {
    throw new ServiceError("VALIDATION", "Yalnızca JPG, PNG, WEBP veya PDF yüklenebilir.", {
      [opts.field]: ["Desteklenmeyen dosya türü"],
    });
  }
  // companyId cuid'dir; yine de yol enjeksiyonuna karşı yalnızca güvenli karakterlere izin ver.
  const safeCompany = companyId.replace(/[^a-zA-Z0-9_-]/g, "");
  const rel = path.posix.join(opts.folder, safeCompany, `${randomUUID()}.${kind.ext}`);
  const abs = path.join(ROOT, rel);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, buf);
  return `${STORAGE_PREFIX}${rel}`;
}

export function saveReceipt(companyId: string, file: File): Promise<string> {
  return saveStoredFile(companyId, file, { folder: "receipts", maxBytes: MAX_RECEIPT_BYTES, field: "receipt" });
}

function resolveKey(key: string) {
  if (!key.startsWith(STORAGE_PREFIX)) throw new ServiceError("NOT_FOUND", "Dosya bulunamadı.");
  const abs = path.resolve(ROOT, key.slice(STORAGE_PREFIX.length));
  if (!abs.startsWith(path.resolve(ROOT) + path.sep)) throw new ServiceError("NOT_FOUND", "Dosya bulunamadı.");
  return abs;
}

export async function readReceipt(key: string): Promise<{ body: Buffer; mime: string }> {
  try {
    const body = await readFile(resolveKey(key));
    return { body, mime: sniff(body)?.mime ?? "application/octet-stream" };
  } catch (e) {
    if (e instanceof ServiceError) throw e;
    throw new ServiceError("NOT_FOUND", "Dosya bulunamadı.");
  }
}

export async function deleteReceipt(key: string | null | undefined) {
  if (!key?.startsWith(STORAGE_PREFIX)) return;
  await unlink(resolveKey(key)).catch(() => undefined);
}

/** Genel adlar (evrak kasası): fiş fonksiyonlarıyla aynı davranış. */
export const readStoredFile = readReceipt;
export const deleteStoredFile = deleteReceipt;

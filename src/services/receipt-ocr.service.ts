import "server-only";
/**
 * V2.1-B1 · Fiş / fatura fotoğrafından gider alanlarını çıkarır.
 *
 * - Yazma yetkisi gerekir (VIEWER ve denetim görünümü kapalı).
 * - Dosya türü içerikten (magic bytes) belirlenir: JPG, PNG, WEBP veya PDF; en fazla 5 MB.
 * - `llmEnabled()` (ANTHROPIC_API_KEY var ve YERNEX_AI_OFFLINE kapalı) değilse istek Claude'a gitmez:
 *   `status: "UNAVAILABLE"` ve kullanıcı dostu mesaj döner, arayüz formu elle doldurmaya devam eder.
 * - Dosya burada SAKLANMAZ; kullanıcı formu kaydettiğinde aynı dosya fiş eki olarak yüklenir.
 */
import { ServiceError } from "@/lib/errors";
import { MAX_RECEIPT_BYTES, sniffReceiptType } from "@/lib/storage";
import { todayIstanbul } from "@/lib/validations/common";
import { matchSupplier, normalizeReceipt, type ReceiptScanResult } from "@/lib/receipt/receipt-parse";
import { authorize, type Actor } from "./context";
import { llmEnabled } from "./ai-llm";
import { extractReceiptWithClaude, type VisionMime } from "./ai-vision";
import { listExpenseCategories } from "./expense.service";
import { listContactOptions } from "./contact.service";

export type ReceiptScanResponse =
  | { status: "OK"; mode: "AI_VISION"; result: ReceiptScanResult; supplier: { id: string; name: string } | null }
  | { status: "UNAVAILABLE" | "FAILED"; mode: "NONE"; message: string; result: null; supplier: null };

export const RECEIPT_SCAN_UNAVAILABLE =
  "AI Vision şu an kapalı (API anahtarı yok veya çevrimdışı mod). Fiş eklendi; alanları elle doldurabilirsiniz.";
export const RECEIPT_SCAN_FAILED = "Belge okunamadı. Daha net, düz ve iyi aydınlatılmış bir fotoğrafla tekrar deneyin ya da alanları elle doldurun.";

/** Şirket başına saatlik tarama sınırı (süreç içi; maliyet koruması). */
export const RECEIPT_SCAN_HOURLY_LIMIT = 60;
const scanLog = new Map<string, number[]>();
function checkRate(companyId: string, now = Date.now()) {
  const recent = (scanLog.get(companyId) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= RECEIPT_SCAN_HOURLY_LIMIT) {
    throw new ServiceError("RATE_LIMITED", `Saatlik fiş tarama sınırına (${RECEIPT_SCAN_HOURLY_LIMIT}) ulaşıldı. Biraz sonra tekrar deneyin.`);
  }
  recent.push(now);
  scanLog.set(companyId, recent);
}

export async function scanReceipt(actor: Actor, file: File | null | undefined): Promise<ReceiptScanResponse> {
  await authorize(actor, "write");
  if (!file || file.size === 0) throw new ServiceError("VALIDATION", "Bir fiş / fatura görseli seçin.", { file: ["Dosya seçin"] });
  if (file.size > MAX_RECEIPT_BYTES) {
    throw new ServiceError("VALIDATION", "Dosya en fazla 5 MB olabilir.", { file: ["Dosya en fazla 5 MB olabilir"] });
  }
  const buf = Buffer.from(await file.arrayBuffer());
  const kind = sniffReceiptType(buf);
  if (!kind) throw new ServiceError("VALIDATION", "Yalnızca JPG, PNG, WEBP veya PDF okunabilir.", { file: ["Desteklenmeyen dosya türü"] });

  if (!llmEnabled()) return { status: "UNAVAILABLE", mode: "NONE", message: RECEIPT_SCAN_UNAVAILABLE, result: null, supplier: null };
  checkRate(actor.companyId);

  const today = todayIstanbul();
  const [categories, suppliers] = await Promise.all([listExpenseCategories(actor), listContactOptions(actor, "TEDARIKCI")]);
  const raw = await extractReceiptWithClaude({ data: buf, mime: kind.mime as VisionMime }, { categories: categories.map((c) => c.name), today });
  if (!raw) return { status: "FAILED", mode: "NONE", message: RECEIPT_SCAN_FAILED, result: null, supplier: null };

  const result = normalizeReceipt(raw, { categories, today });
  const supplier = matchSupplier(result, suppliers);
  return { status: "OK", mode: "AI_VISION", result, supplier: supplier ? { id: supplier.id, name: supplier.name } : null };
}

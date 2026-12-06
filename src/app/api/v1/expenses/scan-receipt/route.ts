import { readBody, withActor } from "@/lib/api/handler";
import { scanReceipt } from "@/services/receipt-ocr.service";

/**
 * POST /api/v1/expenses/scan-receipt — multipart/form-data, `file` alanında JPG/PNG/WEBP/PDF (en fazla 5 MB).
 * Yanıt: `{ status: "OK", result, supplier }` ya da AI kapalı / okunamadıysa `{ status: "UNAVAILABLE" | "FAILED", message }`.
 * Dosya saklanmaz; gider kaydında `receipt` olarak ayrıca gönderilir.
 */
export async function POST(req: Request) {
  return withActor(async (actor) => {
    const { files } = await readBody(req);
    return scanReceipt(actor, files.file ?? files.receipt ?? null);
  });
}

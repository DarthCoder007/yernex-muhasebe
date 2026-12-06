import { readBody, searchParamsOf, withActor } from "@/lib/api/handler";
import { createDocument, listDocuments } from "@/services/document.service";

/** GET /api/v1/documents?category=KIRA_KONTRATI&durum=yaklasan|dolmus — evraklar + bitiş istatistikleri. */
export async function GET(req: Request) {
  return withActor((actor) => listDocuments(actor, searchParamsOf(req)));
}

/**
 * POST /api/v1/documents — multipart: `file` (JPG/PNG/WEBP/PDF, en fazla 10 MB) + alanlar,
 * veya JSON: `{ title, category, fileUrl: "https://…", contactId?, issueDate?, expiryDate?, notes? }`
 */
export async function POST(req: Request) {
  return withActor(async (actor) => {
    const { body, files } = await readBody(req);
    return createDocument(actor, body, files.file ?? null);
  }, { status: 201 });
}

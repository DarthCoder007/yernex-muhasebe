import { fail, resolveActor } from "@/lib/api/handler";
import { getDocumentFile } from "@/services/document.service";

/** GET /api/v1/documents/:id/file — yüklenen evrak dosyası (yetki kontrollü) */
export async function GET(_req: Request, ctx: RouteContext<"/api/v1/documents/[id]/file">) {
  try {
    const { id } = await ctx.params;
    const { body, mime, fileName } = await getDocumentFile(await resolveActor(), id);
    const ascii = (fileName ?? "evrak").replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "");
    return new Response(new Uint8Array(body), {
      headers: {
        "content-type": mime,
        "content-disposition": `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName ?? "evrak")}`,
        "cache-control": "private, max-age=300",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (err) {
    return fail(err);
  }
}

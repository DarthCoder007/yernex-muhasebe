import { withActor } from "@/lib/api/handler";
import { deleteDocument, getDocument } from "@/services/document.service";

type Ctx = RouteContext<"/api/v1/documents/[id]">;

/** GET /api/v1/documents/:id */
export async function GET(_: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => getDocument(actor, id));
}

/** DELETE /api/v1/documents/:id — kaydı ve yüklenen dosyayı siler. */
export async function DELETE(_: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => deleteDocument(actor, id));
}

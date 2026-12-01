import { searchParamsOf, withActor } from "@/lib/api/handler";
import { getContactStatement } from "@/services/contact.service";

/** GET /api/v1/contacts/:id/statement?from=YYYY-MM-DD&to=YYYY-MM-DD → hesap ekstresi (TL) */
export async function GET(req: Request, ctx: RouteContext<"/api/v1/contacts/[id]/statement">) {
  const { id } = await ctx.params;
  const { from, to } = searchParamsOf(req);
  return withActor((actor) => getContactStatement(actor, id, { from, to }));
}

import { readBody, withActor } from "@/lib/api/handler";
import { linkRecordToProject } from "@/services/project-link";

/** PATCH /api/v1/invoices/:id/project — `{ projectId: string | null }` geçmiş faturayı projeye bağlar / bağlantıyı kaldırır. */
export async function PATCH(req: Request, ctx: RouteContext<"/api/v1/invoices/[id]/project">) {
  const { id } = await ctx.params;
  return withActor(async (actor) => linkRecordToProject(actor, "invoice", id, (await readBody(req)).body));
}

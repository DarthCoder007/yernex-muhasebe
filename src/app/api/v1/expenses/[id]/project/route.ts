import { readBody, withActor } from "@/lib/api/handler";
import { linkRecordToProject } from "@/services/project-link";

/** PATCH /api/v1/expenses/:id/project — `{ projectId: string | null }` geçmiş gideri projeye bağlar / bağlantıyı kaldırır. */
export async function PATCH(req: Request, ctx: RouteContext<"/api/v1/expenses/[id]/project">) {
  const { id } = await ctx.params;
  return withActor(async (actor) => linkRecordToProject(actor, "expense", id, (await readBody(req)).body));
}

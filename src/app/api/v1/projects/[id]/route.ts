import { readBody, withActor } from "@/lib/api/handler";
import { deleteProject, getProject, updateProjectStatus } from "@/services/project.service";

type Ctx = RouteContext<"/api/v1/projects/[id]">;

/** GET /api/v1/projects/:id — kârlılık + bağlı fatura, gider ve tekliflerin kırılımı. */
export async function GET(_: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => getProject(actor, id));
}

/** PATCH /api/v1/projects/:id — `{ status: "PLANNING" | "ACTIVE" | "ON_HOLD" | "COMPLETED" }` */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor(async (actor) => updateProjectStatus(actor, id, (await readBody(req)).body));
}

/** DELETE /api/v1/projects/:id — projeyi siler; bağlı belgeler kalır, yalnızca bağlantı kaldırılır. */
export async function DELETE(_: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => deleteProject(actor, id));
}

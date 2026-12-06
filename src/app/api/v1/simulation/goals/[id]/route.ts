import { withActor } from "@/lib/api/handler";
import { deleteGoal } from "@/services/simulation.service";

/** DELETE /api/v1/simulation/goals/:id */
export async function DELETE(_: Request, ctx: RouteContext<"/api/v1/simulation/goals/[id]">) {
  const { id } = await ctx.params;
  return withActor((actor) => deleteGoal(actor, id));
}

import { withActor } from "@/lib/api/handler";
import { deleteExpense, getExpense } from "@/services/expense.service";

type Ctx = RouteContext<"/api/v1/expenses/[id]">;

export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => getExpense(actor, id));
}

/** DELETE /api/v1/expenses/:id → bağlı ödemeler geri alınır, hesap bakiyeleri düzeltilir */
export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => deleteExpense(actor, id));
}

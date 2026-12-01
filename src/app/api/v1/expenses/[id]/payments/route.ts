import { withActor } from "@/lib/api/handler";
import { addExpensePayment } from "@/services/expense.service";

/** POST /api/v1/expenses/:id/payments  { accountId, amount, accountAmount?, transactionDate?, description?, referenceNo? } */
export async function POST(req: Request, ctx: RouteContext<"/api/v1/expenses/[id]/payments">) {
  const { id } = await ctx.params;
  return withActor(async (actor) => addExpensePayment(actor, id, await req.json()), { status: 201 });
}

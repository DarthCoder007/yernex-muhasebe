import { withActor } from "@/lib/api/handler";
import { generateRecurringInvoiceNow } from "@/services/recurring-invoice.service";

/** POST /api/v1/recurring-invoices/:id/generate — "Şimdi Üret". */
export async function POST(_: Request, ctx: RouteContext<"/api/v1/recurring-invoices/[id]/generate">) {
  const { id } = await ctx.params;
  return withActor((actor) => generateRecurringInvoiceNow(actor, id), { status: 201 });
}

import { withActor } from "@/lib/api/handler";
import { addInvoicePayment } from "@/services/invoice.service";

/**
 * POST /api/v1/invoices/:id/payments → parçalı tahsilat (satış) / ödeme (alış)
 * { accountId, amount, accountAmount?, transactionDate?, description?, referenceNo? }
 */
export async function POST(req: Request, ctx: RouteContext<"/api/v1/invoices/[id]/payments">) {
  const { id } = await ctx.params;
  return withActor(async (actor) => addInvoicePayment(actor, id, await req.json()), { status: 201 });
}

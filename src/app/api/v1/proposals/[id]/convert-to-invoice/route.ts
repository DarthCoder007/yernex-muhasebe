import { withActor } from "@/lib/api/handler";
import { convertProposalToInvoice } from "@/services/proposal.service";

/** POST /api/v1/proposals/:id/convert-to-invoice — kabul edilen teklifi taslak satış faturasına dönüştürür (idempotent). */
export async function POST(_: Request, ctx: RouteContext<"/api/v1/proposals/[id]/convert-to-invoice">) {
  const { id } = await ctx.params;
  return withActor((actor) => convertProposalToInvoice(actor, id), { status: 201 });
}

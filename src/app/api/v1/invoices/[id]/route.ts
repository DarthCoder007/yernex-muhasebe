import { withActor } from "@/lib/api/handler";
import { deleteInvoice, getInvoice, updateInvoiceStatus } from "@/services/invoice.service";

type Ctx = RouteContext<"/api/v1/invoices/[id]">;

/** GET /api/v1/invoices/:id → satırlar, KDV kırılımı, ödemeler, cari ve şirket bilgisi */
export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => getInvoice(actor, id));
}

/** PATCH /api/v1/invoices/:id  { status: "ONAYLANDI" | "IPTAL" } */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor(async (actor) => updateInvoiceStatus(actor, id, await req.json()));
}

/** DELETE /api/v1/invoices/:id → yalnızca TASLAK */
export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => deleteInvoice(actor, id));
}

import { readBody, withActor } from "@/lib/api/handler";
import { deleteProposal, getProposal, updateProposalStatus } from "@/services/proposal.service";

type Ctx = RouteContext<"/api/v1/proposals/[id]">;

/** GET /api/v1/proposals/:id — teklif, kalemler, müşteri ve şirket bilgisi (yazdırılabilir önizleme için). */
export async function GET(_: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => getProposal(actor, id));
}

/** PATCH /api/v1/proposals/:id — `{ status: "SENT" | "ACCEPTED" | "REJECTED" }` */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor(async (actor) => updateProposalStatus(actor, id, (await readBody(req)).body));
}

/** DELETE /api/v1/proposals/:id — faturaya dönüştürülmemiş teklifi siler. */
export async function DELETE(_: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => deleteProposal(actor, id));
}

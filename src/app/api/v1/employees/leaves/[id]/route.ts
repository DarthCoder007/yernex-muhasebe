import { readBody, withActor } from "@/lib/api/handler";
import { deleteLeave, updateLeaveStatus } from "@/services/team.service";

type Ctx = RouteContext<"/api/v1/employees/leaves/[id]">;

/** PATCH /api/v1/employees/leaves/:id — `{ status: "APPROVED" | "REJECTED" }` (bekleyen izin için) */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor(async (actor) => updateLeaveStatus(actor, id, (await readBody(req)).body));
}

/** DELETE /api/v1/employees/leaves/:id — onaylı yıllık izinse günler iade edilir */
export async function DELETE(_: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => deleteLeave(actor, id));
}

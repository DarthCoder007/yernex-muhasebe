import { readBody, withActor } from "@/lib/api/handler";
import { deactivateEmployee, getEmployee, updateEmployee } from "@/services/team.service";

type Ctx = RouteContext<"/api/v1/employees/[id]">;

/** GET /api/v1/employees/:id — personel kartı + izin geçmişi */
export async function GET(_: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => getEmployee(actor, id));
}

/** PATCH /api/v1/employees/:id — kısmi güncelleme (brüt değişirse net + işveren maliyeti yeniden tahmin edilir) */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor(async (actor) => updateEmployee(actor, id, (await readBody(req)).body));
}

/** DELETE /api/v1/employees/:id — işten çıkış: personel pasife alınır (geçmiş bordrolar korunur) */
export async function DELETE(_: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => deactivateEmployee(actor, id));
}

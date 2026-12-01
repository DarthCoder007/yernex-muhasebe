import { withActor } from "@/lib/api/handler";
import { deleteContact, getContact, updateContact } from "@/services/contact.service";

type Ctx = RouteContext<"/api/v1/contacts/[id]">;

/** GET /api/v1/contacts/:id → cari kart + güncel bakiye (TL) */
export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => getContact(actor, id));
}

/** PATCH /api/v1/contacts/:id → kısmi güncelleme */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor(async (actor) => updateContact(actor, id, await req.json()));
}

/** DELETE /api/v1/contacts/:id → yumuşak silme (hareketi varsa 409) */
export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => deleteContact(actor, id));
}

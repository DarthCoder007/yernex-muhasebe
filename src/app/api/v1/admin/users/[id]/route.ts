import { withAdmin } from "@/lib/api/handler";
import { updateAdminUser } from "@/services/admin.service";

type Ctx = RouteContext<"/api/v1/admin/users/[id]">;

/** PATCH /api/v1/admin/users/:id { isActive?, isSuperAdmin? } → askıya al / aktifleştir / yetki ver-al */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withAdmin(async (userId) => updateAdminUser(userId, id, await req.json()));
}

import { withAdmin } from "@/lib/api/handler";
import { resetUserPassword } from "@/services/admin.service";

type Ctx = RouteContext<"/api/v1/admin/users/[id]/reset-password">;

/** POST /api/v1/admin/users/:id/reset-password → tek seferlik geçici şifre (ilk girişte değiştirilir) */
export async function POST(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withAdmin((userId) => resetUserPassword(userId, id));
}

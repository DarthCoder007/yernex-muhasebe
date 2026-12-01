import { withAdmin } from "@/lib/api/handler";
import { getCompanyAudit } from "@/services/admin.service";

type Ctx = RouteContext<"/api/v1/admin/companies/[id]/audit">;

/** GET /api/v1/admin/companies/:id/audit → şirketin salt okunur denetim özeti */
export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withAdmin((userId) => getCompanyAudit(userId, id));
}

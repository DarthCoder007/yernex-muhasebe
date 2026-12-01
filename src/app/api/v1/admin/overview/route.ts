import { withAdmin } from "@/lib/api/handler";
import { getAdminOverview } from "@/services/admin.service";

/** GET /api/v1/admin/overview → sistem özeti KPI'ları (yalnızca süper admin) */
export async function GET() {
  return withAdmin((userId) => getAdminOverview(userId));
}

import { withActor } from "@/lib/api/handler";
import { getCompanyInsights } from "@/services/company-insights.service";

/** GET /api/v1/company/insights → şirket türüne özel vergi tahminleri, kâr dağılımı ve mevzuat notları */
export async function GET() {
  return withActor((actor) => getCompanyInsights(actor));
}

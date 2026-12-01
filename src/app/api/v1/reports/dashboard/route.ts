import { withActor } from "@/lib/api/handler";
import { getDashboard } from "@/services/report.service";

/** GET /api/v1/reports/dashboard — nakit, burn/runway, bu ay KDV, gecikmiş alacaklar, 6 aylık seri, aksiyonlar */
export async function GET() {
  return withActor((actor) => getDashboard(actor));
}

import { withSession } from "@/lib/api/handler";
import { getTcmbRates } from "@/services/exchange-rate.service";

/** GET /api/v1/exchange-rates → TCMB günlük USD/EUR alış-satış kurları */
export async function GET() {
  return withSession(() => getTcmbRates());
}

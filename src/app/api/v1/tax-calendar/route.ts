import { searchParamsOf, withActor } from "@/lib/api/handler";
import { getTaxCalendar, setTaxObligationStatus } from "@/services/tax-calendar.service";

/** GET /api/v1/tax-calendar?days=90&pastDays=30 → şirket türüne göre vergi takvimi + canlı tutarlar */
export async function GET(req: Request) {
  return withActor((actor) => getTaxCalendar(actor, searchParamsOf(req)));
}

/** POST /api/v1/tax-calendar { key, done } → kalemi "Ödendi / Tamamlandı" işaretle (veya geri al) */
export async function POST(req: Request) {
  return withActor(async (actor) => setTaxObligationStatus(actor, await req.json()));
}

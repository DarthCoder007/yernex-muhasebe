import { withActor } from "@/lib/api/handler";
import { getNotifications } from "@/services/tax-calendar.service";

/** GET /api/v1/notifications → 7 gün içindeki vergi kalemleri + vadesi geçmiş alacaklar */
export async function GET() {
  return withActor((actor) => getNotifications(actor));
}

import { withActor } from "@/lib/api/handler";
import { runDueRecurringInvoices } from "@/services/recurring-invoice.service";

/** POST /api/v1/recurring-invoices/run — günü gelen tüm şablonları üretir (idempotent; zamanlayıcı/cron için). */
export async function POST() {
  return withActor((actor) => runDueRecurringInvoices(actor));
}

import { readBody, withActor } from "@/lib/api/handler";
import { createRecurringInvoice, listRecurringInvoices } from "@/services/recurring-invoice.service";

/** GET /api/v1/recurring-invoices — şirketin tekrarlayan fatura şablonları. */
export async function GET() {
  return withActor((actor) => listRecurringInvoices(actor));
}

/**
 * POST /api/v1/recurring-invoices — şablon oluşturur.
 * `{ name, contactId, direction: SATIS|ALIS (SALE|PURCHASE), invoiceType, currency, frequency: MONTHLY|QUARTERLY|YEARLY,
 *    startDate, endDate?, dueDays?, autoApprove?, notes?, items: [{ name, quantity, unitPrice, vatRate, … }] }`
 */
export async function POST(req: Request) {
  return withActor(async (actor) => createRecurringInvoice(actor, (await readBody(req)).body), { status: 201 });
}

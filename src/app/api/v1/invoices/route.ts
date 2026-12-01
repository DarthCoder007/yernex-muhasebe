import { readBody, searchParamsOf, withActor } from "@/lib/api/handler";
import { createInvoice, listInvoices } from "@/services/invoice.service";

/** GET /api/v1/invoices?direction=SATIS|ALIS&status=TASLAK|ONAYLANDI|KISMI_ODENDI|ODENDI|IPTAL|ACIK|GECIKMIS&q=&page= */
export async function GET(req: Request) {
  return withActor((actor) => listInvoices(actor, searchParamsOf(req)));
}

/** POST /api/v1/invoices → TASLAK fatura (vergi tutarları sunucuda motorla hesaplanır) */
export async function POST(req: Request) {
  return withActor(async (actor) => createInvoice(actor, (await readBody(req)).body), { status: 201 });
}

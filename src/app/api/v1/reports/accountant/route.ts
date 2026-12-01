import { searchParamsOf, withActor } from "@/lib/api/handler";
import { getAccountantReport } from "@/services/report.service";

/** GET /api/v1/reports/accountant?from=YYYY-MM-DD&to=YYYY-MM-DD — mali müşavir dönem raporu (satışlar, alış/giderler, icmal) */
export async function GET(req: Request) {
  return withActor((actor) => getAccountantReport(actor, searchParamsOf(req)));
}

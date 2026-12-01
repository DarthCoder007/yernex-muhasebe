import { searchParamsOf, withActor } from "@/lib/api/handler";
import { listTransactions } from "@/services/transaction.service";

/** GET /api/v1/transactions?accountId=&limit= → son finansal hareketler */
export async function GET(req: Request) {
  return withActor((actor) => listTransactions(actor, searchParamsOf(req)));
}

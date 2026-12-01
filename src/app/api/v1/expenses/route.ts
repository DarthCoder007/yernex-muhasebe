import { readBody, searchParamsOf, withActor } from "@/lib/api/handler";
import { createExpense, listExpenses } from "@/services/expense.service";

/** GET /api/v1/expenses?categoryId=&kkeg=1&status=&q=&page= */
export async function GET(req: Request) {
  return withActor((actor) => listExpenses(actor, searchParamsOf(req)));
}

/**
 * POST /api/v1/expenses — JSON veya multipart/form-data (`receipt` alanında JPG/PNG/WEBP/PDF, en fazla 5 MB).
 * `paidNow: true` + `paymentAccountId` ile peşin ödeme aynı transaction'da kaydedilir.
 */
export async function POST(req: Request) {
  return withActor(async (actor) => {
    const { body, files } = await readBody(req);
    return createExpense(actor, body, files.receipt ?? null);
  }, { status: 201 });
}

import { withActor } from "@/lib/api/handler";
import { createTransfer } from "@/services/transaction.service";

/**
 * POST /api/v1/transactions/transfer
 * { sourceAccountId, targetAccountId, amount, targetAmount?, exchangeRate?, fee?, transactionDate?, description?, referenceNo? }
 */
export async function POST(req: Request) {
  return withActor(async (actor) => createTransfer(actor, await req.json()), { status: 201 });
}

import { withActor } from "@/lib/api/handler";
import { createAccount, getAccountsSummary } from "@/services/account.service";

/** GET /api/v1/accounts → { data: { accounts, totalsByCurrency, totalTry, fx } } */
export async function GET() {
  return withActor((actor) => getAccountsSummary(actor));
}

/** POST /api/v1/accounts → yeni kasa / banka / kredi kartı / POS hesabı */
export async function POST(req: Request) {
  return withActor(async (actor) => createAccount(actor, await req.json()), { status: 201 });
}

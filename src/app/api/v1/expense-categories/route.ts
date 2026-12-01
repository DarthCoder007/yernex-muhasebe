import { withActor } from "@/lib/api/handler";
import { listExpenseCategories } from "@/services/expense.service";

/** GET /api/v1/expense-categories → { id, name, isKkegDefault }[] */
export async function GET() {
  return withActor((actor) => listExpenseCategories(actor));
}

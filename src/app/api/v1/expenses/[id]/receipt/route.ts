import { fail, resolveActor } from "@/lib/api/handler";
import { getExpenseReceipt } from "@/services/expense.service";

/** GET /api/v1/expenses/:id/receipt → yüklenen fiş dosyası (yetki kontrollü) */
export async function GET(_req: Request, ctx: RouteContext<"/api/v1/expenses/[id]/receipt">) {
  try {
    const { id } = await ctx.params;
    const { body, mime } = await getExpenseReceipt(await resolveActor(), id);
    return new Response(new Uint8Array(body), {
      headers: {
        "content-type": mime,
        "content-disposition": "inline",
        "cache-control": "private, max-age=300",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (err) {
    return fail(err);
  }
}

import { z } from "zod";
import { readBody, withActor } from "@/lib/api/handler";
import { ServiceError } from "@/lib/errors";
import { deleteRecurringInvoice, getRecurringInvoice, setRecurringInvoiceActive } from "@/services/recurring-invoice.service";

type Ctx = RouteContext<"/api/v1/recurring-invoices/[id]">;

/** GET /api/v1/recurring-invoices/:id */
export async function GET(_: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => getRecurringInvoice(actor, id));
}

/** PATCH /api/v1/recurring-invoices/:id — `{ isActive: boolean }` (duraklat / devam ettir). */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor(async (actor) => {
    const parsed = z.object({ isActive: z.boolean() }).safeParse((await readBody(req)).body);
    if (!parsed.success) throw new ServiceError("VALIDATION", "`isActive` (true/false) gönderin.");
    return setRecurringInvoiceActive(actor, id, parsed.data.isActive);
  });
}

/** DELETE /api/v1/recurring-invoices/:id — şablonu siler (üretilmiş faturalara dokunmaz). */
export async function DELETE(_: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => deleteRecurringInvoice(actor, id));
}

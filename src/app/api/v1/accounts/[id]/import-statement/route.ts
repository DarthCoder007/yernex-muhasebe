import { readBody, withActor } from "@/lib/api/handler";
import { commitStatement, previewStatement } from "@/services/bank-import.service";

/**
 * POST /api/v1/accounts/:id/import-statement
 *
 * 1) Önizleme — multipart/form-data: `file` (.xlsx / .csv, en fazla 5 MB), isteğe bağlı `mapping`
 *    (JSON: `{ headerRow, date, description, amount | debit + credit, reference?, balance?, invert? }`).
 *    Veritabanına yazmaz; satırlar, mükerrer işaretleri ve eşleştirme önerileri döner.
 * 2) Onay — JSON: `{ rows: [{ line, date, description, amount, reference, action, targetId?, categoryId?, vatRate? }] }`
 *    (önizlemedeki tüm satırlar, dosya sırasıyla). `action`: SKIP | INVOICE | EXPENSE | NEW_EXPENSE.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/v1/accounts/[id]/import-statement">) {
  const { id } = await ctx.params;
  return withActor(async (actor) => {
    const { body, files } = await readBody(req);
    if (files.file) return previewStatement(actor, id, files.file, body.mapping);
    return commitStatement(actor, id, body);
  });
}

import { readBody, withActor } from "@/lib/api/handler";
import { generatePayrollExpense } from "@/services/team.service";

/**
 * POST /api/v1/employees/generate-payroll-expense — `{ period?: "YYYY-MM" }` (varsayılan bu ay).
 * Aktif personelin işveren maliyeti toplamını "Personel & Maaş Giderleri" kategorisinde dönem gideri olarak yazar.
 * Aynı dönem ikinci kez → 409.
 */
export async function POST(req: Request) {
  return withActor(async (actor) => generatePayrollExpense(actor, (await readBody(req).catch(() => ({ body: {} }))).body), { status: 201 });
}

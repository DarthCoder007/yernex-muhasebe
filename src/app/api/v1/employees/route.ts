import { readBody, withActor } from "@/lib/api/handler";
import { createEmployee, listEmployees } from "@/services/team.service";

/** GET /api/v1/employees — personel listesi, izinler ve ekip maliyeti özeti (aylık maliyet, aktif, izinde). */
export async function GET() {
  return withActor((actor) => listEmployees(actor));
}

/**
 * POST /api/v1/employees — `{ fullName, grossSalary, startDate, employmentType?, tckn?, roleTitle?, department?,
 * netSalary?, employerCost?, costMode?: "STANDARD" | "INCENTIVE", annualLeaveDays?, usedLeaveDays? }`
 * Net / işveren maliyeti boşsa brütten tahmin edilir.
 */
export async function POST(req: Request) {
  return withActor(async (actor) => createEmployee(actor, (await readBody(req)).body), { status: 201 });
}

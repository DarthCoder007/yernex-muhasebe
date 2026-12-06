import { readBody, withActor } from "@/lib/api/handler";
import { calculateSalary } from "@/services/team.service";

/** POST /api/v1/employees/calculate — `{ grossSalary, employmentType?, costMode? }` → tahmini net + işveren maliyeti */
export async function POST(req: Request) {
  return withActor(async (actor) => calculateSalary(actor, (await readBody(req)).body));
}

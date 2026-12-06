import { readBody, withActor } from "@/lib/api/handler";
import { createGoal, listGoals } from "@/services/simulation.service";

/** GET /api/v1/simulation/goals — hedefler ve canlı ilerleme yüzdeleri */
export async function GET() {
  return withActor((actor) => listGoals(actor));
}

/** POST /api/v1/simulation/goals — `{ title, metricType, targetValue, periodLabel: "2026 Q4", dueDate? }` */
export async function POST(req: Request) {
  return withActor(async (actor) => createGoal(actor, (await readBody(req)).body), { status: 201 });
}

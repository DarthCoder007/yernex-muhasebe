import { readBody, withActor } from "@/lib/api/handler";
import { getSimulationOverview, runSimulation } from "@/services/simulation.service";

/** GET /api/v1/simulation — gerçek veriden taban (nakit, ortalama gelir/gider, ekip maliyeti, runway) + hedefler */
export async function GET() {
  return withActor((actor) => getSimulationOverview(actor));
}

/**
 * POST /api/v1/simulation — `{ newHires?, hireCost?, revenueChangePct? (−50…100), fxChangePct? (0…50),
 * oneTimeSpend?, withComment?: boolean }` → aylık net yakım, yeni runway, nakit bitiş tarihi (+ AI yorumu)
 */
export async function POST(req: Request) {
  return withActor(async (actor) => runSimulation(actor, (await readBody(req).catch(() => ({ body: {} }))).body));
}

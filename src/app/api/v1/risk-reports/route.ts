import { readBody, searchParamsOf, withActor } from "@/lib/api/handler";
import { generateRiskReport, listRiskReports } from "@/services/risk-report.service";

/** GET /api/v1/risk-reports?periodType=WEEKLY|MONTHLY&limit=12 → geçmiş risk raporları (yeniden eskiye) */
export async function GET(req: Request) {
  return withActor((actor) => listRiskReports(actor, searchParamsOf(req)));
}

/** POST /api/v1/risk-reports { periodType } → bu dönemin raporunu üretir / günceller (201) */
export async function POST(req: Request) {
  return withActor(async (actor) => generateRiskReport(actor, (await readBody(req)).body), { status: 201 });
}

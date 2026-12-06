import { readBody, searchParamsOf, withActor } from "@/lib/api/handler";
import { createMarketAnalysis, listMarketAnalyses } from "@/services/market-analysis.service";

/** GET /api/v1/market-analysis?limit=20 → şirketin geçmiş pazar analizleri (özet liste) */
export async function GET(req: Request) {
  const limit = Number(searchParamsOf(req).limit ?? 20) || 20;
  return withActor((actor) => listMarketAnalyses(actor, limit));
}

/**
 * POST /api/v1/market-analysis { sectorOrService, targetRegion? } → yeni analiz (201)
 * ANTHROPIC_API_KEY varsa Claude + web arama, yoksa çevrimdışı şablon. Günlük sınır: 20 / şirket (429).
 */
export async function POST(req: Request) {
  return withActor(async (actor) => createMarketAnalysis(actor, (await readBody(req)).body), { status: 201 });
}

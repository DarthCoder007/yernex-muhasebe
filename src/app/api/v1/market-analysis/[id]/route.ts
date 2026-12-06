import { withActor } from "@/lib/api/handler";
import { getMarketAnalysis } from "@/services/market-analysis.service";

type Ctx = RouteContext<"/api/v1/market-analysis/[id]">;

/** GET /api/v1/market-analysis/:id → analizin tamamı (rakipler, fiyat bandı, strateji, kaynaklar) */
export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  return withActor((actor) => getMarketAnalysis(actor, id));
}

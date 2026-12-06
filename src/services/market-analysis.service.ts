/**
 * Pazar & Rakip Analiz Aracı (V2.1-A1).
 *
 * Claude + web arama (ANTHROPIC_API_KEY varsa) → yoksa / hata olursa çevrimdışı şablon.
 * Her analiz MarketAnalysis tablosuna kaydedilir; geçmiş analizler tekrar görüntülenebilir.
 * AI maliyetini sınırlamak için şirket başına 24 saatte en fazla DAILY_LIMIT analiz.
 */
import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import {
  TEMPLATE_DISCLAIMER,
  buildTemplateAnalysis,
  marketAnalysisInputSchema,
  normalizeAnalysis,
  type Competitor,
  type MarketMode,
  type MarketSource,
  type PricingSummary,
  type StrategyItem,
} from "@/lib/market/market-analysis";
import { todayIstanbul } from "@/lib/validations/common";
import { authorize, parseOrThrow, type Actor } from "./context";
import { llmEnabled } from "./ai-llm";
import { analyzeMarketWithClaude } from "./ai-strategy";

export const MARKET_DAILY_LIMIT = 20;

export type MarketAnalysisDTO = {
  id: string;
  sectorOrService: string;
  targetRegion: string;
  mode: MarketMode;
  summary: string;
  competitors: Competitor[];
  pricing: PricingSummary;
  strategy: StrategyItem[];
  sources: MarketSource[];
  disclaimer: string | null;
  createdAt: string;
};

export type MarketAnalysisListItem = Pick<MarketAnalysisDTO, "id" | "sectorOrService" | "targetRegion" | "mode" | "createdAt"> & {
  competitorCount: number;
};

const MODE_DISCLAIMER: Record<MarketMode, string | null> = {
  AI_WEB: "YERNEX AI web aramasıyla hazırladı. Fiyatlar değişebilir; kritik kararlardan önce kaynakları kontrol edin.",
  AI: "YERNEX AI web araması olmadan, model bilgisiyle hazırladı; bilgiler güncel olmayabilir. Kaynakları doğrulayın.",
  TEMPLATE: TEMPLATE_DISCLAIMER,
};

type Row = {
  id: string;
  sectorOrService: string;
  targetRegion: string;
  mode: string;
  competitorsJson: unknown;
  pricingSummary: unknown;
  strategicAdvice: unknown;
  sourcesJson: unknown;
  createdAt: Date;
};

/** pricingSummary JSON'u { summary, pricing } olarak saklanır (özet metni ayrı kolon gerektirmesin). */
function toDTO(r: Row): MarketAnalysisDTO {
  const mode = (["AI_WEB", "AI", "TEMPLATE"].includes(r.mode) ? r.mode : "TEMPLATE") as MarketMode;
  const fallback = buildTemplateAnalysis({ sectorOrService: r.sectorOrService, targetRegion: r.targetRegion });
  const stored = (r.pricingSummary ?? {}) as { summary?: string; pricing?: PricingSummary };
  const normalized = normalizeAnalysis(
    {
      summary: stored.summary ?? "",
      competitors: (Array.isArray(r.competitorsJson) ? r.competitorsJson : []) as Competitor[],
      pricing: stored.pricing ?? fallback.pricing,
      strategy: (Array.isArray(r.strategicAdvice) ? r.strategicAdvice : []) as StrategyItem[],
    },
    fallback,
  );
  return {
    id: r.id,
    sectorOrService: r.sectorOrService,
    targetRegion: r.targetRegion,
    mode,
    ...normalized,
    sources: (Array.isArray(r.sourcesJson) ? (r.sourcesJson as MarketSource[]) : []).slice(0, 12),
    disclaimer: MODE_DISCLAIMER[mode],
    createdAt: r.createdAt.toISOString(),
  };
}

/** Yeni analiz üretir ve kaydeder (İzleyici rolü AI maliyeti oluşturamaz). */
export async function createMarketAnalysis(actor: Actor, input: unknown): Promise<MarketAnalysisDTO> {
  await authorize(actor, "write");
  const data = parseOrThrow(marketAnalysisInputSchema, input);

  const since = new Date(Date.now() - 24 * 3_600_000);
  const recent = await prisma.marketAnalysis.count({ where: { companyId: actor.companyId, createdAt: { gte: since } } });
  if (recent >= MARKET_DAILY_LIMIT) {
    throw new ServiceError("RATE_LIMITED", `Günlük pazar analizi sınırına ulaşıldı (${MARKET_DAILY_LIMIT}/gün). Geçmiş analizlerinizi inceleyebilir veya yarın tekrar deneyebilirsiniz.`);
  }

  const template = buildTemplateAnalysis(data);
  let mode: MarketMode = "TEMPLATE";
  let result = template;
  let sources: MarketSource[] = [];
  if (llmEnabled()) {
    const ai = await analyzeMarketWithClaude(data, todayIstanbul());
    if (ai) {
      mode = ai.mode;
      result = normalizeAnalysis(ai.result, template);
      sources = ai.sources;
    }
  }

  const row = await prisma.marketAnalysis.create({
    data: {
      companyId: actor.companyId,
      sectorOrService: data.sectorOrService,
      targetRegion: data.targetRegion,
      competitorsJson: result.competitors,
      pricingSummary: { summary: result.summary, pricing: result.pricing },
      strategicAdvice: result.strategy,
      sourcesJson: sources,
      mode,
      createdById: actor.userId,
    },
  });
  return toDTO(row);
}

export async function listMarketAnalyses(actor: Actor, limit = 20): Promise<MarketAnalysisListItem[]> {
  await authorize(actor, "read");
  const rows = await prisma.marketAnalysis.findMany({
    where: { companyId: actor.companyId },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(limit, 1), 100),
    select: { id: true, sectorOrService: true, targetRegion: true, mode: true, competitorsJson: true, createdAt: true },
  });
  return rows.map((r) => ({
    id: r.id,
    sectorOrService: r.sectorOrService,
    targetRegion: r.targetRegion,
    mode: (["AI_WEB", "AI", "TEMPLATE"].includes(r.mode) ? r.mode : "TEMPLATE") as MarketMode,
    competitorCount: Array.isArray(r.competitorsJson) ? r.competitorsJson.length : 0,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function getMarketAnalysis(actor: Actor, id: string): Promise<MarketAnalysisDTO> {
  await authorize(actor, "read");
  const row = await prisma.marketAnalysis.findFirst({ where: { id, companyId: actor.companyId } });
  if (!row) throw new ServiceError("NOT_FOUND", "Pazar analizi bulunamadı.");
  return toDTO(row);
}

export async function getLatestMarketAnalysis(actor: Actor): Promise<MarketAnalysisDTO | null> {
  await authorize(actor, "read");
  const row = await prisma.marketAnalysis.findFirst({ where: { companyId: actor.companyId }, orderBy: { createdAt: "desc" } });
  return row ? toDTO(row) : null;
}

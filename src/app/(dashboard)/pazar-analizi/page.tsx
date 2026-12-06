import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { HistoryIcon, TelescopeIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/layout/page-header";
import { MarketAnalysisForm } from "@/components/strategy/market-analysis-form";
import { MODE_LABEL, MarketAnalysisView } from "@/components/strategy/market-analysis-view";
import { getActor } from "@/lib/active-company";
import { ServiceError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { llmEnabled } from "@/services/ai-llm";
import { getLatestMarketAnalysis, getMarketAnalysis, listMarketAnalyses } from "@/services/market-analysis.service";

export const metadata: Metadata = { title: "Pazar Analizi" };

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function MarketAnalysisPage({ searchParams }: PageProps<"/pazar-analizi">) {
  const sp = await searchParams;
  const id = str(sp.id);
  const actor = await getActor();
  const canWrite = actor.role !== "VIEWER";

  const [history, current] = await Promise.all([
    listMarketAnalyses(actor, 30),
    (id ? getMarketAnalysis(actor, id) : getLatestMarketAnalysis(actor)).catch((err) => {
      if (err instanceof ServiceError && err.code === "NOT_FOUND") notFound();
      throw err;
    }),
  ]);

  return (
    <>
      <PageHeader
        title="Pazar & Rakip Analizi"
        description="Hizmetinizi veya ürününüzü tarif edin; YERNEX hedef pazardaki rakipleri, fiyat modellerini ve ayrışma stratejinizi çıkarsın."
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_18rem]">
        <div className="min-w-0 space-y-6">
          <MarketAnalysisForm canWrite={canWrite} aiEnabled={llmEnabled()} />
          {current ? (
            <MarketAnalysisView analysis={current} />
          ) : (
            <div className="grid place-items-center rounded-xl border border-dashed bg-background px-6 py-16 text-center">
              <div className="max-w-sm space-y-2">
                <TelescopeIcon className="mx-auto size-8 text-muted-foreground" />
                <p className="text-sm font-medium">Henüz pazar analizi yok</p>
                <p className="text-sm text-muted-foreground">İlk analizinizi başlatın: rakip kartları, fiyat bandı ve 3 strateji önerisi burada görünecek.</p>
              </div>
            </div>
          )}
        </div>

        <Card className="h-fit xl:sticky xl:top-20">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <HistoryIcon className="size-4 text-muted-foreground" /> Geçmiş analizler
            </CardTitle>
          </CardHeader>
          <CardContent className="px-2">
            {history.length === 0 ? (
              <p className="px-2 text-sm text-muted-foreground">Kayıtlı analiz yok.</p>
            ) : (
              <ul className="space-y-1" data-testid="market-history">
                {history.map((h) => {
                  const active = current?.id === h.id;
                  return (
                    <li key={h.id}>
                      <Link
                        href={`/pazar-analizi?id=${h.id}`}
                        aria-current={active ? "page" : undefined}
                        className={cn("block rounded-lg px-2.5 py-2 transition-colors hover:bg-muted", active && "bg-muted")}
                      >
                        <span className="line-clamp-2 text-sm font-medium">{h.sectorOrService}</span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {h.targetRegion} · {new Date(h.createdAt).toLocaleDateString("tr-TR")} · {MODE_LABEL[h.mode]}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

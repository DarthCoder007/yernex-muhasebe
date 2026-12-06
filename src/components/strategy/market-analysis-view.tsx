import { ArrowUpRightIcon, BadgeInfoIcon, Building2Icon, ExternalLinkIcon, MapPinIcon, MinusCircleIcon, PlusCircleIcon, TargetIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { MarketMode } from "@/lib/market/market-analysis";
import type { MarketAnalysisDTO } from "@/services/market-analysis.service";

export const MODE_LABEL: Record<MarketMode, string> = {
  AI_WEB: "YERNEX AI · Web araması",
  AI: "YERNEX AI · Model bilgisi",
  TEMPLATE: "Çevrimdışı şablon",
};

const CURRENCY_SYMBOL = { TRY: "₺", USD: "$", EUR: "€" } as const;

function bandAmount(amount: number | null, currency: keyof typeof CURRENCY_SYMBOL) {
  if (amount === null) return "—";
  return `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(amount)} ${CURRENCY_SYMBOL[currency]}`;
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Analiz sonucu: 1) rakip kartları · 2) fiyat & konumlandırma · 3) strateji tavsiyesi. */
export function MarketAnalysisView({ analysis: a }: { analysis: MarketAnalysisDTO }) {
  const p = a.pricing;
  const bands = [
    { key: "min", title: "Minimum", band: p.minimum, tone: "bg-chart-2/15 text-chart-2" },
    { key: "avg", title: "Ortalama", band: p.average, tone: "bg-primary/15 text-primary" },
    { key: "prem", title: "Premium", band: p.premium, tone: "bg-chart-5/20 text-chart-5" },
  ];
  const max = Math.max(...bands.map((b) => b.band.amount ?? 0), 1);

  return (
    <div className="space-y-6" data-testid="market-analysis" data-mode={a.mode}>
      <Card>
        <CardHeader className="gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={a.mode === "TEMPLATE" ? "outline" : "default"}>{MODE_LABEL[a.mode]}</Badge>
            <span className="text-xs text-muted-foreground">
              {a.targetRegion} · {new Date(a.createdAt).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" })}
            </span>
          </div>
          <CardTitle className="text-lg">{a.sectorOrService}</CardTitle>
          <CardDescription className="leading-relaxed">{a.summary}</CardDescription>
        </CardHeader>
        {a.disclaimer && (
          <CardContent>
            <p className="flex items-start gap-2 rounded-lg bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground">
              <BadgeInfoIcon className="mt-0.5 size-3.5 shrink-0" />
              {a.disclaimer}
            </p>
          </CardContent>
        )}
      </Card>

      {/* 1 · Rakip şirketler */}
      <section aria-labelledby="competitors-title" className="space-y-3">
        <h2 id="competitors-title" className="flex items-center gap-2 text-base font-semibold">
          <span className="grid size-6 place-items-center rounded-md bg-primary/15 text-xs text-primary">1</span>
          Rakip Şirketler
          <span className="text-xs font-normal text-muted-foreground">({a.competitors.length})</span>
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          {a.competitors.map((c, i) => (
            <Card key={`${c.name}-${i}`} className="yx-lift" data-testid="competitor-card">
              <CardHeader className="gap-1.5">
                <CardTitle className="flex items-start justify-between gap-2 text-base">
                  <span className="flex items-center gap-2">
                    <Building2Icon className="size-4 shrink-0 text-muted-foreground" />
                    {c.name}
                  </span>
                  {c.isExample && <Badge variant="outline">Örnek</Badge>}
                </CardTitle>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {c.website && (
                    <a href={c.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                      <ExternalLinkIcon className="size-3" /> {hostOf(c.website)}
                    </a>
                  )}
                  {c.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPinIcon className="size-3" /> {c.location}
                    </span>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="leading-relaxed text-muted-foreground">{c.services}</p>
                <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-1.5 text-xs">
                  <dt className="text-muted-foreground">Fiyat modeli</dt>
                  <dd className="font-medium">{c.pricingModel}</dd>
                  <dt className="text-muted-foreground">Fiyat aralığı</dt>
                  <dd className="font-medium tabular-nums">{c.priceRange}</dd>
                </dl>
                <div className="grid gap-2 text-xs sm:grid-cols-2">
                  <p className="flex items-start gap-1.5">
                    <PlusCircleIcon className="mt-px size-3.5 shrink-0 text-primary" />
                    <span>
                      <span className="sr-only">Güçlü yön: </span>
                      {c.strengths}
                    </span>
                  </p>
                  <p className="flex items-start gap-1.5">
                    <MinusCircleIcon className="mt-px size-3.5 shrink-0 text-destructive" />
                    <span>
                      <span className="sr-only">Zayıf yön: </span>
                      {c.weaknesses}
                    </span>
                  </p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* 2 · Fiyat & konumlandırma */}
      <section aria-labelledby="pricing-title" className="space-y-3">
        <h2 id="pricing-title" className="flex items-center gap-2 text-base font-semibold">
          <span className="grid size-6 place-items-center rounded-md bg-primary/15 text-xs text-primary">2</span>
          Fiyat & Konumlandırma
          <span className="text-xs font-normal text-muted-foreground">({p.unit})</span>
        </h2>
        <Card>
          <CardContent className="space-y-5 pt-6">
            <div className="grid gap-4 sm:grid-cols-3" data-testid="price-bands">
              {bands.map((b) => (
                <div key={b.key} className="space-y-2 rounded-xl border p-4">
                  <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold", b.tone)}>{b.title}</span>
                  <p className="text-2xl font-semibold tabular-nums">{bandAmount(b.band.amount, p.currency)}</p>
                  <div className="h-1.5 rounded-full bg-muted" aria-hidden>
                    <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.max(((b.band.amount ?? 0) / max) * 100, 4)}%` }} />
                  </div>
                  <p className="text-xs text-muted-foreground">{b.band.label}</p>
                </div>
              ))}
            </div>
            <p className="text-sm leading-relaxed">{p.positioning}</p>
          </CardContent>
        </Card>
      </section>

      {/* 3 · Strateji */}
      <section aria-labelledby="strategy-title" className="space-y-3">
        <h2 id="strategy-title" className="flex items-center gap-2 text-base font-semibold">
          <span className="grid size-6 place-items-center rounded-md bg-primary/15 text-xs text-primary">3</span>
          YERNEX Strateji Tavsiyesi
        </h2>
        <div className="grid gap-4 lg:grid-cols-3">
          {a.strategy.map((s, i) => (
            <Card key={i} className="yx-edge relative overflow-hidden" data-testid="strategy-card">
              <CardHeader className="gap-2">
                <div className="flex items-center justify-between">
                  <span className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-700 text-sm font-semibold text-white">{i + 1}</span>
                  <Badge variant="secondary">{s.horizon}</Badge>
                </div>
                <CardTitle className="flex items-start gap-2 text-base">
                  <TargetIcon className="mt-0.5 size-4 shrink-0 text-primary" />
                  {s.title}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm leading-relaxed text-muted-foreground">{s.detail}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {a.sources.length > 0 && (
        <section aria-labelledby="sources-title" className="space-y-2">
          <h2 id="sources-title" className="text-sm font-semibold text-muted-foreground">
            Kaynaklar
          </h2>
          <ul className="grid gap-1.5 text-xs sm:grid-cols-2">
            {a.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-1 text-primary hover:underline">
                  <ArrowUpRightIcon className="mt-px size-3 shrink-0" />
                  <span className="line-clamp-1">{s.title}</span>
                  <span className="shrink-0 text-muted-foreground">· {hostOf(s.url)}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

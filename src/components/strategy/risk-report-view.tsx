import Link from "next/link";
import {
  AlertOctagonIcon,
  AlertTriangleIcon,
  ArrowRightIcon,
  BanknoteIcon,
  CalendarClockIcon,
  HandCoinsIcon,
  InfoIcon,
  PillIcon,
  ReceiptIcon,
  SparklesIcon,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { RISK_LEVEL_META, type RiskComponentKey, type RiskLevelValue, type RiskSeverity } from "@/lib/risk/risk-engine";
import type { RiskReportDTO } from "@/services/risk-report.service";

export const LEVEL_STYLE: Record<RiskLevelValue, { text: string; bg: string; stroke: string; bar: string }> = {
  LOW: { text: "text-primary", bg: "bg-primary/10", stroke: "stroke-primary", bar: "bg-primary" },
  MEDIUM: { text: "text-amber-600 dark:text-amber-400", bg: "bg-amber-500/10", stroke: "stroke-amber-500", bar: "bg-amber-500" },
  HIGH: { text: "text-orange-600 dark:text-orange-400", bg: "bg-orange-500/10", stroke: "stroke-orange-500", bar: "bg-orange-500" },
  CRITICAL: { text: "text-destructive", bg: "bg-destructive/10", stroke: "stroke-destructive", bar: "bg-destructive" },
};

const COMPONENT_ICON: Record<RiskComponentKey, LucideIcon> = {
  CASH: BanknoteIcon,
  COLLECTION: HandCoinsIcon,
  TAX: CalendarClockIcon,
  EXPENSE: ReceiptIcon,
};

const SEVERITY: Record<RiskSeverity, { label: string; icon: LucideIcon; cls: string }> = {
  critical: { label: "Acil", icon: AlertOctagonIcon, cls: "text-destructive bg-destructive/10" },
  warning: { label: "Önemli", icon: AlertTriangleIcon, cls: "text-amber-700 bg-amber-500/10 dark:text-amber-300" },
  info: { label: "Bilgi", icon: InfoIcon, cls: "text-muted-foreground bg-muted" },
};

/** 0–100 yarım daire skor göstergesi (renk + metin; yalnızca renge dayanmaz). */
export function RiskGauge({ score, level }: { score: number; level: RiskLevelValue }) {
  const r = 80;
  const len = Math.PI * r;
  const filled = (Math.max(0, Math.min(100, score)) / 100) * len;
  return (
    <div
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={score}
      aria-label={`Genel finansal risk skoru ${score} / 100, ${RISK_LEVEL_META[level].label}`}
      className="relative mx-auto w-full max-w-[15rem]"
      data-testid="risk-gauge"
    >
      <svg viewBox="0 0 200 112" className="w-full" aria-hidden>
        <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" className="stroke-muted" strokeWidth="16" strokeLinecap="round" />
        <path
          d="M 20 100 A 80 80 0 0 1 180 100"
          fill="none"
          className={cn(LEVEL_STYLE[level].stroke, "transition-[stroke-dasharray] duration-700")}
          strokeWidth="16"
          strokeLinecap="round"
          strokeDasharray={`${filled} ${len}`}
        />
      </svg>
      <div className="absolute inset-x-0 bottom-0 text-center">
        <p className="text-4xl font-semibold tabular-nums">{score}</p>
        <p className="text-xs text-muted-foreground">/ 100</p>
      </div>
    </div>
  );
}

export function RiskReportView({ report: r }: { report: RiskReportDTO }) {
  const style = LEVEL_STYLE[r.riskLevel];
  return (
    <div className="space-y-6" data-testid="risk-report" data-level={r.riskLevel}>
      <Card className="overflow-hidden">
        <CardContent className="grid items-center gap-6 pt-6 md:grid-cols-[16rem_1fr]">
          <div className="space-y-3 text-center">
            <RiskGauge score={r.riskScore} level={r.riskLevel} />
            <span className={cn("inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold", style.bg, style.text)}>{r.riskLevelLabel}</span>
          </div>
          <div className="space-y-3">
            <div>
              <p className="text-xs text-muted-foreground">Genel Finansal Risk Skoru · {r.periodTitle}</p>
              <p className="text-lg font-semibold">{RISK_LEVEL_META[r.riskLevel].description}</p>
              <p className="text-xs text-muted-foreground">
                0 = çok sağlıklı · 100 = kritik risk · Son hesaplama {new Date(r.updatedAt).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" })}
              </p>
            </div>
            {r.aiNote && (
              <p className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm leading-relaxed" data-testid="risk-ai-note">
                <SparklesIcon className="mt-0.5 size-4 shrink-0 text-primary" />
                <span>
                  <span className="font-medium">YERNEX AI yorumu: </span>
                  {r.aiNote}
                </span>
              </p>
            )}
            {r.findings.length > 0 && (
              <ul className="space-y-1.5" data-testid="risk-findings">
                {r.findings.map((f, i) => {
                  const S = SEVERITY[f.severity];
                  return (
                    <li key={i} className="flex items-start gap-2 text-sm">
                      <S.icon className={cn("mt-0.5 size-4 shrink-0", S.cls.split(" ")[0])} />
                      <span>
                        <span className="font-medium">{f.title}</span>
                        <span className="text-muted-foreground"> — {f.detail}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>

      <section aria-labelledby="risk-breakdown" className="space-y-3">
        <h2 id="risk-breakdown" className="text-base font-semibold">
          Risk kırılımı
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {r.components.map((c) => {
            const Icon = COMPONENT_ICON[c.key];
            const s = LEVEL_STYLE[c.level];
            return (
              <Card key={c.key} data-testid="risk-component" data-key={c.key}>
                <CardHeader className="gap-1">
                  <CardDescription className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <Icon className="size-4" /> {c.label}
                    </span>
                    <span className="text-[11px]">ağırlık %{Math.round(c.weight * 100)}</span>
                  </CardDescription>
                  <CardTitle className="text-xl tabular-nums">{c.headline}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 flex-1 rounded-full bg-muted" aria-hidden>
                      <div className={cn("h-full rounded-full", s.bar)} style={{ width: `${Math.max(c.score, 3)}%` }} />
                    </div>
                    <span className={cn("text-xs font-semibold tabular-nums", s.text)}>
                      {c.score} · {RISK_LEVEL_META[c.level].label.replace(" Risk", "")}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">{c.detail}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="risk-prescription" className="space-y-3">
        <h2 id="risk-prescription" className="flex items-center gap-2 text-base font-semibold">
          <PillIcon className="size-4 text-primary" /> Finansal Tavsiye Reçetesi
        </h2>
        <ol className="space-y-3" data-testid="risk-recommendations">
          {r.recommendations.map((rec) => {
            const S = SEVERITY[rec.severity];
            return (
              <li key={rec.priority}>
                <Card className="yx-lift">
                  <CardContent className="flex flex-col gap-3 pt-6 sm:flex-row sm:items-start">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-sm font-semibold tabular-nums">{rec.priority}</span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", S.cls)}>
                          <S.icon className="size-3" /> {S.label}
                        </span>
                        <p className="font-medium">{rec.title}</p>
                      </div>
                      <p className="text-sm leading-relaxed text-muted-foreground">{rec.detail}</p>
                    </div>
                    <Link href={rec.href} className="inline-flex shrink-0 items-center gap-1 self-start text-sm font-medium text-primary hover:underline">
                      Uygula <ArrowRightIcon className="size-3.5" />
                    </Link>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}

export function RiskLevelBadge({ level, score }: { level: RiskLevelValue; score: number }) {
  const s = LEVEL_STYLE[level];
  return (
    <Badge variant="outline" className={cn("border-transparent tabular-nums", s.bg, s.text)}>
      {score} · {RISK_LEVEL_META[level].label}
    </Badge>
  );
}

import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

/** Bütçe gerçekleşme çubuğu: maliyet / bütçe. Aşımda kırmızı + metin (yalnız renge dayanmaz). */
export function BudgetBar({ costTry, budgetTry, usedPct, overBudget }: { costTry: string; budgetTry: string | null; usedPct: number | null; overBudget: boolean }) {
  if (budgetTry === null || usedPct === null) {
    return <p className="text-xs text-muted-foreground">Bütçe tanımlanmadı · maliyet {formatMoney(costTry)}</p>;
  }
  const width = Math.min(100, Math.max(0, usedPct));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-muted-foreground">
          Bütçe gerçekleşme {overBudget && <span className="font-medium text-rose-700 dark:text-rose-400">· bütçe aşıldı</span>}
        </span>
        <span className={cn("font-medium tabular-nums", overBudget && "text-rose-700 dark:text-rose-400")}>%{usedPct.toLocaleString("tr-TR")}</span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(width)}
        aria-label="Bütçe gerçekleşme oranı"
      >
        <div
          className={cn("h-full rounded-full transition-[width]", overBudget ? "bg-rose-500" : usedPct >= 80 ? "bg-amber-500" : "bg-emerald-500")}
          style={{ width: `${width}%` }}
        />
      </div>
      <p className="text-[11px] text-muted-foreground tabular-nums">
        {formatMoney(costTry)} / {formatMoney(budgetTry)}
      </p>
    </div>
  );
}

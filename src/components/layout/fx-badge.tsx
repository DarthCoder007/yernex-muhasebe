import { getTcmbRates } from "@/services/exchange-rate.service";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const fmt = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
// Intl.NumberFormat string kabul eder; float'a çevirmeden biçimlendirir.
const format = (v: string) => fmt.format(v as unknown as number);

export async function FxBadge() {
  const fx = await getTcmbRates();
  const date = new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "long", year: "numeric" }).format(
    new Date(`${fx.date}T12:00:00`),
  );

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div className="flex h-10 items-center gap-4 rounded-lg border bg-background px-3 text-sm tabular-nums" />
        }
      >
        <span className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">USD</span>
          <span className="font-medium">{format(fx.rates.USD.selling)}</span>
        </span>
        <span className="h-4 w-px bg-border" />
        <span className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">EUR</span>
          <span className="font-medium">{format(fx.rates.EUR.selling)}</span>
        </span>
        {fx.source === "ORNEK" && (
          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
            ÖRNEK
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent>
        {fx.source === "TCMB" ? `TCMB döviz satış kuru · ${date}` : "TCMB'ye ulaşılamadı — örnek veri gösteriliyor"}
      </TooltipContent>
    </Tooltip>
  );
}

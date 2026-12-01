import { Decimal, formatMoney, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";

/**
 * Cari bakiye (şirket gözünden): > 0 cari borçlu → tahsil edilecek, < 0 cari alacaklı → ödenecek.
 */
export function ContactBalance({ value, className }: { value: string; className?: string }) {
  const d = new Decimal(value);
  if (d.isZero()) {
    return <span className={cn("text-muted-foreground tabular-nums", className)}>{formatMoney(0)}</span>;
  }
  const receivable = d.isPos();
  return (
    <span className={cn("inline-flex flex-col items-end leading-tight", className)}>
      <span
        className={cn(
          "font-medium tabular-nums",
          receivable ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400",
        )}
      >
        {formatMoney(d.abs())}
      </span>
      <span className="text-[11px] text-muted-foreground">{receivable ? "Tahsil edilecek" : "Ödenecek"}</span>
    </span>
  );
}

/** Muhasebe gösterimi: "₺1.200,00 (B)" borçlu, "(A)" alacaklı. */
export function formatBA(value: string) {
  const d = new Decimal(value);
  if (d.isZero()) return formatMoney(0);
  return `${formatMoney(d.abs())} (${d.isPos() ? "B" : "A"})`;
}

export function Money({
  value,
  currency = "TRY",
  className,
  muteZero = false,
}: {
  value: string;
  currency?: CurrencyCode;
  className?: string;
  muteZero?: boolean;
}) {
  const zero = new Decimal(value).isZero();
  return (
    <span className={cn("tabular-nums", muteZero && zero && "text-muted-foreground/60", className)}>
      {muteZero && zero ? "—" : formatMoney(value, currency)}
    </span>
  );
}

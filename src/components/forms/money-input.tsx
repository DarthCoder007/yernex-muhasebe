"use client";

import { Input } from "@/components/ui/input";
import { CURRENCY_SYMBOL, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";

/** Tutar girişi: TR biçimi ("1.234,56") kabul eder; sunucu tarafında Zod ile ayrıştırılır. */
export function MoneyInput({
  currency,
  className,
  ...props
}: React.ComponentProps<typeof Input> & { currency?: CurrencyCode | null }) {
  return (
    <div className="relative">
      <Input
        inputMode="decimal"
        autoComplete="off"
        placeholder="0,00"
        className={cn("h-10 text-right tabular-nums", currency && "pr-8", className)}
        {...props}
      />
      {currency && (
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
          {CURRENCY_SYMBOL[currency]}
        </span>
      )}
    </div>
  );
}

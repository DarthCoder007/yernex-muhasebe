import Link from "next/link";
import { AlertTriangleIcon, RepeatIcon } from "lucide-react";
import type { GenerationResult } from "@/services/recurring-invoice.service";

/** Sayfa açılışında otomatik üretilen tekrarlayan faturaların bildirimi. */
export function RecurringRunNotice({ result }: { result: GenerationResult }) {
  if (!result.generated.length && !result.errors.length) return null;
  const approved = result.generated.filter((g) => g.approved).length;
  return (
    <div className="grid gap-1.5" data-testid="recurring-run-notice">
      {result.generated.length > 0 && (
        <p className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-300" role="status">
          <RepeatIcon className="size-4" />
          {result.generated.length} tekrarlayan fatura üretildi
          {approved > 0 ? ` (${approved} onaylı, ${result.generated.length - approved} taslak)` : " (taslak)"}.
          {result.generated.length === 1 && (
            <Link href={`/satislar/${result.generated[0].invoiceId}`} className="font-medium underline underline-offset-2">
              Faturayı aç
            </Link>
          )}
        </p>
      )}
      {result.errors.map((e) => (
        <p key={`${e.templateId}-${e.runDate}`} className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300" role="alert">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
          “{e.templateName}” şablonundan fatura üretilemedi: {e.message}
        </p>
      ))}
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RecurringRunNotice } from "@/components/invoices/recurring-run-notice";
import type { GenerationResult } from "@/services/recurring-invoice.service";

/**
 * Sayfa / panel açılışında günü gelen tekrarlayan faturaları üretir (idempotent API).
 * Üretim sunucu bileşeni render'ında değil, bir route handler'da yapılır: render ön-render sırasında
 * askıya alınabilir veya tekrarlanabilir; veri yazan işlemler orada güvenilir değildir.
 */
export function RecurringAutoRun() {
  const router = useRouter();
  const started = useRef(false);
  const [result, setResult] = useState<GenerationResult | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    fetch("/api/v1/recurring-invoices/run", { method: "POST" })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        const data = json?.data as GenerationResult | undefined;
        if (!data || (!data.generated.length && !data.errors.length)) return;
        setResult(data);
        if (data.generated.length) router.refresh();
      })
      .catch(() => undefined);
  }, [router]);

  return result ? <RecurringRunNotice result={result} /> : null;
}

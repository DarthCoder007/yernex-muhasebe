"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon, RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { generateRiskReportAction } from "@/app/(dashboard)/risk-raporlari/actions";

/** Bu dönemin raporunu yeniden hesaplar (aynı dönem güncellenir) ve sayfayı yeniler. */
export function GenerateRiskReportButton({ periodType, label }: { periodType: "WEEKLY" | "MONTHLY"; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      onClick={() =>
        start(async () => {
          const res = await generateRiskReportAction(periodType);
          if (res.success) {
            toast.success(`${label} risk raporu güncellendi`);
            router.refresh();
          } else toast.error(res.error ?? "Rapor oluşturulamadı");
        })
      }
      disabled={pending}
      data-testid="generate-risk-report"
    >
      {pending ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
      {pending ? "Hesaplanıyor…" : "Yeni Rapor Oluştur"}
    </Button>
  );
}

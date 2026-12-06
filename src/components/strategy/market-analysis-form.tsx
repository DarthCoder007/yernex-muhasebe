"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { GlobeIcon, Loader2Icon, SearchIcon, SparklesIcon, TelescopeIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { AnimatePresence, motion } from "@/components/motion/motion";
import type { FormState } from "@/lib/form-state";
import { createMarketAnalysisAction } from "@/app/(dashboard)/pazar-analizi/actions";

const STEPS = [
  { icon: SearchIcon, text: "Sektördeki rakipler aranıyor…" },
  { icon: GlobeIcon, text: "Web siteleri ve fiyat sayfaları inceleniyor…" },
  { icon: TelescopeIcon, text: "Fiyat bantları karşılaştırılıyor…" },
  { icon: SparklesIcon, text: "YERNEX strateji tavsiyesi hazırlanıyor…" },
];

/** Analiz sürerken adım adım ilerleyen canlı yükleme göstergesi (web araması ~30–90 sn sürebilir). */
function AnalysisProgress() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => Math.min(n + 1, STEPS.length - 1)), 4_000);
    return () => clearInterval(t);
  }, []);
  const Step = STEPS[i];
  return (
    <div role="status" aria-live="polite" className="space-y-4 rounded-xl border border-primary/20 bg-primary/5 p-5" data-testid="market-progress">
      <div className="flex items-center gap-3">
        <span className="relative grid size-10 place-items-center rounded-xl bg-primary/15 text-primary">
          <motion.span
            className="absolute inset-0 rounded-xl border-2 border-primary/40"
            animate={{ scale: [1, 1.25, 1], opacity: [0.8, 0, 0.8] }}
            transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
          />
          <Step.icon className="size-5" />
        </span>
        <AnimatePresence mode="wait">
          <motion.p
            key={i}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.25 }}
            className="text-sm font-medium"
          >
            {Step.text}
          </motion.p>
        </AnimatePresence>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-primary/10">
        <motion.div
          className="h-full rounded-full bg-primary"
          initial={{ width: "8%" }}
          animate={{ width: `${((i + 1) / STEPS.length) * 92}%` }}
          transition={{ duration: 3.5, ease: "easeOut" }}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((k) => (
          <div key={k} className="h-24 animate-pulse rounded-lg bg-muted/70" style={{ animationDelay: `${k * 150}ms` }} />
        ))}
      </div>
    </div>
  );
}

export function MarketAnalysisForm({ canWrite, aiEnabled }: { canWrite: boolean; aiEnabled: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [state, setState] = useState<FormState>({});

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <TelescopeIcon className="size-4 text-primary" /> Yeni pazar analizi
        </CardTitle>
        <CardDescription>
          {aiEnabled
            ? "YERNEX AI, hedef pazardaki güncel rakipleri ve fiyat modellerini web aramasıyla analiz eder."
            : "YERNEX AI kapalı (anahtar yok veya çevrimdışı mod): sektöre göre şablon analiz üretilir."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (pending || !canWrite) return;
            const fd = new FormData(e.currentTarget);
            start(async () => {
              const res = await createMarketAnalysisAction(fd);
              setState(res);
              if (res.success && res.id) {
                toast.success("Pazar analizi hazır");
                router.push(`/pazar-analizi?id=${res.id}`);
              }
            });
          }}
        >
          <FormAlert message={state.error} />
          <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
            <Field
              label="Hizmet / ürün tanımı"
              htmlFor="sectorOrService"
              error={state.fieldErrors?.sectorOrService?.[0]}
              hint="Ne sattığınızı ve kime sattığınızı kısaca yazın"
            >
              <Input
                id="sectorOrService"
                name="sectorOrService"
                required
                minLength={3}
                maxLength={300}
                defaultValue={state.values?.sectorOrService}
                placeholder="Örn. KOBİ'lere aylık abonelikli ön muhasebe yazılımı"
                className="h-10"
                disabled={pending || !canWrite}
              />
            </Field>
            <Field label="Hedef pazar" htmlFor="targetRegion" error={state.fieldErrors?.targetRegion?.[0]}>
              <Input
                id="targetRegion"
                name="targetRegion"
                maxLength={80}
                defaultValue={state.values?.targetRegion ?? "Türkiye"}
                className="h-10"
                disabled={pending || !canWrite}
              />
            </Field>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              {canWrite ? "Analiz kaydedilir ve geçmiş listesinden tekrar açılabilir." : "Salt okunur kullanıcılar yeni analiz başlatamaz."}
            </p>
            <Button type="submit" disabled={pending || !canWrite}>
              {pending ? <Loader2Icon className="animate-spin" /> : <SparklesIcon />}
              {pending ? "Analiz ediliyor…" : "Analiz Et"}
            </Button>
          </div>
          {pending && <AnalysisProgress />}
        </form>
      </CardContent>
    </Card>
  );
}

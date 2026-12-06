"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon, TargetIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { Pick } from "@/components/team/pick";
import type { FormState } from "@/lib/form-state";
import { GOAL_METRICS, GOAL_METRIC_LABEL, type GoalMetric } from "@/lib/goals/progress";
import { createGoalAction, deleteGoalAction } from "@/app/(dashboard)/simulasyon/actions";

const METRIC_ITEMS = GOAL_METRICS.map((m) => ({ value: m, label: GOAL_METRIC_LABEL[m] }));

function currentQuarter(today: string) {
  return `${today.slice(0, 4)} Q${Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1}`;
}

export function GoalFormDialog({ today }: { today: string }) {
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setFormKey((k) => k + 1);
      }}
    >
      <DialogTrigger render={<Button className="h-9" />}>
        <TargetIcon /> Yeni Hedef
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Yeni Şirket Hedefi</DialogTitle>
          <DialogDescription>İlerleme, dönem içindeki onaylı fatura, gider ve nakit verisinden otomatik hesaplanır.</DialogDescription>
        </DialogHeader>
        <GoalForm key={formKey} today={today} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function GoalForm({ today, onDone }: { today: string; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [state, setState] = useState<FormState>({});
  const fe = (k: string) => state.fieldErrors?.[k]?.[0];
  const [title, setTitle] = useState("");
  const [metricType, setMetricType] = useState<GoalMetric>("REVENUE");
  const [targetValue, setTargetValue] = useState("");
  const [periodLabel, setPeriodLabel] = useState(currentQuarter(today));

  const submit = () =>
    start(async () => {
      const res = await createGoalAction({ title, metricType, targetValue, periodLabel });
      setState(res);
      if (res.success) {
        toast.success("Hedef eklendi");
        onDone();
        router.refresh();
      }
    });

  return (
    <form
      className="grid gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <FormAlert message={state.error} />
      <Field label="Hedef" htmlFor="goal-title" error={fe("title")}>
        <Input id="goal-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="Örn. Q4 cirosunu 2 milyon TL'ye çıkar" className="h-10" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Metrik" error={fe("metricType")}>
          <Pick items={METRIC_ITEMS} value={metricType} onChange={setMetricType} label="Metrik" />
        </Field>
        <Field
          label="Hedef değer"
          htmlFor="goal-target"
          error={fe("targetValue")}
          hint={metricType === "NEW_CUSTOMERS" ? "Müşteri sayısı" : metricType === "RUNWAY_MONTHS" ? "Ay" : "TL, KDV hariç"}
        >
          <Input id="goal-target" inputMode="decimal" value={targetValue} onChange={(e) => setTargetValue(e.target.value)} className="h-10" />
        </Field>
        <Field label="Dönem" htmlFor="goal-period" error={fe("periodLabel")} hint="2026 Q4 · 2026 H1 · 2026 · 2026-11">
          <Input id="goal-period" value={periodLabel} onChange={(e) => setPeriodLabel(e.target.value)} maxLength={20} className="h-10" />
        </Field>
      </div>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Vazgeç</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          Hedefi Kaydet
        </Button>
      </DialogFooter>
    </form>
  );
}

export function DeleteGoalButton({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="icon"
      disabled={pending}
      className="text-muted-foreground hover:text-destructive"
      aria-label={`${title} hedefini sil`}
      onClick={() =>
        start(async () => {
          const res = await deleteGoalAction(id);
          if (res.success) {
            toast.success("Hedef silindi");
            router.refresh();
          } else toast.error(res.error ?? "Silinemedi");
        })
      }
    >
      {pending ? <Loader2Icon className="animate-spin" /> : <Trash2Icon />}
    </Button>
  );
}

"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalculatorIcon, Loader2Icon, UserPlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { MoneyInput } from "@/components/forms/money-input";
import { formatMoney, parseDecimalInput } from "@/lib/money";
import type { FormState } from "@/lib/form-state";
import {
  EMPLOYER_COST_MODES,
  EMPLOYER_COST_MODE_LABEL,
  EMPLOYMENT_TYPES,
  EMPLOYMENT_TYPE_LABEL,
  PAYROLL_PARAMS,
  employerCost,
  estimateNetSalary,
  type EmployerCostMode,
  type EmploymentType,
} from "@/lib/team/payroll";
import { createEmployeeAction } from "@/app/(dashboard)/ekip/actions";
import { Pick } from "./pick";

const TYPE_ITEMS = EMPLOYMENT_TYPES.map((t) => ({ value: t, label: EMPLOYMENT_TYPE_LABEL[t] }));
const MODE_ITEMS = EMPLOYER_COST_MODES.map((m) => ({ value: m, label: EMPLOYER_COST_MODE_LABEL[m] }));

export function EmployeeFormDialog({ today }: { today: string }) {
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
        <UserPlusIcon /> Personel Ekle
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Yeni Personel</DialogTitle>
          <DialogDescription>Brüt maaşı girin; tahmini net maaş ve işveren maliyeti anında hesaplanır.</DialogDescription>
        </DialogHeader>
        <EmployeeForm key={formKey} today={today} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function EmployeeForm({ today, onDone }: { today: string; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [state, setState] = useState<FormState>({});
  const fe = (k: string) => state.fieldErrors?.[k]?.[0];

  const [fullName, setFullName] = useState("");
  const [tckn, setTckn] = useState("");
  const [roleTitle, setRoleTitle] = useState("");
  const [department, setDepartment] = useState("");
  const [type, setType] = useState<EmploymentType>("FULL_TIME");
  const [mode, setMode] = useState<EmployerCostMode>("STANDARD");
  const [gross, setGross] = useState("");
  const [startDate, setStartDate] = useState(today);
  const [leaveDays, setLeaveDays] = useState("14");

  const calc = useMemo(() => {
    const g = parseDecimalInput(gross, "money");
    if (!g || g.lte(0)) return null;
    return { ...estimateNetSalary(g, type), employerCost: employerCost(g, type, mode) };
  }, [gross, type, mode]);

  const submit = () =>
    start(async () => {
      const res = await createEmployeeAction({
        fullName,
        tckn,
        roleTitle,
        department,
        employmentType: type,
        costMode: mode,
        grossSalary: gross,
        startDate,
        annualLeaveDays: leaveDays,
      });
      setState(res);
      if (res.success) {
        toast.success("Personel eklendi");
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
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ad soyad" htmlFor="emp-name" error={fe("fullName")}>
          <Input id="emp-name" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} className="h-10" />
        </Field>
        <Field label="TCKN (opsiyonel)" htmlFor="emp-tckn" error={fe("tckn")}>
          <Input id="emp-tckn" inputMode="numeric" value={tckn} onChange={(e) => setTckn(e.target.value.replace(/\D/g, "").slice(0, 11))} className="h-10" />
        </Field>
        <Field label="Unvan" htmlFor="emp-role" error={fe("roleTitle")}>
          <Input id="emp-role" value={roleTitle} onChange={(e) => setRoleTitle(e.target.value)} maxLength={120} placeholder="Örn. Yazılım Geliştirici" className="h-10" />
        </Field>
        <Field label="Departman" htmlFor="emp-dept" error={fe("department")}>
          <Input id="emp-dept" value={department} onChange={(e) => setDepartment(e.target.value)} maxLength={120} placeholder="Örn. Ürün" className="h-10" />
        </Field>
        <Field label="Çalışma tipi" error={fe("employmentType")}>
          <Pick items={TYPE_ITEMS} value={type} onChange={setType} label="Çalışma tipi" />
        </Field>
        <Field label="İşveren maliyeti katsayısı" error={fe("costMode")} hint="Serbest çalışanda maliyet = brüt">
          <Pick items={MODE_ITEMS} value={mode} onChange={setMode} label="İşveren maliyeti katsayısı" />
        </Field>
        <Field label={type === "CONTRACTOR" ? "Aylık hizmet bedeli" : "Aylık brüt maaş"} htmlFor="emp-gross" error={fe("grossSalary")}>
          <MoneyInput id="emp-gross" currency="TRY" value={gross} onChange={(e) => setGross(e.target.value)} />
        </Field>
        <Field label="İşe giriş" htmlFor="emp-start" error={fe("startDate")}>
          <Input id="emp-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-10" />
        </Field>
        <Field label="Yıllık izin hakkı (gün)" htmlFor="emp-leave" error={fe("annualLeaveDays")}>
          <Input id="emp-leave" type="number" min={0} max={60} value={leaveDays} onChange={(e) => setLeaveDays(e.target.value)} className="h-10" />
        </Field>
      </div>

      <div className="rounded-lg border bg-muted/40 p-4" data-testid="salary-calculator" aria-live="polite">
        <p className="flex items-center gap-2 text-sm font-medium">
          <CalculatorIcon className="size-4 text-muted-foreground" /> Brüt → Net hesaplayıcı ({PAYROLL_PARAMS.year} tahmini)
        </p>
        {calc ? (
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-3">
            <Row label="SGK işçi (%14)" value={calc.sgkEmployee} />
            <Row label="İşsizlik (%1)" value={calc.unemploymentEmployee} />
            <Row label="Gelir vergisi" value={calc.incomeTax} />
            <Row label="Damga vergisi" value={calc.stampDuty} />
            <Row label="Tahmini net maaş" value={calc.net} strong />
            <Row label="İşveren maliyeti" value={calc.employerCost} strong />
          </dl>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">Brüt maaşı girdiğinizde kesintiler ve işveren maliyeti burada görünür.</p>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Asgari ücret istisnası uygulanır; gelir vergisi yıllık ortalama matrahla tahmin edilir. Kesin bordro için mali müşavirinize danışın.
        </p>
      </div>

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Vazgeç</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          Personeli Kaydet
        </Button>
      </DialogFooter>
    </form>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={strong ? "font-semibold tabular-nums" : "tabular-nums"}>{formatMoney(value)}</dd>
    </div>
  );
}

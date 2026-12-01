"use client";

import { useActionState, useState } from "react";
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { COMPANY_TYPES, createCompanySchema } from "@/lib/validations/company";
import { cn } from "@/lib/utils";
import { createCompanyAction } from "./actions";

type CompanyType = (typeof COMPANY_TYPES)[number]["value"];

type Values = {
  name: string;
  type: CompanyType | "";
  taxNumber: string;
  taxOffice: string;
  tradeRegistryNo: string;
  mersisNo: string;
  isEInvoiceUser: boolean;
};

const STEPS = [
  { title: "Şirket Bilgileri", description: "Ünvan ve şirket türü", fields: ["name", "type"] },
  {
    title: "Vergi & Sicil",
    description: "VKN/TCKN, vergi dairesi, sicil",
    fields: ["taxNumber", "taxOffice", "tradeRegistryNo", "mersisNo", "isEInvoiceUser"],
  },
  { title: "Onay", description: "Bilgileri kontrol edin", fields: [] },
] as const;

/** Aynı Zod şemasıyla yalnızca ilgili adımın alanlarını doğrular. */
function validateStep(values: Values, step: number): Record<string, string> {
  const result = createCompanySchema.safeParse(values);
  if (result.success) return {};
  const stepFields = new Set<string>(STEPS[step].fields);
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0]);
    if (stepFields.has(key) && !errors[key]) errors[key] = issue.message;
  }
  return errors;
}

export function CompanyWizard() {
  const [state, action, pending] = useActionState(createCompanyAction, {});
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<Values>({
    name: "",
    type: "",
    taxNumber: "",
    taxOffice: "",
    tradeRegistryNo: "",
    mersisNo: "",
    isEInvoiceUser: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Sunucudan dönen alan hataları (ör. VKN zaten kayıtlı) istemci hatalarının önüne geçer.
  const fieldError = (k: keyof Values) => errors[k] ?? state.fieldErrors?.[k]?.[0];

  const set = <K extends keyof Values>(k: K, v: Values[K]) => {
    setValues((prev) => ({ ...prev, [k]: v }));
    setErrors((prev) => {
      const rest = { ...prev };
      delete rest[k];
      return rest;
    });
  };

  const next = () => {
    const errs = validateStep(values, step);
    setErrors(errs);
    if (Object.keys(errs).length === 0) setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };

  const isSahis = values.type === "SAHIS";
  const typeLabel = COMPANY_TYPES.find((t) => t.value === values.type)?.label ?? "—";

  return (
    <form
      action={action}
      onSubmit={(e) => {
        // Son adımda tüm şemayı bir kez daha doğrula; hatalı adıma geri dön.
        for (let i = 0; i < STEPS.length - 1; i++) {
          const errs = validateStep(values, i);
          if (Object.keys(errs).length) {
            e.preventDefault();
            setErrors(errs);
            setStep(i);
            return;
          }
        }
      }}
    >
      <Stepper current={step} />

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>{STEPS[step].title}</CardTitle>
          <CardDescription>{STEPS[step].description}</CardDescription>
        </CardHeader>

        <CardContent className="grid gap-5">
          {step === 2 && <FormAlert message={state.error} />}

          {/* Adım 1 */}
          <div className={cn("grid gap-5", step !== 0 && "hidden")}>
            <Field
              label="Şirket Ünvanı"
              htmlFor="name"
              error={fieldError("name")}
              hint="Vergi levhasında yazdığı şekliyle"
            >
              <Input
                id="name"
                name="name"
                value={values.name}
                onChange={(e) => set("name", e.target.value)}
                placeholder="Örn. Anadolu Yazılım Teknolojileri Ltd. Şti."
                aria-invalid={!!fieldError("name")}
                className="h-10"
              />
            </Field>
            <Field label="Şirket Türü" error={fieldError("type")}>
              <Select
                name="type"
                items={COMPANY_TYPES as unknown as { value: string; label: string }[]}
                value={values.type || null}
                onValueChange={(v) => set("type", (v ?? "") as CompanyType)}
              >
                <SelectTrigger className="h-10 w-full" aria-invalid={!!fieldError("type")}>
                  <SelectValue placeholder="Seçin" />
                </SelectTrigger>
                <SelectContent>
                  {COMPANY_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          {/* Adım 2 */}
          <div className={cn("grid gap-5 sm:grid-cols-2", step !== 1 && "hidden")}>
            <Field
              label={isSahis ? "VKN veya TCKN" : "Vergi Kimlik No (VKN)"}
              htmlFor="taxNumber"
              error={fieldError("taxNumber")}
              hint={isSahis ? "10 haneli VKN veya 11 haneli TCKN" : "10 haneli"}
            >
              <Input
                id="taxNumber"
                name="taxNumber"
                inputMode="numeric"
                maxLength={11}
                value={values.taxNumber}
                onChange={(e) => set("taxNumber", e.target.value.replace(/\D/g, ""))}
                aria-invalid={!!fieldError("taxNumber")}
                className="h-10 font-mono tracking-wider"
              />
            </Field>
            <Field label="Vergi Dairesi" htmlFor="taxOffice" error={fieldError("taxOffice")}>
              <Input
                id="taxOffice"
                name="taxOffice"
                value={values.taxOffice}
                onChange={(e) => set("taxOffice", e.target.value)}
                placeholder="Örn. Kozyatağı"
                aria-invalid={!!fieldError("taxOffice")}
                className="h-10"
              />
            </Field>
            <Field
              label="Ticaret Sicil No"
              htmlFor="tradeRegistryNo"
              error={fieldError("tradeRegistryNo")}
              hint={isSahis ? "Opsiyonel" : undefined}
            >
              <Input
                id="tradeRegistryNo"
                name="tradeRegistryNo"
                value={values.tradeRegistryNo}
                onChange={(e) => set("tradeRegistryNo", e.target.value)}
                className="h-10"
              />
            </Field>
            <Field label="MERSİS No" htmlFor="mersisNo" error={fieldError("mersisNo")} hint="16 haneli, opsiyonel">
              <Input
                id="mersisNo"
                name="mersisNo"
                inputMode="numeric"
                maxLength={16}
                value={values.mersisNo}
                onChange={(e) => set("mersisNo", e.target.value.replace(/\D/g, ""))}
                aria-invalid={!!fieldError("mersisNo")}
                className="h-10 font-mono tracking-wider"
              />
            </Field>
            <label
              htmlFor="isEInvoiceUser"
              className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border p-4 sm:col-span-2"
            >
              <span className="space-y-1">
                <span className="block text-sm font-medium">e-Fatura mükellefiyim</span>
                <span className="block text-xs text-muted-foreground">
                  GİB e-Fatura sistemine kayıtlıysanız işaretleyin. Kayıtlı alıcılara E-Fatura, diğerlerine E-Arşiv
                  kesilir.
                </span>
              </span>
              <Switch
                id="isEInvoiceUser"
                name="isEInvoiceUser"
                value="true"
                checked={values.isEInvoiceUser}
                onCheckedChange={(c) => set("isEInvoiceUser", c)}
              />
            </label>
          </div>

          {/* Adım 3 */}
          {step === 2 && (
            <dl className="grid gap-3 text-sm">
              <Summary label="Ünvan" value={values.name} />
              <Summary label="Tür" value={typeLabel} />
              <Separator />
              <Summary
                label={values.taxNumber.length === 11 ? "TCKN" : "VKN"}
                value={<span className="font-mono">{values.taxNumber}</span>}
              />
              <Summary label="Vergi Dairesi" value={values.taxOffice} />
              <Summary label="Ticaret Sicil No" value={values.tradeRegistryNo || "—"} />
              <Summary label="MERSİS No" value={values.mersisNo || "—"} />
              <Summary label="e-Fatura Mükellefi" value={values.isEInvoiceUser ? "Evet" : "Hayır"} />
              <Separator />
              <p className="text-xs text-muted-foreground">
                Şirketiniz oluşturulduğunda varsayılan gider kategorileri ve bir &quot;Merkez Kasa&quot; hesabı
                açılacak, siz de <strong>Sahip</strong> rolüyle eklenmiş olacaksınız.
              </p>
            </dl>
          )}
        </CardContent>

        <CardFooter className="justify-between border-t">
          <Button
            type="button"
            variant="ghost"
            onClick={() => setStep((s) => s - 1)}
            className={cn(step === 0 && "invisible")}
          >
            <ArrowLeftIcon /> Geri
          </Button>
          {step < STEPS.length - 1 ? (
            <Button type="button" onClick={next}>
              Devam <ArrowRightIcon />
            </Button>
          ) : (
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2Icon className="animate-spin" /> : <CheckIcon />}
              Şirketi Oluştur
            </Button>
          )}
        </CardFooter>
      </Card>
    </form>
  );
}

function Summary({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[10rem_1fr] gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}

function Stepper({ current }: { current: number }) {
  return (
    <ol className="grid grid-cols-3 gap-3">
      {STEPS.map((s, i) => (
        <li key={s.title} className="space-y-2">
          <div className={cn("h-1 rounded-full bg-border transition-colors", i <= current && "bg-primary")} />
          <p className={cn("text-xs font-medium", i === current ? "text-foreground" : "text-muted-foreground")}>
            {i + 1}. {s.title}
          </p>
        </li>
      ))}
    </ol>
  );
}

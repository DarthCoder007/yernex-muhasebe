"use client";

import { useActionState, useEffect, useState } from "react";
import { AlertTriangleIcon, Loader2Icon, SaveIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { PartnersEditor, cleanPartners, type PartnerRow } from "@/components/company/partners-editor";
import { CompanyTypeNotes } from "@/components/company/company-type-notes";
import { COMPANY_TYPE_META } from "@/lib/company-types";
import type { CompanyDetails } from "@/services/company.service";
import { updateCompanyAction } from "./actions";

const toRows = (c: CompanyDetails): PartnerRow[] =>
  c.partners.map((p) => ({
    kind: p.kind,
    name: p.name,
    taxNumber: p.taxNumber ?? "",
    sharePercent: p.sharePercent ? p.sharePercent.replace(/\.00$/, "") : "",
    title: p.title ?? "",
  }));

const trCapital = (v: string | null) => (v ? v.replace(".", ",") : "");

export function CompanySettingsForm({ company, canEdit }: { company: CompanyDetails; canEdit: boolean }) {
  const [state, action, pending] = useActionState(updateCompanyAction, {});
  const [partners, setPartners] = useState<PartnerRow[]>(() => toRows(company));
  const [eInvoice, setEInvoice] = useState(company.isEInvoiceUser);
  const meta = COMPANY_TYPE_META[company.type];
  const err = (k: string) => state.fieldErrors?.[k]?.[0];
  const errors = Object.fromEntries(Object.entries(state.fieldErrors ?? {}).map(([k, v]) => [k, v?.[0]]));
  const v = (k: keyof CompanyDetails) => state.values?.[k] ?? (company[k] as string | null) ?? "";

  useEffect(() => {
    if (state.success) toast.success("Şirket bilgileri güncellendi");
  }, [state]);

  const sendPartners = cleanPartners(partners.filter((p) => p.kind === "ORTAK" || meta.hasBoard));
  const isCapitalType = company.type === "LIMITED" || company.type === "ANONIM";

  return (
    <form action={action} className="grid gap-6 xl:grid-cols-[1fr_22rem]" data-testid="company-settings">
      <input type="hidden" name="partners" value={company.type === "SAHIS" ? "[]" : JSON.stringify(sendPartners)} />
      <input type="hidden" name="isEInvoiceUser" value={eInvoice ? "true" : "false"} />
      <div className="grid gap-6">
        {company.missing.length > 0 && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
            <span>
              {meta.short} için zorunlu alanlar eksik: <strong>{company.missing.join(", ")}</strong>
            </span>
          </div>
        )}
        <FormAlert message={state.error} />

        <Card>
          <CardHeader>
            <CardTitle>Şirket Bilgileri</CardTitle>
            <CardDescription>
              {meta.label} · {company.taxIdType} <span className="font-mono">{company.taxNumber}</span> (tür ve vergi kimliği değiştirilemez)
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5 sm:grid-cols-2">
            <Field label="Şirket Ünvanı" htmlFor="name" error={err("name")} className="sm:col-span-2">
              <Input id="name" name="name" defaultValue={v("name")} disabled={!canEdit} className="h-10" />
            </Field>
            <Field label="Vergi Dairesi" htmlFor="taxOffice" error={err("taxOffice")}>
              <Input id="taxOffice" name="taxOffice" defaultValue={v("taxOffice")} disabled={!canEdit} className="h-10" />
            </Field>
            <Field label="Ticaret Sicil No" htmlFor="tradeRegistryNo" error={err("tradeRegistryNo")} hint={meta.requiresRegistry ? "Zorunlu" : "Opsiyonel"}>
              <Input id="tradeRegistryNo" name="tradeRegistryNo" defaultValue={v("tradeRegistryNo")} disabled={!canEdit} className="h-10" />
            </Field>
            <Field label="MERSİS No" htmlFor="mersisNo" error={err("mersisNo")} hint={meta.requiresRegistry ? "16 haneli, zorunlu" : "16 haneli, opsiyonel"}>
              <Input id="mersisNo" name="mersisNo" inputMode="numeric" maxLength={16} defaultValue={v("mersisNo")} disabled={!canEdit} className="h-10 font-mono" />
            </Field>
            {isCapitalType ? (
              <Field label="Sermaye (TL)" htmlFor="capital" error={err("capital")}>
                <Input id="capital" name="capital" inputMode="decimal" defaultValue={state.values?.capital ?? trCapital(company.capital)} disabled={!canEdit} className="h-10 tabular-nums" />
              </Field>
            ) : (
              <input type="hidden" name="capital" value="" />
            )}
            <Field label="E-posta" htmlFor="email" error={err("email")}>
              <Input id="email" name="email" type="email" defaultValue={v("email")} disabled={!canEdit} className="h-10" />
            </Field>
            <Field label="Telefon" htmlFor="phone" error={err("phone")}>
              <Input id="phone" name="phone" defaultValue={v("phone")} disabled={!canEdit} className="h-10" />
            </Field>
            <Field label="Adres" htmlFor="address" error={err("address")} className="sm:col-span-2">
              <Input id="address" name="address" defaultValue={v("address")} disabled={!canEdit} className="h-10" />
            </Field>
            <Field label="İlçe" htmlFor="district" error={err("district")}>
              <Input id="district" name="district" defaultValue={v("district")} disabled={!canEdit} className="h-10" />
            </Field>
            <Field label="İl" htmlFor="city" error={err("city")}>
              <Input id="city" name="city" defaultValue={v("city")} disabled={!canEdit} className="h-10" />
            </Field>
            <label htmlFor="eInvoice" className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border p-4 sm:col-span-2">
              <span className="space-y-1">
                <span className="block text-sm font-medium">e-Fatura mükellefiyim</span>
                <span className="block text-xs text-muted-foreground">Kayıtlı alıcılara E-Fatura, diğerlerine E-Arşiv kesilir.</span>
              </span>
              <Switch id="eInvoice" checked={eInvoice} onCheckedChange={setEInvoice} disabled={!canEdit} />
            </label>
          </CardContent>
        </Card>

        {company.type !== "SAHIS" && (
          <Card>
            <CardHeader>
              <CardTitle>{company.type === "ANONIM" ? "Ortaklar & Yönetim Kurulu" : "Ortaklar"}</CardTitle>
              <CardDescription>
                {company.type === "ORTAKLIK"
                  ? "En az 2 ortak; TCKN/VKN ve pay oranı zorunlu, toplam %100. Kâr/zarar bu paylara göre dağıtılır."
                  : "Opsiyonel. Pay girilirse toplam %100 olmalıdır."}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-5">
              <PartnersEditor kind="ORTAK" rows={partners} onChange={setPartners} errors={errors} disabled={!canEdit} requireShares={company.type === "ORTAKLIK"} />
              {meta.hasBoard && (
                <div className="grid gap-2">
                  <p className="text-sm font-medium">Yönetim Kurulu</p>
                  <PartnersEditor kind="YONETIM_KURULU" rows={partners} onChange={setPartners} errors={errors} disabled={!canEdit} />
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      <div className="grid content-start gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Mevzuat Notları</CardTitle>
          </CardHeader>
          <CardContent>
            <CompanyTypeNotes type={company.type} />
          </CardContent>
          {canEdit && (
            <CardFooter className="border-t">
              <Button type="submit" disabled={pending} className="w-full">
                {pending ? <Loader2Icon className="animate-spin" /> : <SaveIcon />}
                Kaydet
              </Button>
            </CardFooter>
          )}
        </Card>
        {!canEdit && <p className="text-xs text-muted-foreground">Şirket bilgilerini yalnızca Sahip veya Yönetici değiştirebilir.</p>}
      </div>
    </form>
  );
}

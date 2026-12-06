"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, Loader2Icon, PlusIcon, SaveIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { MoneyInput } from "@/components/forms/money-input";
import { CURRENCY_OPTIONS } from "@/lib/validations/account";
import { DEFAULT_SERIES, INVOICE_TYPES, type InvoiceTypeValue } from "@/lib/validations/invoice";
import { Decimal, formatMoney, parseDecimalInput, round2, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  STOPAJ_PRESETS,
  TEVKIFAT_CODES,
  UNIT_CODES,
  VAT_EXEMPTION_CODES,
  VAT_RATES,
  calculateInvoice,
  calculateLine,
  tevkifatRateForCode,
  type TaxLineInput,
} from "@/services/tax-engine";
import type { ContactOption } from "@/services/contact.service";
import type { FxRates } from "@/services/exchange-rate.service";
import type { ProjectOption } from "@/services/project.service";
import { createInvoiceAction } from "@/app/(dashboard)/satislar/actions";
import { useAiPrefill } from "@/lib/ai/prefill-store";
import type { InvoicePrefill } from "@/lib/ai/types";
import { AiFilledBadge } from "@/components/ai/ai-filled-badge";

type Line = {
  key: string;
  name: string;
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  discountRate: string;
  vatRate: string;
  vatExemptionCode: string;
  tevkifatCode: string;
};

type Props = {
  direction: "SATIS" | "ALIS";
  contacts: ContactOption[];
  rates: FxRates["rates"];
  today: string;
  /** V3 · opsiyonel proje bağlantısı */
  projects?: ProjectOption[];
  initialProjectId?: string;
};

const NONE = "__none__";
const trNum = (s: string) => s.replace(".", ",");

const UNIT_ITEMS = UNIT_CODES.map((u) => ({ value: u.code, label: u.label }));
const VAT_ITEMS = VAT_RATES.map((r) => ({ value: String(r), label: `%${r}` }));
const TEVKIFAT_ITEMS = [
  { value: NONE, label: "Tevkifat yok" },
  ...TEVKIFAT_CODES.map((t) => ({ value: t.code, label: `${t.code} · ${t.ratio}` })),
];
const EXEMPTION_ITEMS = VAT_EXEMPTION_CODES.map((c) => ({ value: c.code, label: `${c.code} · ${c.label}` }));
const STOPAJ_ITEMS = STOPAJ_PRESETS.map((r) => ({ value: String(r), label: r === 0 ? "Yok" : `%${r}` }));

function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Satırı motora uygun girdiye çevirir; eksik/geçersiz alan varsa null (özet hesaplamasına katılmaz). */
function toTaxInput(l: Line): TaxLineInput | null {
  const quantity = parseDecimalInput(l.quantity, "rate");
  const unitPrice = parseDecimalInput(l.unitPrice, "money");
  const discountRate = l.discountRate.trim() ? parseDecimalInput(l.discountRate, "rate") : new Decimal(0);
  if (!quantity?.gt(0) || !unitPrice || unitPrice.isNeg() || !discountRate || discountRate.isNeg() || discountRate.gt(100)) {
    return null;
  }
  const vatRate = Number(l.vatRate);
  return {
    quantity,
    unitPrice,
    discountRate,
    vatRate,
    tevkifatRate: vatRate > 0 && l.tevkifatCode ? tevkifatRateForCode(l.tevkifatCode) : 0,
  };
}

/**
 * YERNEX AI'dan gelen ön doldurma aksiyonunu benimseyip formu yeniden kurar
 * (sayfa zaten açıkken gelen yeni komut da formu baştan doldurur).
 */
export function InvoiceForm(props: Props) {
  const [prefill, setPrefill] = useState<InvoicePrefill>();
  const [formKey, setFormKey] = useState(0);
  useAiPrefill("invoice", (pf) => {
    if (pf.direction !== props.direction) return;
    setPrefill(pf);
    setFormKey((k) => k + 1);
  });
  return <InvoiceFormInner key={formKey} {...props} prefill={prefill} />;
}

function InvoiceFormInner({ direction, contacts, rates, today, prefill, projects = [], initialProjectId }: Props & { prefill?: InvoicePrefill }) {
  const router = useRouter();
  const isSale = direction === "SATIS";
  const keySeq = useRef(1);
  const newLine = (vatRate = "20", vatExemptionCode = ""): Line => ({
    key: `l${keySeq.current++}`,
    name: "",
    description: "",
    quantity: "1",
    unit: "C62",
    unitPrice: "",
    discountRate: "",
    vatRate,
    vatExemptionCode,
    tevkifatCode: "",
  });

  const initialContact = contacts.find((c) => c.id === prefill?.contactId) ?? null;
  const initialType: InvoiceTypeValue = isSale && initialContact?.isEInvoiceUser ? "E_FATURA" : "E_ARSIV";
  const initialCurrency: CurrencyCode = prefill?.currency ?? initialContact?.currency ?? "TRY";

  const [contact, setContact] = useState<ContactOption | null>(initialContact);
  const [type, setType] = useState<InvoiceTypeValue>(initialType);
  const [typeTouched, setTypeTouched] = useState(false);
  const [series, setSeries] = useState(DEFAULT_SERIES[initialType]);
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [issueDate, setIssueDate] = useState(today);
  const [dueDate, setDueDate] = useState(addDays(today, 30));
  const [currency, setCurrency] = useState<CurrencyCode>(initialCurrency);
  const [exchangeRate, setExchangeRate] = useState(initialCurrency === "TRY" ? "" : trNum(rates[initialCurrency].buying));
  const [stopajRate, setStopajRate] = useState("0");
  const [notes, setNotes] = useState("");
  const [projectId, setProjectId] = useState(projects.some((p) => p.id === initialProjectId) ? initialProjectId! : NONE);
  const [lines, setLines] = useState<Line[]>(() => [
    {
      key: "l0",
      name: prefill?.itemName ?? "",
      description: "",
      quantity: prefill?.quantity ?? "1",
      unit: "C62",
      unitPrice: prefill?.unitPrice ?? "",
      discountRate: "",
      vatRate: prefill?.vatRate ?? "20",
      vatExemptionCode: "",
      tevkifatCode: "",
    },
  ]);

  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const fe = (k: string) => errors[k]?.[0];

  const typeOptions = isSale ? INVOICE_TYPES : INVOICE_TYPES.filter((t) => t.value === "E_FATURA" || t.value === "E_ARSIV");
  const suggestedType: InvoiceTypeValue | null = contact ? (contact.isEInvoiceUser ? "E_FATURA" : "E_ARSIV") : null;
  const typeMismatch =
    isSale && contact && (type === "E_FATURA" || type === "E_ARSIV") && suggestedType !== type;

  // ---------------------------------------------------------------------------
  // Olaylar
  // ---------------------------------------------------------------------------

  const changeType = (t: InvoiceTypeValue, manual = true) => {
    setType(t);
    if (manual) setTypeTouched(true);
    setSeries(DEFAULT_SERIES[t]);
    if (t === "IHRACAT") {
      setLines((ls) => ls.map((l) => ({ ...l, vatRate: "0", vatExemptionCode: l.vatExemptionCode || "301", tevkifatCode: "" })));
    }
  };

  const changeContact = (c: ContactOption | null) => {
    setContact(c);
    // Alıcının e-Fatura mükellefiyetine göre tip önerisi (ihracat/proforma elle seçildiyse dokunma).
    if (c && isSale && (!typeTouched || type === "E_FATURA" || type === "E_ARSIV")) {
      changeType(c.isEInvoiceUser ? "E_FATURA" : "E_ARSIV", false);
    }
    if (c && c.currency !== currency) changeCurrency(c.currency);
  };

  const changeCurrency = (c: CurrencyCode) => {
    setCurrency(c);
    // Fatura kuru önerisi: TCMB döviz alış kuru (kullanıcı değiştirebilir).
    setExchangeRate(c === "TRY" ? "" : trNum(rates[c].buying));
  };

  const updateLine = (key: string, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const changeVat = (key: string, vatRate: string) =>
    updateLine(key, vatRate === "0" ? { vatRate, tevkifatCode: "", vatExemptionCode: type === "IHRACAT" ? "301" : "" } : { vatRate, vatExemptionCode: "" });

  // ---------------------------------------------------------------------------
  // Canlı hesaplama — sunucuyla aynı vergi motoru
  // ---------------------------------------------------------------------------

  const lineResults = useMemo(
    () =>
      lines.map((l) => {
        const input = toTaxInput(l);
        if (!input) return null;
        try {
          return calculateLine(input);
        } catch {
          return null;
        }
      }),
    [lines],
  );

  const totals = useMemo(() => {
    const inputs = lines.map(toTaxInput).filter((x): x is TaxLineInput => x !== null);
    if (inputs.length === 0) return null;
    try {
      return calculateInvoice({ lines: inputs, stopajRate });
    } catch {
      return null;
    }
  }, [lines, stopajRate]);

  const rateD = currency !== "TRY" ? parseDecimalInput(exchangeRate, "rate") : new Decimal(1);

  // ---------------------------------------------------------------------------
  // Kaydet
  // ---------------------------------------------------------------------------

  const submit = (approve: boolean) => {
    setFormError(undefined);
    const payload = {
      direction,
      type,
      contactId: contact?.id ?? "",
      series: isSale ? series : undefined,
      invoiceNumber: isSale ? undefined : invoiceNumber,
      issueDate,
      dueDate,
      currency,
      exchangeRate: currency === "TRY" ? undefined : exchangeRate,
      stopajRate,
      notes,
      projectId: projectId === NONE ? "" : projectId,
      items: lines.map((l) => ({
        name: l.name,
        description: l.description,
        quantity: l.quantity,
        unit: l.unit,
        unitPrice: l.unitPrice,
        discountRate: l.discountRate,
        vatRate: l.vatRate,
        vatExemptionCode: l.vatRate === "0" ? l.vatExemptionCode : "",
        tevkifatCode: l.vatRate !== "0" ? l.tevkifatCode : "",
      })),
    };
    startTransition(async () => {
      const res = await createInvoiceAction(payload, approve);
      if (res.success && res.id) {
        if (res.warning) toast.warning(res.warning);
        else toast.success(approve ? "Fatura onaylandı" : "Taslak kaydedildi");
        router.push(`/satislar/${res.id}`);
        return;
      }
      setErrors(res.fieldErrors ?? {});
      setFormError(res.error);
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  };

  const year = issueDate.slice(0, 4);
  const payableLabel = isSale ? "Tahsil Edilecek Net Tutar" : "Ödenecek Net Tutar";

  return (
    <div className="space-y-6">
      <FormAlert message={formError} />
      {prefill && (
        <div className="yx-rise flex flex-wrap items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-sm">
          <AiFilledBadge />
          <span className="text-muted-foreground">Alanları kontrol edin; taslak olarak kaydedebilir veya onaylayabilirsiniz.</span>
        </div>
      )}

      {/* Belge başlığı */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Fatura Bilgileri</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          <Field label={isSale ? "Müşteri" : "Tedarikçi"} error={fe("contactId")} className="md:col-span-2">
            <Combobox
              items={contacts}
              value={contact}
              onValueChange={(c) => changeContact((c as ContactOption | null) ?? null)}
              itemToStringLabel={(c: ContactOption) => c.name}
              isItemEqualToValue={(a: ContactOption, b: ContactOption) => a.id === b.id}
              filter={(c: ContactOption, q: string) => {
                const query = q.trim().toLocaleLowerCase("tr-TR");
                return !query || c.name.toLocaleLowerCase("tr-TR").includes(query) || !!c.taxNumber?.startsWith(query);
              }}
            >
              <ComboboxInput placeholder="Unvan veya VKN/TCKN ile ara…" className="h-10 w-full" aria-invalid={!!fe("contactId")} />
              <ComboboxContent>
                <ComboboxEmpty>Cari bulunamadı. Önce Cari Hesaplar&apos;dan ekleyin.</ComboboxEmpty>
                <ComboboxList>
                  {(c: ContactOption) => (
                    <ComboboxItem key={c.id} value={c}>
                      <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
                        <span className="truncate">{c.name}</span>
                        <span className="shrink-0 font-mono text-xs text-muted-foreground">{c.taxNumber ?? ""}</span>
                      </span>
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
            {contact && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                {contact.isEInvoiceUser ? <Badge variant="secondary">e-Fatura mükellefi</Badge> : <Badge variant="outline">e-Fatura mükellefi değil</Badge>}
                {contact.taxNumber && <span className="font-mono">{contact.taxIdType} {contact.taxNumber}</span>}
              </div>
            )}
          </Field>

          <Field
            label="Fatura Tipi"
            error={fe("type")}
            hint={
              typeMismatch
                ? undefined
                : isSale && suggestedType
                  ? `Önerilen: ${suggestedType === "E_FATURA" ? "e-Fatura" : "e-Arşiv"}`
                  : undefined
            }
          >
            <Select
              items={typeOptions as unknown as { value: string; label: string }[]}
              value={type}
              onValueChange={(v) => v && changeType(v as InvoiceTypeValue)}
            >
              <SelectTrigger className="h-10 w-full" aria-invalid={!!fe("type") || !!typeMismatch}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {typeOptions.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {typeMismatch && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Alıcı {contact!.isEInvoiceUser ? "e-Fatura mükellefi; e-Fatura" : "e-Fatura mükellefi değil; e-Arşiv"} düzenlenmelidir.
              </p>
            )}
          </Field>

          {isSale ? (
            <Field label="Seri / Fatura No" error={fe("series")} hint="Sıra numarası onayda atanır">
              <div className="flex h-10 items-center rounded-lg border bg-muted/30 pr-3 font-mono text-sm">
                <input
                  value={series}
                  onChange={(e) => setSeries(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3))}
                  className="h-full w-14 rounded-l-lg bg-background px-2.5 font-semibold tracking-wider outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  aria-label="Seri"
                  maxLength={3}
                />
                <span className="pl-1 text-muted-foreground">
                  {year}
                  <span className="opacity-60">#########</span>
                </span>
              </div>
            </Field>
          ) : (
            <Field label="Tedarikçi Fatura No" htmlFor="inv-no" error={fe("invoiceNumber")} hint="Örn. ABC2026000000123">
              <Input
                id="inv-no"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value.toUpperCase())}
                maxLength={16}
                className="h-10 font-mono tracking-wider"
                aria-invalid={!!fe("invoiceNumber")}
              />
            </Field>
          )}

          <Field label="Fatura Tarihi" htmlFor="inv-date" error={fe("issueDate")}>
            <Input id="inv-date" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} className="h-10" />
          </Field>

          <Field label="Vade Tarihi" htmlFor="inv-due" error={fe("dueDate")}>
            <Input id="inv-due" type="date" value={dueDate} min={issueDate} onChange={(e) => setDueDate(e.target.value)} className="h-10" />
            <div className="flex gap-1">
              {[0, 15, 30, 60].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDueDate(addDays(issueDate, d))}
                  className="rounded-md border px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  {d === 0 ? "Peşin" : `${d} gün`}
                </button>
              ))}
            </div>
          </Field>

          <Field label="Para Birimi" error={fe("currency")}>
            <Select
              items={CURRENCY_OPTIONS as unknown as { value: string; label: string }[]}
              value={currency}
              onValueChange={(v) => v && changeCurrency(v as CurrencyCode)}
            >
              <SelectTrigger className="h-10 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CURRENCY_OPTIONS.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          {currency !== "TRY" && (
            <Field label={`Kur (1 ${currency} = ? TL)`} htmlFor="inv-rate" error={fe("exchangeRate")} hint="TCMB döviz alış kuru önerildi">
              <Input
                id="inv-rate"
                inputMode="decimal"
                value={exchangeRate}
                onChange={(e) => setExchangeRate(e.target.value)}
                className="h-10 text-right tabular-nums"
                aria-invalid={!!fe("exchangeRate")}
              />
            </Field>
          )}
        </CardContent>
      </Card>

      {/* Satırlar */}
      <Card className="gap-0 py-0">
        <CardHeader className="border-b py-4">
          <CardTitle className="text-base">Ürün / Hizmet Satırları</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <div className="min-w-[1080px]">
            <div className="grid grid-cols-[1.5rem_minmax(14rem,1fr)_5.5rem_6.5rem_8.5rem_4.5rem_5.5rem_12rem_8.5rem_2.25rem] gap-2 border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground">
              <span>#</span>
              <span>Ürün / Hizmet</span>
              <span className="text-right">Miktar</span>
              <span>Birim</span>
              <span className="text-right">Birim Fiyat</span>
              <span className="text-right">İsk. %</span>
              <span>KDV</span>
              <span>Tevkifat / İstisna</span>
              <span className="text-right">Tutar</span>
              <span />
            </div>
            {lines.map((l, i) => {
              const r = lineResults[i];
              const err = (f: string) => fe(`items.${i}.${f}`);
              const lineErrors = ["name", "quantity", "unitPrice", "discountRate", "vatRate", "vatExemptionCode", "tevkifatCode"]
                .map(err)
                .filter(Boolean);
              return (
                <div key={l.key} className="border-b px-4 py-2.5 last:border-b-0">
                  <div className="grid grid-cols-[1.5rem_minmax(14rem,1fr)_5.5rem_6.5rem_8.5rem_4.5rem_5.5rem_12rem_8.5rem_2.25rem] items-start gap-2">
                    <span className="pt-2.5 text-xs text-muted-foreground tabular-nums">{i + 1}</span>
                    <div className="space-y-1.5">
                      <Input
                        value={l.name}
                        onChange={(e) => updateLine(l.key, { name: e.target.value })}
                        placeholder="Ürün veya hizmet adı"
                        aria-invalid={!!err("name")}
                        className="h-9"
                      />
                      <Input
                        value={l.description}
                        onChange={(e) => updateLine(l.key, { description: e.target.value })}
                        placeholder="Açıklama (opsiyonel)"
                        className="h-8 border-dashed text-xs"
                      />
                    </div>
                    <Input
                      inputMode="decimal"
                      value={l.quantity}
                      onChange={(e) => updateLine(l.key, { quantity: e.target.value })}
                      aria-invalid={!!err("quantity")}
                      className="h-9 text-right tabular-nums"
                    />
                    <Select items={UNIT_ITEMS} value={l.unit} onValueChange={(v) => v && updateLine(l.key, { unit: v as string })}>
                      <SelectTrigger className="h-9 w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {UNIT_ITEMS.map((u) => (
                          <SelectItem key={u.value} value={u.value}>
                            {u.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <MoneyInput
                      value={l.unitPrice}
                      onChange={(e) => updateLine(l.key, { unitPrice: e.target.value })}
                      aria-invalid={!!err("unitPrice")}
                      className="h-9"
                    />
                    <Input
                      inputMode="decimal"
                      value={l.discountRate}
                      placeholder="0"
                      onChange={(e) => updateLine(l.key, { discountRate: e.target.value })}
                      aria-invalid={!!err("discountRate")}
                      className="h-9 text-right tabular-nums"
                    />
                    <Select items={VAT_ITEMS} value={l.vatRate} onValueChange={(v) => v && changeVat(l.key, v as string)}>
                      <SelectTrigger className="h-9 w-full" aria-invalid={!!err("vatRate")}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {VAT_ITEMS.map((v) => (
                          <SelectItem key={v.value} value={v.value} disabled={type === "IHRACAT" && v.value !== "0"}>
                            {v.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {l.vatRate === "0" ? (
                      <Select
                        items={EXEMPTION_ITEMS}
                        value={l.vatExemptionCode || null}
                        onValueChange={(v) => updateLine(l.key, { vatExemptionCode: (v as string) ?? "" })}
                      >
                        <SelectTrigger className="h-9 w-full" aria-invalid={!!err("vatExemptionCode")}>
                          <SelectValue placeholder="İstisna kodu seçin" />
                        </SelectTrigger>
                        <SelectContent className="w-80">
                          {EXEMPTION_ITEMS.map((c) => (
                            <SelectItem key={c.value} value={c.value}>
                              {c.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <Select
                        items={TEVKIFAT_ITEMS}
                        value={l.tevkifatCode || NONE}
                        onValueChange={(v) => updateLine(l.key, { tevkifatCode: v === NONE || !v ? "" : (v as string) })}
                      >
                        <SelectTrigger className="h-9 w-full" aria-invalid={!!err("tevkifatCode")}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="w-96">
                          {TEVKIFAT_ITEMS.map((t) => {
                            const info = TEVKIFAT_CODES.find((c) => c.code === t.value);
                            return (
                              <SelectItem key={t.value} value={t.value}>
                                <span className="flex flex-col">
                                  <span>{t.label}</span>
                                  {info && <span className="text-xs text-muted-foreground">{info.label}</span>}
                                </span>
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                    )}
                    <div className="pt-2 text-right text-sm leading-tight tabular-nums">
                      <div className="font-medium">{r ? formatMoney(r.lineTotal, currency) : "—"}</div>
                      {r && !r.tevkifatAmount.isZero() && (
                        <div className="text-[11px] text-muted-foreground">tevk. −{formatMoney(r.tevkifatAmount, currency)}</div>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="mt-1 text-muted-foreground hover:text-destructive"
                      onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls))}
                      disabled={lines.length === 1}
                      aria-label={`${i + 1}. satırı sil`}
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                  {lineErrors.length > 0 && (
                    <p className="mt-1.5 pl-8 text-xs text-destructive">{lineErrors.join(" · ")}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <div className="flex items-center justify-between border-t px-4 py-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setLines((ls) => [...ls, type === "IHRACAT" ? newLine("0", "301") : newLine()])}
          >
            <PlusIcon /> Satır Ekle
          </Button>
          {fe("items") && <p className="text-xs text-destructive">{fe("items")}</p>}
        </div>
      </Card>

      {/* Notlar + Vergi özeti */}
      <div className="grid gap-6 lg:grid-cols-[1fr_26rem]">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-base">{projects.length ? "Notlar & Proje" : "Notlar"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {projects.length > 0 && (
              <Field label="Proje (opsiyonel)" error={fe("projectId")} hint="Proje kârlılığında gelir/maliyet olarak sayılır">
                <Select
                  items={[{ value: NONE, label: "Proje yok" }, ...projects.map((p) => ({ value: p.id, label: p.name }))]}
                  value={projectId}
                  onValueChange={(v) => v && setProjectId(v as string)}
                >
                  <SelectTrigger className="h-10 w-full" aria-label="Proje">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Proje yok</SelectItem>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={4}
              placeholder="Faturada görünecek açıklama (ödeme bilgileri, sipariş no vb.)"
              className="resize-none"
            />
          </CardContent>
        </Card>

        <Card className="lg:sticky lg:bottom-4">
          <CardHeader>
            <CardTitle className="text-base">Vergi Özeti</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <Row label="Ara Toplam" value={totals ? formatMoney(totals.subtotal, currency) : "—"} />
            {totals && !totals.discountTotal.isZero() && (
              <Row label="İskonto" value={`−${formatMoney(totals.discountTotal, currency)}`} />
            )}
            <Row label="KDV Matrahı" value={totals ? formatMoney(totals.netSubtotal, currency) : "—"} />
            {totals?.vatBreakdown.map((b) => (
              <Row
                key={b.vatRate}
                muted
                label={`KDV %${b.vatRate} (matrah ${formatMoney(b.base, currency)})`}
                value={formatMoney(b.vatAmount, currency)}
              />
            ))}
            <Row label="Toplam KDV" value={totals ? formatMoney(totals.vatTotal, currency) : "—"} />
            <Separator />
            <Row strong label="Genel Toplam" value={totals ? formatMoney(totals.grandTotal, currency) : "—"} />
            {totals && !totals.tevkifatTotal.isZero() && (
              <Row
                label={isSale ? "KDV Tevkifatı (alıcı beyan eder)" : "KDV Tevkifatı (2 No'lu KDV ile beyan)"}
                value={`−${formatMoney(totals.tevkifatTotal, currency)}`}
              />
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Stopaj</span>
              <div className="flex items-center gap-2">
                <Select items={STOPAJ_ITEMS} value={stopajRate} onValueChange={(v) => v && setStopajRate(v as string)}>
                  <SelectTrigger size="sm" className="w-20">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STOPAJ_ITEMS.map((s) => (
                      <SelectItem key={s.value} value={s.value}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="w-28 text-right tabular-nums">
                  {totals && !totals.stopajTotal.isZero() ? `−${formatMoney(totals.stopajTotal, currency)}` : "—"}
                </span>
              </div>
            </div>
            <Separator />
            <div className="rounded-lg bg-primary p-3 text-primary-foreground">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-primary-foreground/80">{payableLabel}</span>
                <span className="text-xl font-semibold tabular-nums">{totals ? formatMoney(totals.payableTotal, currency) : "—"}</span>
              </div>
              {currency !== "TRY" && totals && rateD?.gt(0) && (
                <div className="mt-1 text-right text-xs text-primary-foreground/70 tabular-nums">
                  ≈ {formatMoney(round2(totals.payableTotal.mul(rateD)))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Eylemler */}
      <div className="sticky bottom-0 z-10 -mx-8 flex justify-end gap-3 border-t bg-background/90 px-8 py-4 backdrop-blur">
        <Button type="button" variant="outline" onClick={() => router.back()} disabled={pending}>
          Vazgeç
        </Button>
        <Button type="button" variant="secondary" onClick={() => submit(false)} disabled={pending}>
          {pending ? <Loader2Icon className="animate-spin" /> : <SaveIcon />}
          Taslak Kaydet
        </Button>
        <Button type="button" onClick={() => submit(true)} disabled={pending}>
          {pending ? <Loader2Icon className="animate-spin" /> : <CheckIcon />}
          Kaydet ve Onayla
        </Button>
      </div>
    </div>
  );
}

function Row({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between gap-3", muted && "pl-3 text-xs")}>
      <span className={cn("text-muted-foreground", strong && "font-medium text-foreground")}>{label}</span>
      <span className={cn("tabular-nums", strong && "text-base font-semibold")}>{value}</span>
    </div>
  );
}

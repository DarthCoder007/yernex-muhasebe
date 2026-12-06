"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileSignatureIcon, Loader2Icon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { MoneyInput } from "@/components/forms/money-input";
import { Decimal, formatMoney, parseDecimalInput, round2, type CurrencyCode } from "@/lib/money";
import type { FormState } from "@/lib/form-state";
import type { ContactOption } from "@/services/contact.service";
import type { FxRates } from "@/services/exchange-rate.service";
import type { ProjectOption } from "@/services/project.service";
import { createProposalAction } from "@/app/(dashboard)/teklifler/actions";

type Line = { key: number; name: string; quantity: string; unitPrice: string; discountRate: string; vatRate: string };

const NONE = "__none__";
const VAT_ITEMS = [
  { value: "20", label: "%20" },
  { value: "10", label: "%10" },
  { value: "1", label: "%1" },
];
const CUR_ITEMS = (["TRY", "USD", "EUR"] as const).map((c) => ({ value: c, label: c }));
const trNum = (s: string) => s.replace(".", ",");

let lineKey = 0;
const newLine = (): Line => ({ key: ++lineKey, name: "", quantity: "1", unitPrice: "", discountRate: "", vatRate: "20" });

function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

type Props = { customers: ContactOption[]; projects: ProjectOption[]; rates: FxRates["rates"]; today: string };

export function ProposalFormDialog(props: Props) {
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
        <FileSignatureIcon /> Yeni Teklif
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Yeni Teklif</DialogTitle>
          <DialogDescription>Teklif taslak olarak kaydedilir; kabul edildiğinde tek tıkla satış faturasına dönüştürülür.</DialogDescription>
        </DialogHeader>
        <ProposalForm key={formKey} {...props} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function ProposalForm({ customers, projects, rates, today, onDone }: Props & { onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [state, setState] = useState<FormState>({});
  const fe = (k: string) => state.fieldErrors?.[k]?.[0];

  const [contact, setContact] = useState<ContactOption | null>(null);
  const [projectId, setProjectId] = useState(NONE);
  const [title, setTitle] = useState("");
  const [issueDate, setIssueDate] = useState(today);
  const [validUntil, setValidUntil] = useState(addDays(today, 30));
  const [currency, setCurrency] = useState<CurrencyCode>("TRY");
  const [exchangeRate, setExchangeRate] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>(() => [newLine()]);

  const updateLine = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const changeCurrency = (c: CurrencyCode) => {
    setCurrency(c);
    setExchangeRate(c === "TRY" ? "" : trNum(rates[c].buying));
  };

  const totals = lines.reduce(
    (acc, l) => {
      const q = parseDecimalInput(l.quantity, "rate");
      const p = parseDecimalInput(l.unitPrice, "money");
      const disc = l.discountRate.trim() ? parseDecimalInput(l.discountRate, "rate") : new Decimal(0);
      if (!q || !p || !disc) return acc;
      const gross = round2(q.mul(p));
      const net = gross.minus(round2(gross.mul(disc).div(100)));
      const vat = round2(net.mul(l.vatRate).div(100));
      return { net: acc.net.plus(net), vat: acc.vat.plus(vat) };
    },
    { net: new Decimal(0), vat: new Decimal(0) },
  );

  const submit = () =>
    start(async () => {
      const res = await createProposalAction({
        contactId: contact?.id ?? "",
        projectId: projectId === NONE ? "" : projectId,
        title,
        issueDate,
        validUntil,
        currency,
        exchangeRate: currency === "TRY" ? undefined : exchangeRate,
        notes,
        items: lines.map((l) => ({ name: l.name, quantity: l.quantity, unitPrice: l.unitPrice, discountRate: l.discountRate, vatRate: l.vatRate })),
      });
      setState(res);
      if (res.success && res.id) {
        toast.success("Teklif oluşturuldu");
        onDone();
        router.push(`/teklifler/${res.id}`);
      }
    });

  const projectItems = [{ value: NONE, label: "Proje yok" }, ...projects.map((p) => ({ value: p.id, label: p.name }))];

  return (
    <form
      className="grid gap-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <FormAlert message={state.error} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Müşteri" error={fe("contactId")}>
          <Combobox
            items={customers}
            value={contact}
            onValueChange={(c) => {
              const next = (c as ContactOption | null) ?? null;
              setContact(next);
              if (next && next.currency !== currency) changeCurrency(next.currency);
            }}
            itemToStringLabel={(c: ContactOption) => c.name}
            isItemEqualToValue={(a: ContactOption, b: ContactOption) => a.id === b.id}
            filter={(c: ContactOption, q: string) => !q.trim() || c.name.toLocaleLowerCase("tr-TR").includes(q.trim().toLocaleLowerCase("tr-TR"))}
          >
            <ComboboxInput placeholder="Müşteri ara…" className="h-10 w-full" showClear />
            <ComboboxContent>
              <ComboboxEmpty>Müşteri bulunamadı.</ComboboxEmpty>
              <ComboboxList>
                {(c: ContactOption) => (
                  <ComboboxItem key={c.id} value={c}>
                    {c.name}
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
        </Field>
        <Field label="Proje (opsiyonel)" error={fe("projectId")}>
          <Select items={projectItems} value={projectId} onValueChange={(v) => v && setProjectId(v as string)}>
            <SelectTrigger className="h-10 w-full" aria-label="Proje">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {projectItems.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field label="Teklif başlığı" htmlFor="prp-title" error={fe("title")} className="sm:col-span-2">
          <Input id="prp-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Örn. Kurumsal web sitesi yenileme" className="h-10" />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Teklif tarihi" htmlFor="prp-date" error={fe("issueDate")}>
            <Input id="prp-date" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} className="h-10" />
          </Field>
          <Field label="Geçerlilik" htmlFor="prp-valid" error={fe("validUntil")}>
            <Input id="prp-valid" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className="h-10" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Para birimi" error={fe("currency")}>
            <Select items={CUR_ITEMS} value={currency} onValueChange={(v) => v && changeCurrency(v as CurrencyCode)}>
              <SelectTrigger className="h-10 w-full" aria-label="Para birimi">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CUR_ITEMS.map((c) => (
                  <SelectItem key={c.value} value={c.value}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Kur (TL)" htmlFor="prp-rate" error={fe("exchangeRate")} hint={currency === "TRY" ? undefined : "TCMB döviz alış"}>
            <Input
              id="prp-rate"
              inputMode="decimal"
              value={currency === "TRY" ? "1" : exchangeRate}
              disabled={currency === "TRY"}
              onChange={(e) => setExchangeRate(e.target.value)}
              className="h-10 text-right tabular-nums"
            />
          </Field>
        </div>
      </div>

      <Separator />

      <div className="grid gap-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">Kalemler</span>
          <Button type="button" variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, newLine()])} disabled={lines.length >= 50}>
            <PlusIcon /> Kalem ekle
          </Button>
        </div>
        {fe("items") && <p className="text-xs text-destructive">{fe("items")}</p>}
        {lines.map((l, i) => (
          <div key={l.key} className="grid gap-2 sm:grid-cols-[1fr_4.5rem_8rem_4.5rem_5.5rem_2.25rem] sm:items-start">
            <Field label={i === 0 ? "Ürün / hizmet" : undefined} error={fe(`items.${i}.name`)}>
              <Input value={l.name} onChange={(e) => updateLine(l.key, { name: e.target.value })} placeholder="Örn. Tasarım ve geliştirme" className="h-10" aria-label={`Kalem ${i + 1} adı`} />
            </Field>
            <Field label={i === 0 ? "Miktar" : undefined} error={fe(`items.${i}.quantity`)}>
              <Input value={l.quantity} onChange={(e) => updateLine(l.key, { quantity: e.target.value })} inputMode="decimal" className="h-10 text-right tabular-nums" aria-label={`Kalem ${i + 1} miktar`} />
            </Field>
            <Field label={i === 0 ? "Birim fiyat" : undefined} error={fe(`items.${i}.unitPrice`)}>
              <MoneyInput currency={currency} value={l.unitPrice} onChange={(e) => updateLine(l.key, { unitPrice: e.target.value })} aria-label={`Kalem ${i + 1} birim fiyat`} />
            </Field>
            <Field label={i === 0 ? "İsk. %" : undefined} error={fe(`items.${i}.discountRate`)}>
              <Input value={l.discountRate} onChange={(e) => updateLine(l.key, { discountRate: e.target.value })} inputMode="decimal" placeholder="0" className="h-10 text-right tabular-nums" aria-label={`Kalem ${i + 1} iskonto`} />
            </Field>
            <Field label={i === 0 ? "KDV" : undefined} error={fe(`items.${i}.vatRate`)}>
              <Select items={VAT_ITEMS} value={l.vatRate} onValueChange={(v) => v && updateLine(l.key, { vatRate: v as string })}>
                <SelectTrigger className="h-10 w-full" aria-label={`Kalem ${i + 1} KDV`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {VAT_ITEMS.map((v) => (
                    <SelectItem key={v.value} value={v.value}>
                      {v.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={i === 0 ? "sm:mt-6" : undefined}
              disabled={lines.length === 1}
              onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
              aria-label={`Kalem ${i + 1} sil`}
            >
              <Trash2Icon />
            </Button>
          </div>
        ))}
        <div className="ml-auto grid w-full max-w-xs gap-1 text-sm">
          <Row label="Ara toplam (KDV hariç)" value={formatMoney(totals.net, currency)} />
          <Row label="KDV" value={formatMoney(totals.vat, currency)} />
          <Row strong label="Genel toplam" value={formatMoney(totals.net.plus(totals.vat), currency)} />
        </div>
      </div>

      <Field label="Notlar / koşullar (opsiyonel)" htmlFor="prp-notes" error={fe("notes")}>
        <Textarea id="prp-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={2000} placeholder="Teslim süresi, ödeme koşulları, kapsam dışı işler…" className="resize-none" />
      </Field>

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Vazgeç</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          Teklifi Kaydet
        </Button>
      </DialogFooter>
    </form>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={strong ? "font-medium" : "text-muted-foreground"}>{label}</span>
      <span className={strong ? "font-semibold tabular-nums" : "tabular-nums"}>{value}</span>
    </div>
  );
}

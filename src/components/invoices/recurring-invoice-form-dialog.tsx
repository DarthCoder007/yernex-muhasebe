"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon, PlusIcon, RepeatIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { MoneyInput } from "@/components/forms/money-input";
import { Decimal, formatMoney, parseDecimalInput, round2, type CurrencyCode } from "@/lib/money";
import { FREQUENCY_LABEL, RECURRING_FREQUENCIES, type RecurringFrequency } from "@/lib/recurring/schedule";
import type { FormState } from "@/lib/form-state";
import type { ContactOption } from "@/services/contact.service";
import { createRecurringInvoiceAction } from "@/app/(dashboard)/satislar/actions";

type Line = { key: number; name: string; quantity: string; unitPrice: string; vatRate: string };
type Direction = "SATIS" | "ALIS";
type InvType = "E_FATURA" | "E_ARSIV" | "IHRACAT";

const VAT_ITEMS = [
  { value: "20", label: "%20" },
  { value: "10", label: "%10" },
  { value: "1", label: "%1" },
];
const FREQ_ITEMS = RECURRING_FREQUENCIES.map((f) => ({ value: f, label: FREQUENCY_LABEL[f] }));
const TYPE_ITEMS: { value: InvType; label: string }[] = [
  { value: "E_FATURA", label: "e-Fatura" },
  { value: "E_ARSIV", label: "e-Arşiv" },
];
const CUR_ITEMS = (["TRY", "USD", "EUR"] as const).map((c) => ({ value: c, label: c }));

let lineKey = 0;
const newLine = (): Line => ({ key: ++lineKey, name: "", quantity: "1", unitPrice: "", vatRate: "20" });

export function RecurringInvoiceFormDialog({ customers, suppliers, today }: { customers: ContactOption[]; suppliers: ContactOption[]; today: string }) {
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
        <RepeatIcon /> Yeni Tekrarlayan Fatura
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Tekrarlayan Fatura Şablonu</DialogTitle>
          <DialogDescription>Abonelik, kira, bakım sözleşmesi gibi düzenli faturalar günü gelince otomatik üretilir.</DialogDescription>
        </DialogHeader>
        <RecurringForm key={formKey} customers={customers} suppliers={suppliers} today={today} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function RecurringForm({ customers, suppliers, today, onDone }: { customers: ContactOption[]; suppliers: ContactOption[]; today: string; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [state, setState] = useState<FormState>({});
  const fe = (k: string) => state.fieldErrors?.[k]?.[0];

  const [name, setName] = useState("");
  const [direction, setDirection] = useState<Direction>("SATIS");
  const [contact, setContact] = useState<ContactOption | null>(null);
  const [invoiceType, setInvoiceType] = useState<InvType>("E_ARSIV");
  const [currency, setCurrency] = useState<CurrencyCode>("TRY");
  const [frequency, setFrequency] = useState<RecurringFrequency>("MONTHLY");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState("");
  const [dueDays, setDueDays] = useState("15");
  const [autoApprove, setAutoApprove] = useState(false);
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>(() => [newLine()]);

  const contacts = direction === "SATIS" ? customers : suppliers;
  const updateLine = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const total = lines.reduce((sum, l) => {
    const q = parseDecimalInput(l.quantity, "rate");
    const p = parseDecimalInput(l.unitPrice, "money");
    if (!q || !p) return sum;
    const net = round2(q.mul(p));
    return sum.plus(net).plus(round2(net.mul(l.vatRate).div(100)));
  }, new Decimal(0));

  const submit = () =>
    start(async () => {
      const res = await createRecurringInvoiceAction({
        name,
        direction,
        contactId: contact?.id ?? "",
        invoiceType,
        currency,
        frequency,
        startDate,
        endDate,
        dueDays,
        autoApprove,
        notes,
        items: lines.map((l) => ({ name: l.name, quantity: l.quantity, unitPrice: l.unitPrice, vatRate: l.vatRate })),
      });
      setState(res);
      if (res.success) {
        toast.success("Tekrarlayan fatura şablonu oluşturuldu");
        onDone();
        router.refresh();
      }
    });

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
        <Field label="Şablon adı" htmlFor="rec-name" error={fe("name")} className="sm:col-span-2">
          <Input id="rec-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Örn. Aylık bakım sözleşmesi" className="h-10" />
        </Field>

        <Field label="Yön" error={fe("direction")}>
          <Select
            items={[
              { value: "SATIS", label: "Satış faturası" },
              { value: "ALIS", label: "Alış faturası" },
            ]}
            value={direction}
            onValueChange={(v) => {
              setDirection(v as Direction);
              setContact(null);
            }}
          >
            <SelectTrigger className="h-10 w-full" aria-label="Fatura yönü">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="SATIS">Satış faturası</SelectItem>
              <SelectItem value="ALIS">Alış faturası</SelectItem>
            </SelectContent>
          </Select>
        </Field>

        <Field label={direction === "SATIS" ? "Müşteri" : "Tedarikçi"} error={fe("contactId")}>
          <Combobox
            items={contacts}
            value={contact}
            onValueChange={(c) => {
              const next = (c as ContactOption | null) ?? null;
              setContact(next);
              if (next && direction === "SATIS") setInvoiceType(next.isEInvoiceUser ? "E_FATURA" : "E_ARSIV");
              if (next) setCurrency(next.currency);
            }}
            itemToStringLabel={(c: ContactOption) => c.name}
            isItemEqualToValue={(a: ContactOption, b: ContactOption) => a.id === b.id}
            filter={(c: ContactOption, q: string) => !q.trim() || c.name.toLocaleLowerCase("tr-TR").includes(q.trim().toLocaleLowerCase("tr-TR"))}
          >
            <ComboboxInput placeholder="Cari ara…" className="h-10 w-full" showClear />
            <ComboboxContent>
              <ComboboxEmpty>Cari bulunamadı.</ComboboxEmpty>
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

        <Field label="Fatura tipi" error={fe("invoiceType")} hint={direction === "SATIS" ? "Alıcının e-Fatura mükellefiyetine göre seçilir" : undefined}>
          <Select items={TYPE_ITEMS} value={invoiceType} onValueChange={(v) => v && setInvoiceType(v as InvType)}>
            <SelectTrigger className="h-10 w-full" aria-label="Fatura tipi">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TYPE_ITEMS.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Sıklık" error={fe("frequency")}>
            <Select items={FREQ_ITEMS} value={frequency} onValueChange={(v) => v && setFrequency(v as RecurringFrequency)}>
              <SelectTrigger className="h-10 w-full" aria-label="Sıklık">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FREQ_ITEMS.map((f) => (
                  <SelectItem key={f.value} value={f.value}>
                    {f.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Para birimi" error={fe("currency")}>
            <Select items={CUR_ITEMS} value={currency} onValueChange={(v) => v && setCurrency(v as CurrencyCode)}>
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
        </div>

        <Field label="İlk kesim tarihi" htmlFor="rec-start" error={fe("startDate")} hint="Kesim günü bu tarihten alınır">
          <Input id="rec-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-10" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Bitiş (opsiyonel)" htmlFor="rec-end" error={fe("endDate")}>
            <Input id="rec-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-10" />
          </Field>
          <Field label="Vade (gün)" htmlFor="rec-due" error={fe("dueDays")}>
            <Input id="rec-due" inputMode="numeric" value={dueDays} onChange={(e) => setDueDays(e.target.value.replace(/\D/g, ""))} className="h-10 text-right tabular-nums" />
          </Field>
        </div>
      </div>

      <Separator />

      <div className="grid gap-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">Kalemler</span>
          <Button type="button" variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, newLine()])} disabled={lines.length >= 20}>
            <PlusIcon /> Kalem ekle
          </Button>
        </div>
        {fe("items") && <p className="text-xs text-destructive">{fe("items")}</p>}
        {lines.map((l, i) => (
          <div key={l.key} className="grid gap-2 sm:grid-cols-[1fr_5rem_8rem_5.5rem_2.25rem] sm:items-start">
            <Field label={i === 0 ? "Ürün / hizmet" : undefined} error={fe(`items.${i}.name`)}>
              <Input value={l.name} onChange={(e) => updateLine(l.key, { name: e.target.value })} placeholder="Örn. Aylık bakım hizmeti" className="h-10" aria-label={`Kalem ${i + 1} adı`} />
            </Field>
            <Field label={i === 0 ? "Miktar" : undefined} error={fe(`items.${i}.quantity`)}>
              <Input value={l.quantity} onChange={(e) => updateLine(l.key, { quantity: e.target.value })} inputMode="decimal" className="h-10 text-right tabular-nums" aria-label={`Kalem ${i + 1} miktar`} />
            </Field>
            <Field label={i === 0 ? "Birim fiyat" : undefined} error={fe(`items.${i}.unitPrice`)}>
              <MoneyInput currency={currency} value={l.unitPrice} onChange={(e) => updateLine(l.key, { unitPrice: e.target.value })} aria-label={`Kalem ${i + 1} birim fiyat`} />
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
        <p className="text-right text-sm text-muted-foreground">
          Dönem başı tutar (KDV dahil): <span className="font-semibold text-foreground tabular-nums">{formatMoney(total, currency)}</span>
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-start gap-3 rounded-lg border p-3">
          <Checkbox checked={autoApprove} onCheckedChange={(c) => setAutoApprove(c === true)} className="mt-0.5" />
          <span className="grid gap-0.5">
            <span className="text-sm font-medium">Otomatik onayla</span>
            <span className="text-xs text-muted-foreground">Kapalıysa fatura taslak olarak üretilir, siz onaylarsınız.</span>
          </span>
        </label>
        <Field label="Fatura notu (opsiyonel)" htmlFor="rec-notes" error={fe("notes")}>
          <Input id="rec-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} className="h-10" />
        </Field>
      </div>

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Vazgeç</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          Şablonu Kaydet
        </Button>
      </DialogFooter>
    </form>
  );
}

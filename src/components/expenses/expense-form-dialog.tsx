"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon, PaperclipIcon, PlusIcon, XIcon } from "lucide-react";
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
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { MoneyInput } from "@/components/forms/money-input";
import { CURRENCY_OPTIONS } from "@/lib/validations/account";
import { formatMoney, parseDecimalInput, round2, type CurrencyCode } from "@/lib/money";
import { ACCOUNT_TYPE_LABEL } from "@/lib/labels";
import type { FormState } from "@/lib/form-state";
import { STOPAJ_PRESETS, VAT_RATES, calculateExpense } from "@/services/tax-engine";
import type { AccountDTO } from "@/services/account.service";
import type { ContactOption } from "@/services/contact.service";
import type { ExpenseCategoryDTO } from "@/services/expense.service";
import type { FxRates } from "@/services/exchange-rate.service";
import type { ProjectOption } from "@/services/project.service";
import { createExpenseAction } from "@/app/(dashboard)/giderler/actions";
import { useAiPrefill } from "@/lib/ai/prefill-store";
import type { ExpensePrefill } from "@/lib/ai/types";
import { AiFilledBadge } from "@/components/ai/ai-filled-badge";
import { ReceiptScanner, type ScanOutcome } from "@/components/expenses/receipt-scanner";

type Props = {
  categories: ExpenseCategoryDTO[];
  contacts: ContactOption[];
  accounts: AccountDTO[];
  rates: FxRates["rates"];
  today: string;
  /** V3 · opsiyonel proje bağlantısı; `initialProjectId` verilirse dialog açık başlar (proje sayfasından "Gider"). */
  projects?: ProjectOption[];
  initialProjectId?: string;
};

const trNum = (s: string) => s.replace(".", ",");
const VAT_ITEMS = VAT_RATES.map((r) => ({ value: String(r), label: `%${r}` }));
const STOPAJ_ITEMS = STOPAJ_PRESETS.map((r) => ({ value: String(r), label: r === 0 ? "Yok" : `%${r}` }));
const MAX_FILE = 5 * 1024 * 1024;
const PROJECT_NONE = "__none__";

export function ExpenseFormDialog(props: Props) {
  const [open, setOpen] = useState(() => !!props.initialProjectId && !!props.projects?.some((p) => p.id === props.initialProjectId));
  const [formKey, setFormKey] = useState(0);
  const [prefill, setPrefill] = useState<ExpensePrefill>();
  // YERNEX AI / hızlı aksiyon: dialog'u ön doldurulmuş açar.
  useAiPrefill("expense", (pf) => {
    setPrefill(pf);
    setFormKey((k) => k + 1);
    setOpen(true);
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setPrefill(undefined);
          setFormKey((k) => k + 1);
        }
      }}
    >
      <DialogTrigger render={<Button className="h-9" />}>
        <PlusIcon /> Yeni Gider
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            Yeni Gider / Fiş
            {prefill && Object.keys(prefill).length > 0 && <AiFilledBadge />}
          </DialogTitle>
          <DialogDescription>Fiş veya faturasız giderleri kaydedin; KDV ve stopaj otomatik hesaplanır.</DialogDescription>
        </DialogHeader>
        <ExpenseForm key={formKey} {...props} prefill={prefill} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function ExpenseForm({
  categories,
  contacts,
  accounts,
  rates,
  today,
  prefill,
  onDone,
  projects = [],
  initialProjectId,
}: Props & { prefill?: ExpensePrefill; onDone: () => void }) {
  const router = useRouter();
  // Tarama alanından gelen dosya, elle ek seçilmediyse fiş eki olarak gönderilir.
  const [scannedFile, setScannedFile] = useState<File | null>(null);
  const [state, formAction, pending] = useActionState(async (prev: FormState, fd: FormData) => {
    const manual = fd.get("receipt");
    if (scannedFile && !(manual instanceof File && manual.size > 0)) fd.set("receipt", scannedFile);
    const res = await createExpenseAction(prev, fd);
    if (res.success) {
      toast.success("Gider kaydedildi");
      onDone();
      router.refresh();
    }
    return res;
  }, {});
  const fe = (k: string) => state.fieldErrors?.[k]?.[0];

  const initialCategory = categories.find((c) => c.id === prefill?.categoryId);
  const [categoryId, setCategoryId] = useState(initialCategory?.id ?? "");
  const [isKkeg, setIsKkeg] = useState(prefill?.isKkeg ?? initialCategory?.isKkegDefault ?? false);
  const [contact, setContact] = useState<ContactOption | null>(null);
  const [currency, setCurrency] = useState<CurrencyCode>(prefill?.currency ?? "TRY");
  const [exchangeRate, setExchangeRate] = useState(currency === "TRY" ? "" : trNum(rates[currency].buying));
  const [netAmount, setNetAmount] = useState(prefill?.netAmount ?? "");
  const [vatRate, setVatRate] = useState(prefill?.vatRate ?? "20");
  const [stopajRate, setStopajRate] = useState("0");
  const [paidNow, setPaidNow] = useState(prefill?.paidNow ?? true);
  const [fileError, setFileError] = useState<string>();
  const [fileName, setFileName] = useState<string>();
  const [description, setDescription] = useState(prefill?.description ?? "");
  const [documentNumber, setDocumentNumber] = useState("");
  const [expenseDate, setExpenseDate] = useState(today);
  const [projectId, setProjectId] = useState(projects.some((p) => p.id === initialProjectId) ? initialProjectId! : PROJECT_NONE);

  const matchingAccounts = accounts.filter((a) => a.currency === currency);
  const [paymentAccountId, setPaymentAccountId] = useState(matchingAccounts[0]?.id ?? "");
  const category = categories.find((c) => c.id === categoryId);

  const netD = parseDecimalInput(netAmount, "money");
  const calc = netD?.gt(0) ? calculateExpense({ netAmount: netD, vatRate, stopajRate }) : null;
  const rateD = currency === "TRY" ? null : parseDecimalInput(exchangeRate, "rate");
  const paymentAccount = accounts.find((a) => a.id === paymentAccountId);

  const changeCurrency = (c: CurrencyCode) => {
    setCurrency(c);
    setExchangeRate(c === "TRY" ? "" : trNum(rates[c].buying));
    setPaymentAccountId(accounts.find((a) => a.currency === c)?.id ?? "");
  };

  /** AI Vision sonucunu forma aktarır; okunamayan alanlara dokunmaz. */
  const applyScan = ({ result: r, supplier }: ScanOutcome) => {
    if (r.suggestedCategory && categories.some((c) => c.id === r.suggestedCategory!.id)) setCategoryId(r.suggestedCategory.id);
    const cat = categories.find((c) => c.id === r.suggestedCategory?.id);
    setIsKkeg(r.isKkegLikely || (cat?.isKkegDefault ?? false));
    if (supplier) setContact(contacts.find((c) => c.id === supplier.id) ?? null);
    if (r.currency !== currency) changeCurrency(r.currency);
    if (r.netAmount) setNetAmount(trNum(r.netAmount));
    if (r.vatRate !== null) setVatRate(String(r.vatRate));
    if (r.description) setDescription(r.description);
    if (r.documentNumber) setDocumentNumber(r.documentNumber);
    if (r.date) setExpenseDate(r.date);
  };

  const categoryItems = categories.map((c) => ({ value: c.id, label: c.name }));
  const accountItems = matchingAccounts.map((a) => ({ value: a.id, label: a.name }));

  return (
    <form action={formAction} className="grid gap-5" noValidate encType="multipart/form-data">
      <FormAlert message={state.error} />

      <ReceiptScanner onFile={setScannedFile} onScanned={applyScan} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Kategori" error={fe("categoryId")}>
          <Select
            name="categoryId"
            items={categoryItems}
            value={categoryId || null}
            onValueChange={(v) => {
              const id = (v as string) ?? "";
              setCategoryId(id);
              // Kategori varsayılan KKEG durumunu getirir; kullanıcı yine değiştirebilir.
              setIsKkeg(categories.find((c) => c.id === id)?.isKkegDefault ?? false);
            }}
          >
            <SelectTrigger className="h-10 w-full" aria-invalid={!!fe("categoryId")}>
              <SelectValue placeholder="Kategori seçin" />
            </SelectTrigger>
            <SelectContent>
              {categories.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  <span className="flex w-full items-center justify-between gap-3">
                    {c.name}
                    {c.isKkegDefault && <span className="text-[10px] font-medium text-rose-600">KKEG</span>}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field label="Tedarikçi (opsiyonel)" error={fe("contactId")}>
          <input type="hidden" name="contactId" value={contact?.id ?? ""} />
          <Combobox
            items={contacts}
            value={contact}
            onValueChange={(c) => setContact((c as ContactOption | null) ?? null)}
            itemToStringLabel={(c: ContactOption) => c.name}
            isItemEqualToValue={(a: ContactOption, b: ContactOption) => a.id === b.id}
            filter={(c: ContactOption, q: string) => {
              const query = q.trim().toLocaleLowerCase("tr-TR");
              return !query || c.name.toLocaleLowerCase("tr-TR").includes(query) || !!c.taxNumber?.startsWith(query);
            }}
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

        <Field label="Açıklama" htmlFor="exp-desc" error={fe("description")} className="sm:col-span-2">
          <Input id="exp-desc" name="description" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Örn. Ofis kırtasiye alımı" className="h-10" />
        </Field>

        {projects.length > 0 && (
          <Field label="Proje (opsiyonel)" error={fe("projectId")} className="sm:col-span-2" hint="Proje kârlılığında maliyet olarak sayılır">
            <input type="hidden" name="projectId" value={projectId === PROJECT_NONE ? "" : projectId} />
            <Select
              items={[{ value: PROJECT_NONE, label: "Proje yok" }, ...projects.map((p) => ({ value: p.id, label: p.name }))]}
              value={projectId}
              onValueChange={(v) => v && setProjectId(v as string)}
            >
              <SelectTrigger className="h-10 w-full" aria-label="Proje">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={PROJECT_NONE}>Proje yok</SelectItem>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}

        <Field label="Belge / Fiş No" htmlFor="exp-doc" error={fe("documentNumber")}>
          <Input id="exp-doc" name="documentNumber" maxLength={50} value={documentNumber} onChange={(e) => setDocumentNumber(e.target.value)} className="h-10" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tarih" htmlFor="exp-date" error={fe("expenseDate")}>
            <Input id="exp-date" name="expenseDate" type="date" value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} className="h-10" />
          </Field>
          <Field label="Vade" htmlFor="exp-due" error={fe("dueDate")}>
            <Input id="exp-due" name="dueDate" type="date" className="h-10" disabled={paidNow} />
          </Field>
        </div>
      </div>

      <Separator />

      <div className="grid gap-4 sm:grid-cols-[1fr_7rem_6.5rem_6.5rem]">
        <Field label="Net Tutar (KDV hariç)" htmlFor="exp-net" error={fe("netAmount")}>
          <MoneyInput id="exp-net" name="netAmount" currency={currency} value={netAmount} onChange={(e) => setNetAmount(e.target.value)} aria-invalid={!!fe("netAmount")} />
        </Field>
        <Field label="Para Birimi" error={fe("currency")}>
          <Select name="currency" items={CURRENCY_OPTIONS as unknown as { value: string; label: string }[]} value={currency} onValueChange={(v) => v && changeCurrency(v as CurrencyCode)}>
            <SelectTrigger className="h-10 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CURRENCY_OPTIONS.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="KDV" error={fe("vatRate")}>
          <Select name="vatRate" items={VAT_ITEMS} value={vatRate} onValueChange={(v) => v && setVatRate(v as string)}>
            <SelectTrigger className="h-10 w-full">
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
        <Field label="Stopaj" error={fe("stopajRate")}>
          <Select name="stopajRate" items={STOPAJ_ITEMS} value={stopajRate} onValueChange={(v) => v && setStopajRate(v as string)}>
            <SelectTrigger className="h-10 w-full">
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
        </Field>
        {currency !== "TRY" && (
          <Field label={`Kur (1 ${currency} = ? TL)`} htmlFor="exp-rate" error={fe("exchangeRate")} hint="TCMB döviz alış kuru" className="sm:col-span-2">
            <Input id="exp-rate" name="exchangeRate" inputMode="decimal" value={exchangeRate} onChange={(e) => setExchangeRate(e.target.value)} className="h-10 text-right tabular-nums" />
          </Field>
        )}
      </div>

      {calc && (
        <div className="grid gap-1.5 rounded-lg border bg-muted/40 p-3 text-sm">
          <SumLine label="Net" value={formatMoney(calc.netAmount, currency)} />
          <SumLine label={`KDV %${vatRate}${isKkeg ? " (KKEG — indirilemez)" : ""}`} value={formatMoney(calc.vatAmount, currency)} />
          <SumLine strong label="Toplam" value={formatMoney(calc.totalAmount, currency)} />
          {!calc.stopajAmount.isZero() && <SumLine label={`Stopaj %${stopajRate} (beyan edilecek)`} value={`−${formatMoney(calc.stopajAmount, currency)}`} />}
          <SumLine strong label="Ödenecek" value={formatMoney(calc.payableAmount, currency)} />
          {rateD?.gt(0) && <SumLine label="TL karşılığı" value={formatMoney(round2(calc.payableAmount.mul(rateD)))} />}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex items-start gap-3 rounded-lg border p-3">
          <input type="hidden" name="isKkeg" value={isKkeg ? "true" : "false"} />
          <Checkbox checked={isKkeg} onCheckedChange={(c) => setIsKkeg(c === true)} className="mt-0.5" />
          <span className="grid gap-0.5">
            <span className="text-sm font-medium">Kanunen Kabul Edilmeyen Gider (KKEG)</span>
            <span className="text-xs text-muted-foreground">
              {category ? `Kategori varsayılanı: ${category.isKkegDefault ? "KKEG" : "indirilebilir"}` : "Vergi matrahından düşülemez; KDV'si indirilemez."}
            </span>
          </span>
        </label>

        <div className="grid gap-1.5">
          <span className="text-sm font-medium">Fiş / Fatura Görseli</span>
          <label className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-dashed px-3 text-sm text-muted-foreground hover:bg-muted/50">
            <PaperclipIcon className="size-4 shrink-0" />
            <span className="truncate">{fileName ?? (scannedFile ? `Taranan fiş eklendi: ${scannedFile.name}` : "JPG, PNG, WEBP veya PDF (en fazla 5 MB)")}</span>
            {fileName && <XIcon className="ml-auto size-4 shrink-0" aria-hidden />}
            <input
              type="file"
              name="receipt"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f && f.size > MAX_FILE) {
                  setFileError("Dosya 5 MB'tan büyük olamaz");
                  e.target.value = "";
                  setFileName(undefined);
                  return;
                }
                setFileError(undefined);
                setFileName(f?.name);
              }}
            />
          </label>
          <Input name="receiptImageUrl" type="url" placeholder="veya bağlantı: https://…" className="h-9 text-xs" aria-invalid={!!fe("receiptImageUrl")} />
          {(fileError || fe("receipt") || fe("receiptImageUrl")) && (
            <p className="text-xs text-destructive">{fileError ?? fe("receipt") ?? fe("receiptImageUrl")}</p>
          )}
        </div>
      </div>

      <div className="grid gap-3 rounded-lg border p-3">
        <label className="flex items-center gap-3">
          <input type="hidden" name="paidNow" value={paidNow ? "true" : "false"} />
          <Checkbox checked={paidNow} onCheckedChange={(c) => setPaidNow(c === true)} />
          <span className="text-sm font-medium">Peşin ödendi</span>
          <span className="text-xs text-muted-foreground">Tutar seçilen hesaptan hemen düşülür</span>
        </label>
        {paidNow && (
          <Field label="Ödeme Hesabı" error={fe("paymentAccountId")} hint={matchingAccounts.length === 0 ? `${currency} cinsinden hesap yok` : undefined}>
            <Select name="paymentAccountId" items={accountItems} value={paymentAccountId || null} onValueChange={(v) => setPaymentAccountId((v as string) ?? "")}>
              <SelectTrigger className="h-10 w-full" aria-invalid={!!fe("paymentAccountId")}>
                <SelectValue placeholder="Hesap seçin" />
              </SelectTrigger>
              <SelectContent>
                {matchingAccounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    <span className="flex w-full items-center justify-between gap-4">
                      <span>
                        {a.name} <span className="text-xs text-muted-foreground">· {ACCOUNT_TYPE_LABEL[a.type]}</span>
                      </span>
                      <span className="text-xs tabular-nums text-muted-foreground">{formatMoney(a.currentBalance, a.currency)}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {paymentAccount?.type === "KASA" && calc && calc.payableAmount.gt(paymentAccount.currentBalance) && (
              <p className="text-xs text-amber-700 dark:text-amber-400">Kasa bakiyesi yetersiz; kasa eksiye düşemez.</p>
            )}
          </Field>
        )}
      </div>

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Vazgeç</DialogClose>
        <Button type="submit" disabled={pending || !!fileError}>
          {pending && <Loader2Icon className="animate-spin" />}
          Gideri Kaydet
        </Button>
      </DialogFooter>
    </form>
  );
}

function SumLine({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={strong ? "font-medium" : "text-muted-foreground"}>{label}</span>
      <span className={strong ? "font-semibold tabular-nums" : "tabular-nums"}>{value}</span>
    </div>
  );
}


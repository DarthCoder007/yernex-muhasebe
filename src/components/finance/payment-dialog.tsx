"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { BanknoteIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { MoneyInput } from "@/components/forms/money-input";
import { convertWithPairRate, suggestPairRate } from "@/lib/fx";
import { Decimal, formatMoney, parseDecimalInput, type CurrencyCode } from "@/lib/money";
import { ACCOUNT_TYPE_LABEL } from "@/lib/labels";
import type { FormState } from "@/lib/form-state";
import type { AccountDTO } from "@/services/account.service";
import type { FxRates } from "@/services/exchange-rate.service";

type Props = {
  /** TAHSILAT: hesaba para girer (satış faturası) · ODEME: hesaptan para çıkar (alış faturası / gider). */
  kind: "TAHSILAT" | "ODEME";
  documentLabel: string;
  currency: CurrencyCode;
  remaining: string;
  accounts: AccountDTO[];
  rates: FxRates["rates"];
  today: string;
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  triggerLabel?: string;
  triggerVariant?: "default" | "outline";
};

const trNum = (s: string) => s.replace(".", ",");

export function PaymentDialog(props: Props) {
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const isIn = props.kind === "TAHSILAT";
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setFormKey((k) => k + 1);
      }}
    >
      <DialogTrigger render={<Button variant={props.triggerVariant ?? "default"} className="h-9" />}>
        <BanknoteIcon /> {props.triggerLabel ?? (isIn ? "Tahsilat Ekle" : "Ödeme Yap")}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isIn ? "Tahsilat Kaydet" : "Ödeme Kaydet"}</DialogTitle>
          <DialogDescription>
            {props.documentLabel} · Kalan {formatMoney(props.remaining, props.currency)}
          </DialogDescription>
        </DialogHeader>
        <PaymentForm key={formKey} {...props} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function PaymentForm({ kind, currency, remaining, accounts, rates, today, action, onDone }: Props & { onDone: () => void }) {
  const router = useRouter();
  const isIn = kind === "TAHSILAT";
  const [state, formAction, pending] = useActionState(async (prev: FormState, fd: FormData) => {
    const res = await action(prev, fd);
    if (res.success) {
      toast.success(isIn ? "Tahsilat kaydedildi" : "Ödeme kaydedildi");
      onDone();
      router.refresh();
    }
    return res;
  }, {});
  const fe = (k: string) => state.fieldErrors?.[k]?.[0];

  // Belge para birimindeki hesaplar önce gelsin.
  const sorted = [...accounts].sort((a, b) => Number(b.currency === currency) - Number(a.currency === currency));
  const [accountId, setAccountId] = useState(sorted[0]?.id ?? "");
  const [amount, setAmount] = useState(trNum(remaining));
  const [accountAmountManual, setAccountAmountManual] = useState<string | null>(null);

  const account = accounts.find((a) => a.id === accountId);
  const cross = !!account && account.currency !== currency;
  const amountD = parseDecimalInput(amount, "money");
  const remainingD = new Decimal(remaining);

  let suggestedAccountAmount = "";
  if (cross && account && amountD?.gt(0)) {
    const r = suggestPairRate(currency, account.currency, rates);
    if (r) suggestedAccountAmount = trNum(convertWithPairRate(amountD, currency, account.currency, r).toFixed(2));
  }
  const accountAmount = accountAmountManual ?? suggestedAccountAmount;
  const partial = amountD?.gt(0) && amountD.lt(remainingD);
  const over = amountD?.gt(remainingD);

  const items = sorted.map((a) => ({ value: a.id, label: a.name }));

  if (accounts.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
        Önce Kasa & Banka ekranından bir hesap tanımlayın.
      </p>
    );
  }

  return (
    <form action={formAction} className="grid gap-4" noValidate>
      <FormAlert message={state.error} />

      <Field label={isIn ? "Tahsil Edilen Hesap" : "Ödeme Yapılan Hesap"} error={fe("accountId")}>
        <Select
          name="accountId"
          items={items}
          value={accountId || null}
          onValueChange={(v) => {
            if (!v) return;
            setAccountId(v as string);
            setAccountAmountManual(null);
          }}
        >
          <SelectTrigger className="h-10 w-full">
            <SelectValue placeholder="Hesap seçin" />
          </SelectTrigger>
          <SelectContent>
            {sorted.map((a) => (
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
      </Field>

      <Field
        label={`Tutar (${currency})`}
        htmlFor="pay-amount"
        error={fe("amount")}
        hint={over ? "Tutar kalan bakiyeyi aşıyor" : partial ? "Kısmi ödeme — belge “Kısmi Ödendi” olur" : "Tamamı kapatılır"}
      >
        <div className="flex gap-2">
          <div className="flex-1">
            <MoneyInput id="pay-amount" name="amount" currency={currency} value={amount} onChange={(e) => {
              setAmount(e.target.value);
              setAccountAmountManual(null);
            }} aria-invalid={!!fe("amount") || !!over} />
          </div>
          <Button type="button" variant="outline" className="h-10" onClick={() => setAmount(trNum(remaining))}>
            Tamamı
          </Button>
        </div>
      </Field>

      {cross && account && (
        <Field
          label={`Hesaba ${isIn ? "giren" : "hesaptan çıkan"} tutar (${account.currency})`}
          htmlFor="pay-acc-amount"
          error={fe("accountAmount")}
          hint="TCMB kuruyla önerildi; bankanın uyguladığı tutarı girin"
        >
          <MoneyInput
            id="pay-acc-amount"
            name="accountAmount"
            currency={account.currency}
            value={accountAmount}
            onChange={(e) => setAccountAmountManual(e.target.value)}
          />
        </Field>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Tarih" htmlFor="pay-date" error={fe("transactionDate")}>
          <Input id="pay-date" name="transactionDate" type="date" defaultValue={today} className="h-10" />
        </Field>
        <Field label="Referans / Dekont No" htmlFor="pay-ref" error={fe("referenceNo")}>
          <Input id="pay-ref" name="referenceNo" maxLength={100} className="h-10" />
        </Field>
      </div>
      <Field label="Açıklama" htmlFor="pay-desc" error={fe("description")}>
        <Input id="pay-desc" name="description" maxLength={500} className="h-10" />
      </Field>

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Vazgeç</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          {isIn ? "Tahsilatı Kaydet" : "Ödemeyi Kaydet"}
        </Button>
      </DialogFooter>
    </form>
  );
}

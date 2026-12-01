"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownIcon, ArrowLeftRightIcon, Loader2Icon, RotateCcwIcon } from "lucide-react";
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
import { convertWithPairRate, fxPair, suggestPairRate } from "@/lib/fx";
import { Decimal, formatMoney, parseDecimalInput } from "@/lib/money";
import { ACCOUNT_TYPE_LABEL } from "@/lib/labels";
import type { FormState } from "@/lib/form-state";
import type { AccountDTO } from "@/services/account.service";
import type { FxRates } from "@/services/exchange-rate.service";
import { transferAction } from "@/app/(dashboard)/kasa-banka/actions";
import { useAiPrefill } from "@/lib/ai/prefill-store";
import type { TransferPrefill } from "@/lib/ai/types";
import { AiFilledBadge } from "@/components/ai/ai-filled-badge";

type Props = { accounts: AccountDTO[]; rates: FxRates["rates"]; today: string };

export function TransferDialog(props: Props) {
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [prefill, setPrefill] = useState<TransferPrefill>();
  const disabled = props.accounts.length < 2;
  useAiPrefill(disabled ? null : "transfer", (pf) => {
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
      <DialogTrigger
        render={<Button variant="outline" className="h-9" disabled={disabled} title={disabled ? "Virman için en az iki hesap gerekir" : undefined} />}
      >
        <ArrowLeftRightIcon /> Virman
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            Hesaplar Arası Virman
            {prefill && Object.keys(prefill).length > 0 && <AiFilledBadge />}
          </DialogTitle>
          <DialogDescription>Kasa, banka ve kart hesaplarınız arasında para transferi.</DialogDescription>
        </DialogHeader>
        <TransferForm key={formKey} {...props} prefill={prefill} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** "42.0757" → "42,0757" (TR girişi için) */
const trNum = (s: string) => s.replace(".", ",");

function TransferForm({ accounts, rates, today, prefill, onDone }: Props & { prefill?: TransferPrefill; onDone: () => void }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(async (prev: FormState, fd: FormData) => {
    const res = await transferAction(prev, fd);
    if (res.success) {
      toast.success("Virman kaydedildi");
      onDone();
      router.refresh();
    }
    return res;
  }, {});
  const fe = (k: string) => state.fieldErrors?.[k]?.[0];

  const initialSource = accounts.find((a) => a.id === prefill?.sourceAccountId) ?? accounts[0];
  const initialTarget =
    accounts.find((a) => a.id === prefill?.targetAccountId && a.id !== initialSource?.id) ??
    accounts.find((a) => a.id !== initialSource?.id);
  const [sourceId, setSourceId] = useState(initialSource?.id ?? "");
  const [targetId, setTargetId] = useState(initialTarget?.id ?? "");
  const [amount, setAmount] = useState(prefill?.amount ?? "");
  const [rate, setRate] = useState(() =>
    initialSource && initialTarget && initialSource.currency !== initialTarget.currency
      ? trNum(suggestPairRate(initialSource.currency, initialTarget.currency, rates) ?? "")
      : "",
  );
  const [targetManual, setTargetManual] = useState<string | null>(null);
  const [fee, setFee] = useState("");

  const source = accounts.find((a) => a.id === sourceId);
  const target = accounts.find((a) => a.id === targetId);
  const cross = !!source && !!target && source.currency !== target.currency;
  const pair = source && target ? fxPair(source.currency, target.currency) : null;

  // Hesap seçimi değişince kuru TCMB'den öner (effect yerine olay anında).
  const applyPair = (sId: string, tId: string) => {
    const s = accounts.find((a) => a.id === sId);
    const t = accounts.find((a) => a.id === tId);
    setTargetManual(null);
    if (s && t && s.currency !== t.currency) {
      const suggested = suggestPairRate(s.currency, t.currency, rates);
      setRate(suggested ? trNum(suggested) : "");
    } else {
      setRate("");
    }
  };

  const amountD = parseDecimalInput(amount, "money");
  const rateD = parseDecimalInput(rate, "rate");
  const feeD = parseDecimalInput(fee, "money") ?? new Decimal(0);

  let autoTarget: Decimal | null = null;
  if (source && target && amountD?.gt(0)) {
    if (!cross) autoTarget = amountD;
    else if (rateD?.gt(0)) autoTarget = convertWithPairRate(amountD, source.currency, target.currency, rateD);
  }
  const targetValue = targetManual ?? (autoTarget && cross ? trNum(autoTarget.toFixed(2)) : "");
  const targetD = cross ? parseDecimalInput(targetValue, "money") : autoTarget;
  const sourceOut = amountD ? amountD.plus(feeD) : null;
  const insufficientCash =
    source?.type === "KASA" && sourceOut ? sourceOut.gt(source.currentBalance) : false;

  const items = accounts.map((a) => ({ value: a.id, label: a.name }));

  return (
    <form action={action} className="grid gap-5" noValidate>
      <FormAlert message={state.error} />

      <div className="grid gap-3">
        <Field label="Kaynak Hesap" error={fe("sourceAccountId")}>
          <AccountSelect
            name="sourceAccountId"
            items={items}
            accounts={accounts}
            value={sourceId}
            onChange={(id) => {
              const nextTarget = id === targetId ? (accounts.find((a) => a.id !== id)?.id ?? "") : targetId;
              setSourceId(id);
              setTargetId(nextTarget);
              applyPair(id, nextTarget);
            }}
          />
        </Field>
        <div className="flex justify-center">
          <span className="grid size-7 place-items-center rounded-full border bg-muted">
            <ArrowDownIcon className="size-3.5 text-muted-foreground" />
          </span>
        </div>
        <Field label="Hedef Hesap" error={fe("targetAccountId")}>
          <AccountSelect
            name="targetAccountId"
            items={items.filter((i) => i.value !== sourceId)}
            accounts={accounts.filter((a) => a.id !== sourceId)}
            value={targetId}
            onChange={(id) => {
              setTargetId(id);
              applyPair(sourceId, id);
            }}
          />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tutar" htmlFor="t-amount" error={fe("amount")} className={cross ? undefined : "sm:col-span-2"}>
          <MoneyInput
            id="t-amount"
            name="amount"
            currency={source?.currency}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={!!fe("amount") || insufficientCash}
          />
        </Field>

        {cross && pair && (
          <Field
            label={`Kur (1 ${pair.base} = ? ${pair.quote})`}
            htmlFor="t-rate"
            error={fe("exchangeRate")}
            hint="TCMB kurundan önerildi; bankanızın uyguladığı kuru girin."
          >
            <Input
              id="t-rate"
              name="exchangeRate"
              inputMode="decimal"
              value={rate}
              onChange={(e) => {
                setRate(e.target.value);
                setTargetManual(null);
              }}
              aria-invalid={!!fe("exchangeRate")}
              className="h-10 text-right tabular-nums"
            />
          </Field>
        )}

        {cross && (
          <Field
            label="Hedef hesaba geçecek tutar"
            htmlFor="t-target"
            error={fe("targetAmount")}
            className="sm:col-span-2"
          >
            <div className="flex items-center gap-2">
              <div className="flex-1">
                <MoneyInput
                  id="t-target"
                  name="targetAmount"
                  currency={target?.currency}
                  value={targetValue}
                  onChange={(e) => setTargetManual(e.target.value)}
                  aria-invalid={!!fe("targetAmount")}
                />
              </div>
              {targetManual !== null && (
                <Button type="button" variant="ghost" size="sm" onClick={() => setTargetManual(null)}>
                  <RotateCcwIcon /> Kurdan hesapla
                </Button>
              )}
            </div>
          </Field>
        )}

        <Field label="Banka masrafı" htmlFor="t-fee" error={fe("fee")} hint="Opsiyonel · kaynak hesaptan düşülür">
          <MoneyInput id="t-fee" name="fee" currency={source?.currency} value={fee} onChange={(e) => setFee(e.target.value)} />
        </Field>

        <Field label="İşlem Tarihi" htmlFor="t-date" error={fe("transactionDate")}>
          <Input id="t-date" name="transactionDate" type="date" defaultValue={state.values?.transactionDate ?? today} max={today} className="h-10" />
        </Field>

        <Field label="Açıklama" htmlFor="t-desc" error={fe("description")} className="sm:col-span-2">
          <Input id="t-desc" name="description" defaultValue={state.values?.description} placeholder="Opsiyonel" className="h-10" />
        </Field>
      </div>

      {source && target && sourceOut && (
        <div className="grid gap-1.5 rounded-lg border bg-muted/40 p-3 text-sm">
          <SummaryLine label={`${source.name} hesabından çıkacak`} value={formatMoney(sourceOut, source.currency)} />
          <SummaryLine
            label={`${target.name} hesabına girecek`}
            value={targetD ? formatMoney(targetD, target.currency) : "—"}
          />
          {insufficientCash && (
            <p className="text-xs text-destructive">
              Kasa bakiyesi yetersiz (mevcut {formatMoney(source.currentBalance, source.currency)}).
            </p>
          )}
        </div>
      )}

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="ghost" />}>Vazgeç</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          Virmanı Kaydet
        </Button>
      </DialogFooter>
    </form>
  );
}

function AccountSelect({
  name,
  items,
  accounts,
  value,
  onChange,
}: {
  name: string;
  items: { value: string; label: string }[];
  accounts: AccountDTO[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <Select name={name} items={items} value={value || null} onValueChange={(v) => v && onChange(v as string)}>
      <SelectTrigger className="h-10 w-full">
        <SelectValue placeholder="Hesap seçin" />
      </SelectTrigger>
      <SelectContent>
        {accounts.map((a) => (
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
  );
}

function SummaryLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  );
}

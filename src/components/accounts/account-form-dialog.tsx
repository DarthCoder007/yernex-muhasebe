"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2Icon, CircleAlertIcon, Loader2Icon, PlusIcon } from "lucide-react";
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
import { ACCOUNT_TYPES, CURRENCY_OPTIONS, type AccountTypeValue } from "@/lib/validations/account";
import { formatIban, isValidTrIban, normalizeIban } from "@/lib/validations/iban";
import type { CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { FormState } from "@/lib/form-state";
import { createAccountAction } from "@/app/(dashboard)/kasa-banka/actions";

export function AccountFormDialog() {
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
        <PlusIcon /> Yeni Hesap
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Yeni Hesap</DialogTitle>
          <DialogDescription>Kasa, banka hesabı, şirket kredi kartı veya POS hesabı tanımlayın.</DialogDescription>
        </DialogHeader>
        <AccountForm key={formKey} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function AccountForm({ onDone }: { onDone: () => void }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(async (prev: FormState, fd: FormData) => {
    const res = await createAccountAction(prev, fd);
    if (res.success) {
      toast.success("Hesap oluşturuldu");
      onDone();
      router.refresh();
    }
    return res;
  }, {});
  const fe = (k: string) => state.fieldErrors?.[k]?.[0];
  const v = (k: string) => state.values?.[k] ?? "";

  const [type, setType] = useState<AccountTypeValue>((v("type") as AccountTypeValue) || "BANKA");
  const [currency, setCurrency] = useState<CurrencyCode>((v("currency") as CurrencyCode) || "TRY");
  const [iban, setIban] = useState(v("iban"));

  const showBank = type === "BANKA" || type === "KREDI_KARTI" || type === "POS";
  const showIban = type === "BANKA" || type === "POS";
  const ibanNorm = normalizeIban(iban);
  const ibanState = !ibanNorm ? "empty" : ibanNorm.length < 26 ? "typing" : isValidTrIban(ibanNorm) ? "valid" : "invalid";

  const balanceLabel =
    type === "KREDI_KARTI" ? "Güncel kart borcu" : type === "POS" ? "Bankaya geçmemiş POS tutarı" : "Açılış bakiyesi";

  return (
    <form action={action} className="grid gap-5" noValidate>
      <FormAlert message={state.error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Hesap Türü" error={fe("type")}>
          <Select
            name="type"
            items={ACCOUNT_TYPES as unknown as { value: string; label: string }[]}
            value={type}
            onValueChange={(val) => setType((val as AccountTypeValue) ?? "BANKA")}
          >
            <SelectTrigger className="h-10 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ACCOUNT_TYPES.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field label="Para Birimi" error={fe("currency")}>
          <Select
            name="currency"
            items={CURRENCY_OPTIONS as unknown as { value: string; label: string }[]}
            value={currency}
            onValueChange={(val) => setCurrency((val as CurrencyCode) ?? "TRY")}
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

        <Field label="Hesap Adı" htmlFor="a-name" error={fe("name")} className="sm:col-span-2">
          <Input
            id="a-name"
            name="name"
            defaultValue={v("name")}
            placeholder={type === "KASA" ? "Örn. Merkez Kasa" : type === "KREDI_KARTI" ? "Örn. Şirket Kartı" : "Örn. İş Bankası TL"}
            aria-invalid={!!fe("name")}
            className="h-10"
          />
        </Field>

        {showBank && (
          <Field label="Banka" htmlFor="a-bank" error={fe("bankName")} className={cn(!showIban && "sm:col-span-2")}>
            <Input id="a-bank" name="bankName" defaultValue={v("bankName")} aria-invalid={!!fe("bankName")} className="h-10" />
          </Field>
        )}

        {showIban && (
          <Field label="IBAN" htmlFor="a-iban" error={fe("iban")} className="sm:col-span-2">
            <Input
              id="a-iban"
              name="iban"
              value={iban}
              onChange={(e) => setIban(e.target.value.toUpperCase())}
              onBlur={() => ibanNorm && setIban(formatIban(ibanNorm))}
              placeholder="TR00 0000 0000 0000 0000 0000 00"
              maxLength={32}
              aria-invalid={!!fe("iban") || ibanState === "invalid"}
              className="h-10 font-mono tracking-wide"
            />
            {!fe("iban") && ibanState !== "empty" && (
              <p
                className={cn(
                  "flex items-center gap-1 text-xs",
                  ibanState === "valid" && "text-emerald-700 dark:text-emerald-400",
                  ibanState === "invalid" && "text-destructive",
                  ibanState === "typing" && "text-muted-foreground",
                )}
              >
                {ibanState === "valid" && <CheckCircle2Icon className="size-3.5" />}
                {ibanState === "invalid" && <CircleAlertIcon className="size-3.5" />}
                {ibanState === "valid"
                  ? "Geçerli IBAN"
                  : ibanState === "invalid"
                    ? "Geçersiz IBAN — kontrol haneleri tutmuyor"
                    : `${ibanNorm.length}/26 karakter`}
              </p>
            )}
          </Field>
        )}

        <Field
          label={balanceLabel}
          htmlFor="a-balance"
          error={fe("openingBalance")}
          hint={type === "KREDI_KARTI" ? "Borç tutarını pozitif girin; hesapta eksi bakiye olarak tutulur." : "Boş bırakılırsa 0"}
          className="sm:col-span-2"
        >
          <MoneyInput id="a-balance" name="openingBalance" currency={currency} defaultValue={v("openingBalance")} aria-invalid={!!fe("openingBalance")} />
        </Field>
      </div>

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="ghost" />}>Vazgeç</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          Hesap Oluştur
        </Button>
      </DialogFooter>
    </form>
  );
}

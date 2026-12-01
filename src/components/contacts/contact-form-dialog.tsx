"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2Icon, CircleAlertIcon, Loader2Icon, PencilIcon, PlusIcon } from "lucide-react";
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { CONTACT_TYPES, describeTaxNumber, type ContactTypeValue } from "@/lib/validations/contact";
import { cn } from "@/lib/utils";
import type { ContactDTO } from "@/services/contact.service";
import { saveContactAction } from "@/app/(dashboard)/cariler/actions";
import { useAiPrefill } from "@/lib/ai/prefill-store";
import type { ContactPrefill } from "@/lib/ai/types";
import { AiFilledBadge } from "@/components/ai/ai-filled-badge";

type Props = {
  contact?: ContactDTO;
  /** Yeni carinin varsayılan tipi (ör. "Tedarikçiler" sekmesinden açıldığında). */
  defaultType?: ContactTypeValue;
};

export function ContactFormDialog({ contact, defaultType }: Props) {
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [prefill, setPrefill] = useState<ContactPrefill>();
  const editing = !!contact;
  // YERNEX AI: yalnızca "Yeni Cari" dialog'u ön doldurulmuş açılır (düzenleme dialog'ları tüketmez).
  useAiPrefill(editing ? null : "contact", (pf) => {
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
          setFormKey((k) => k + 1); // her açılışta temiz form
        }
      }}
    >
      <DialogTrigger render={<Button variant={editing ? "outline" : "default"} className="h-9" />}>
        {editing ? <PencilIcon /> : <PlusIcon />}
        {editing ? "Düzenle" : "Yeni Cari"}
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {editing ? "Cari Kartı Düzenle" : "Yeni Cari Kart"}
            {prefill && <AiFilledBadge />}
          </DialogTitle>
          <DialogDescription>
            Fatura ve ekstrelerde kullanılacak müşteri / tedarikçi bilgileri.
          </DialogDescription>
        </DialogHeader>
        <ContactForm key={formKey} contact={contact} defaultType={prefill?.type ?? defaultType} prefill={prefill} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function ContactForm({ contact, defaultType, prefill, onDone }: Props & { prefill?: ContactPrefill; onDone: () => void }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(async (prev: Parameters<typeof saveContactAction>[0], fd: FormData) => {
    const res = await saveContactAction(prev, fd);
    if (res.success) {
      toast.success(contact ? "Cari kart güncellendi" : "Cari kart oluşturuldu");
      onDone();
      router.refresh();
    }
    return res;
  }, {});

  const v = (k: keyof ContactDTO) =>
    state.values?.[k] ?? (contact?.[k] as string | null | undefined) ?? (prefill?.[k as keyof ContactPrefill] as string | undefined) ?? "";
  const fe = (k: string) => state.fieldErrors?.[k]?.[0];

  const [type, setType] = useState<string>(v("type") || defaultType || "MUSTERI");
  const [taxNumber, setTaxNumber] = useState<string>(v("taxNumber"));
  const [eInvoice, setEInvoice] = useState<boolean>(
    state.values ? state.values.isEInvoiceUser === "true" : (contact?.isEInvoiceUser ?? false),
  );
  const tax = describeTaxNumber(taxNumber);

  return (
    <form action={action} className="grid gap-5" noValidate>
      {contact && <input type="hidden" name="id" value={contact.id} />}
      <FormAlert message={state.error} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Unvan / Ad Soyad" htmlFor="c-name" error={fe("name")} className="sm:col-span-2">
          <Input id="c-name" name="name" defaultValue={v("name")} aria-invalid={!!fe("name")} className="h-10" autoFocus />
        </Field>

        <Field label="Cari Tipi" error={fe("type")}>
          <Select
            name="type"
            items={CONTACT_TYPES as unknown as { value: string; label: string }[]}
            value={type}
            onValueChange={(val) => setType((val as string) ?? "MUSTERI")}
          >
            <SelectTrigger className="h-10 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CONTACT_TYPES.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field label="VKN / TCKN" htmlFor="c-tax" error={fe("taxNumber")}>
          <Input
            id="c-tax"
            name="taxNumber"
            inputMode="numeric"
            maxLength={11}
            value={taxNumber}
            onChange={(e) => setTaxNumber(e.target.value.replace(/\D/g, ""))}
            aria-invalid={!!fe("taxNumber") || tax.state === "invalid"}
            className="h-10 font-mono tracking-wider"
          />
          {!fe("taxNumber") && (
            <p
              className={cn(
                "flex items-center gap-1 text-xs",
                tax.state === "valid" && "text-emerald-700 dark:text-emerald-400",
                tax.state === "invalid" && "text-destructive",
                (tax.state === "empty" || tax.state === "typing") && "text-muted-foreground",
              )}
            >
              {tax.state === "valid" && <CheckCircle2Icon className="size-3.5" />}
              {tax.state === "invalid" && <CircleAlertIcon className="size-3.5" />}
              {tax.label}
            </p>
          )}
        </Field>

        <Field label="Vergi Dairesi" htmlFor="c-office" error={fe("taxOffice")}>
          <Input id="c-office" name="taxOffice" defaultValue={v("taxOffice")} aria-invalid={!!fe("taxOffice")} className="h-10" />
        </Field>

        <Field label="E-posta" htmlFor="c-email" error={fe("email")}>
          <Input id="c-email" name="email" type="email" defaultValue={v("email")} aria-invalid={!!fe("email")} className="h-10" />
        </Field>

        <Field label="Telefon" htmlFor="c-phone" error={fe("phone")}>
          <Input
            id="c-phone"
            name="phone"
            type="tel"
            placeholder="+90 5xx xxx xx xx"
            defaultValue={v("phone")}
            aria-invalid={!!fe("phone")}
            className="h-10"
          />
        </Field>

        <Field label="İl" htmlFor="c-city" error={fe("city")}>
          <Input id="c-city" name="city" defaultValue={v("city")} className="h-10" />
        </Field>

        <Field label="Adres" htmlFor="c-address" error={fe("address")} className="sm:col-span-2">
          <Textarea id="c-address" name="address" rows={2} defaultValue={v("address")} className="resize-none" />
        </Field>

        <Field label="İlçe" htmlFor="c-district" error={fe("district")}>
          <Input id="c-district" name="district" defaultValue={v("district")} className="h-10" />
        </Field>

        <Field label="Posta Kodu" htmlFor="c-postal" error={fe("postalCode")}>
          <Input id="c-postal" name="postalCode" inputMode="numeric" maxLength={10} defaultValue={v("postalCode")} className="h-10" />
        </Field>

        <label
          htmlFor="c-einvoice"
          className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border p-4 sm:col-span-2"
        >
          <span className="space-y-1">
            <span className="block text-sm font-medium">e-Fatura mükellefi</span>
            <span className="block text-xs text-muted-foreground">
              Bu cariye kesilen faturalar e-Fatura olarak, değilse e-Arşiv olarak düzenlenir.
            </span>
          </span>
          <Switch id="c-einvoice" name="isEInvoiceUser" checked={eInvoice} onCheckedChange={setEInvoice} />
        </label>
      </div>

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="ghost" />}>Vazgeç</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          {contact ? "Kaydet" : "Cari Oluştur"}
        </Button>
      </DialogFooter>
    </form>
  );
}

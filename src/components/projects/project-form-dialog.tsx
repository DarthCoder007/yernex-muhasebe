"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BriefcaseBusinessIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { MoneyInput } from "@/components/forms/money-input";
import type { CurrencyCode } from "@/lib/money";
import type { FormState } from "@/lib/form-state";
import { PROJECT_STATUSES, PROJECT_STATUS_LABEL, type ProjectStatus } from "@/lib/projects/profitability";
import type { ContactOption } from "@/services/contact.service";
import { createProjectAction } from "@/app/(dashboard)/projeler/actions";

const NONE = "__none__";
const STATUS_ITEMS = PROJECT_STATUSES.map((s) => ({ value: s, label: PROJECT_STATUS_LABEL[s] }));
const CUR_ITEMS = (["TRY", "USD", "EUR"] as const).map((c) => ({ value: c, label: c }));

export function ProjectFormDialog({ customers, today }: { customers: ContactOption[]; today: string }) {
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
        <BriefcaseBusinessIcon /> Yeni Proje
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Yeni Proje</DialogTitle>
          <DialogDescription>Fatura ve giderleri projeye bağlayarak net kârı ve kâr marjını takip edin.</DialogDescription>
        </DialogHeader>
        <ProjectForm key={formKey} customers={customers} today={today} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function ProjectForm({ customers, today, onDone }: { customers: ContactOption[]; today: string; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [state, setState] = useState<FormState>({});
  const fe = (k: string) => state.fieldErrors?.[k]?.[0];

  const [name, setName] = useState("");
  const [contactId, setContactId] = useState(NONE);
  const [status, setStatus] = useState<ProjectStatus>("ACTIVE");
  const [budget, setBudget] = useState("");
  const [currency, setCurrency] = useState<CurrencyCode>("TRY");
  const [startDate, setStartDate] = useState(today);
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");

  const contactItems = [{ value: NONE, label: "İç proje (müşteri yok)" }, ...customers.map((c) => ({ value: c.id, label: c.name }))];

  const submit = () =>
    start(async () => {
      const res = await createProjectAction({
        name,
        contactId: contactId === NONE ? "" : contactId,
        status,
        budgetAmount: budget,
        currency,
        startDate,
        dueDate,
        notes,
      });
      setState(res);
      if (res.success && res.id) {
        toast.success("Proje oluşturuldu");
        onDone();
        router.push(`/projeler/${res.id}`);
      }
    });

  return (
    <form
      className="grid gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <FormAlert message={state.error} />
      <Field label="Proje adı" htmlFor="prj-name" error={fe("name")}>
        <Input id="prj-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Örn. Acme e-ticaret entegrasyonu" className="h-10" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Müşteri (opsiyonel)" error={fe("contactId")}>
          <Select items={contactItems} value={contactId} onValueChange={(v) => v && setContactId(v as string)}>
            <SelectTrigger className="h-10 w-full" aria-label="Müşteri">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {contactItems.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Durum" error={fe("status")}>
          <Select items={STATUS_ITEMS} value={status} onValueChange={(v) => v && setStatus(v as ProjectStatus)}>
            <SelectTrigger className="h-10 w-full" aria-label="Durum">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_ITEMS.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Maliyet bütçesi (opsiyonel)" htmlFor="prj-budget" error={fe("budgetAmount")} hint="KDV hariç">
          <MoneyInput id="prj-budget" currency={currency} value={budget} onChange={(e) => setBudget(e.target.value)} />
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
        <Field label="Başlangıç" htmlFor="prj-start" error={fe("startDate")}>
          <Input id="prj-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-10" />
        </Field>
        <Field label="Teslim (opsiyonel)" htmlFor="prj-due" error={fe("dueDate")}>
          <Input id="prj-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="h-10" />
        </Field>
      </div>
      <Field label="Notlar (opsiyonel)" htmlFor="prj-notes" error={fe("notes")}>
        <Textarea id="prj-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={2000} className="resize-none" />
      </Field>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Vazgeç</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          Projeyi Kaydet
        </Button>
      </DialogFooter>
    </form>
  );
}

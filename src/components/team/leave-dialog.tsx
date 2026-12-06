"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlusIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import type { FormState } from "@/lib/form-state";
import { LEAVE_TYPES, LEAVE_TYPE_LABEL, businessDaysBetween, leaveBalanceError, type LeaveType } from "@/lib/team/payroll";
import { createLeaveAction } from "@/app/(dashboard)/ekip/actions";
import { Pick } from "./pick";

export type LeaveEmployeeOption = { id: string; fullName: string; annualLeaveDays: number; usedLeaveDays: number };

const TYPE_ITEMS = LEAVE_TYPES.map((t) => ({ value: t, label: LEAVE_TYPE_LABEL[t] }));
const STATUS_ITEMS = [
  { value: "APPROVED" as const, label: "Onaylı (hemen işlenir)" },
  { value: "PENDING" as const, label: "Onay bekliyor" },
];

export function LeaveDialog({ employees, today }: { employees: LeaveEmployeeOption[]; today: string }) {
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
      <DialogTrigger render={<Button variant="outline" className="h-9" disabled={employees.length === 0} />}>
        <CalendarPlusIcon /> İzin Ekle
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>İzin Kaydı</DialogTitle>
          <DialogDescription>Hafta sonları sayılmaz; onaylı yıllık izin kalan haktan düşülür.</DialogDescription>
        </DialogHeader>
        {employees.length > 0 && <LeaveForm key={formKey} employees={employees} today={today} onDone={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function LeaveForm({ employees, today, onDone }: { employees: LeaveEmployeeOption[]; today: string; onDone: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [state, setState] = useState<FormState>({});
  const fe = (k: string) => state.fieldErrors?.[k]?.[0];

  const [employeeId, setEmployeeId] = useState(employees[0].id);
  const [leaveType, setLeaveType] = useState<LeaveType>("ANNUAL");
  const [status, setStatus] = useState<"APPROVED" | "PENDING">("APPROVED");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [notes, setNotes] = useState("");

  const emp = employees.find((e) => e.id === employeeId)!;
  const days = businessDaysBetween(startDate, endDate);
  const warn = leaveBalanceError(emp, leaveType, days);
  const empItems = employees.map((e) => ({ value: e.id, label: e.fullName }));

  const submit = () =>
    start(async () => {
      const res = await createLeaveAction({ employeeId, leaveType, status, startDate, endDate, notes });
      setState(res);
      if (res.success) {
        toast.success("İzin kaydedildi");
        onDone();
        router.refresh();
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
      <Field label="Personel" error={fe("employeeId")}>
        <Pick items={empItems} value={employeeId} onChange={setEmployeeId} label="Personel" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="İzin türü" error={fe("leaveType")}>
          <Pick items={TYPE_ITEMS} value={leaveType} onChange={setLeaveType} label="İzin türü" />
        </Field>
        <Field label="Durum" error={fe("status")}>
          <Pick items={STATUS_ITEMS} value={status} onChange={setStatus} label="Durum" />
        </Field>
        <Field label="Başlangıç" htmlFor="lv-start" error={fe("startDate")}>
          <Input id="lv-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-10" />
        </Field>
        <Field label="Bitiş" htmlFor="lv-end" error={fe("endDate")}>
          <Input id="lv-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-10" />
        </Field>
      </div>
      <p className="text-sm" aria-live="polite">
        <span className="font-medium tabular-nums">{days} iş günü</span>
        {leaveType === "ANNUAL" && (
          <span className="text-muted-foreground"> · kalan yıllık izin {emp.annualLeaveDays - emp.usedLeaveDays} gün</span>
        )}
        {warn && <span className="mt-1 block text-rose-700 dark:text-rose-400">{warn}</span>}
      </p>
      <Field label="Not (opsiyonel)" htmlFor="lv-notes" error={fe("notes")}>
        <Textarea id="lv-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={500} className="resize-none" />
      </Field>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Vazgeç</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          İzni Kaydet
        </Button>
      </DialogFooter>
    </form>
  );
}

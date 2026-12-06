"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CheckIcon, Loader2Icon, ReceiptTextIcon, Trash2Icon, UserMinusIcon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { formatMoney } from "@/lib/money";
import { monthLabel } from "@/lib/report-calc";
import { deactivateEmployeeAction, deleteLeaveAction, generatePayrollAction, setLeaveStatusAction } from "@/app/(dashboard)/ekip/actions";

/** "Bu Ayın Maaş Giderini Oluştur" — onay diyaloğu; dönem için gider varsa giderine bağlantı gösterir. */
export function PayrollButton({ period, total, count, existing }: { period: string; total: string; count: number; existing: { expenseId: string; amount: string } | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const label = monthLabel(period, true);

  if (existing) {
    return (
      <Button variant="outline" className="h-9" render={<Link href="/giderler" />} data-testid="payroll-done">
        <CheckIcon /> {label} maaş gideri oluşturuldu
      </Button>
    );
  }

  const run = () =>
    start(async () => {
      const res = await generatePayrollAction();
      if (res.success) {
        toast.success(`${label} maaş gideri oluşturuldu: ${formatMoney(res.amount ?? "0")}`);
        setOpen(false);
        router.refresh();
      } else toast.error(res.error ?? "Maaş gideri oluşturulamadı");
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button className="h-9" disabled={count === 0} />}>
        <ReceiptTextIcon /> Bu Ayın Maaş Giderini Oluştur
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{label} maaş gideri</DialogTitle>
          <DialogDescription>
            {count} aktif personelin aylık işveren maliyeti toplamı <strong className="text-foreground">{formatMoney(total)}</strong>, “Personel &amp; Maaş
            Giderleri” kategorisinde ödenmemiş dönem gideri olarak kaydedilecek. Her dönem için yalnızca bir kez oluşturulabilir.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Vazgeç</DialogClose>
          <Button disabled={pending} onClick={run}>
            {pending && <Loader2Icon className="animate-spin" />} Gideri Oluştur
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeactivateEmployeeButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      const res = await deactivateEmployeeAction(id);
      if (res.success) {
        toast.success(`${name} pasife alındı`);
        setOpen(false);
        router.refresh();
      } else toast.error(res.error ?? "Güncellenemedi");
    });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive" aria-label={`${name} işten çıkış`} />}>
        <UserMinusIcon />
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>İşten çıkış kaydedilsin mi?</DialogTitle>
          <DialogDescription>{name} pasife alınır ve sonraki maaş giderlerine dahil edilmez. Geçmiş kayıtlar korunur.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Vazgeç</DialogClose>
          <Button variant="destructive" disabled={pending} onClick={run}>
            {pending && <Loader2Icon className="animate-spin" />} Pasife Al
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function LeaveRowActions({ id, pendingDecision }: { id: string; pendingDecision: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<{ success?: boolean; error?: string }>, ok: string) =>
    start(async () => {
      const res = await fn();
      if (res.success) {
        toast.success(ok);
        router.refresh();
      } else toast.error(res.error ?? "İşlem başarısız");
    });
  return (
    <div className="flex items-center justify-end gap-1">
      {pendingDecision && (
        <>
          <Button variant="ghost" size="icon" disabled={pending} aria-label="İzni onayla" onClick={() => act(() => setLeaveStatusAction(id, "APPROVED"), "İzin onaylandı")}>
            <CheckIcon className="text-emerald-600" />
          </Button>
          <Button variant="ghost" size="icon" disabled={pending} aria-label="İzni reddet" onClick={() => act(() => setLeaveStatusAction(id, "REJECTED"), "İzin reddedildi")}>
            <XIcon className="text-rose-600" />
          </Button>
        </>
      )}
      <Button
        variant="ghost"
        size="icon"
        disabled={pending}
        className="text-muted-foreground hover:text-destructive"
        aria-label="İzin kaydını sil"
        onClick={() => act(() => deleteLeaveAction(id), "İzin kaydı silindi")}
      >
        {pending ? <Loader2Icon className="animate-spin" /> : <Trash2Icon />}
      </Button>
    </div>
  );
}

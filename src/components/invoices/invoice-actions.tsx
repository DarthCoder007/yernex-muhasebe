"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BanIcon, CheckIcon, Loader2Icon, PrinterIcon, Trash2Icon } from "lucide-react";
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
import {
  deleteInvoiceAction,
  updateInvoiceStatusAction,
} from "@/app/(dashboard)/satislar/actions";

type Props = {
  id: string;
  status: "TASLAK" | "ONAYLANDI" | "KISMI_ODENDI" | "ODENDI" | "IPTAL";
  hasPayments: boolean;
  canWrite: boolean;
  backHref: string;
};

export function InvoiceActions({ id, status, hasPayments, canWrite, backHref }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const run = (fn: () => Promise<{ success?: boolean; error?: string }>, ok: string, after?: () => void) =>
    startTransition(async () => {
      const res = await fn();
      if (res.success) {
        toast.success(ok);
        if (after) after();
        else router.refresh();
      } else {
        toast.error(res.error ?? "İşlem başarısız");
      }
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" className="h-9" onClick={() => window.print()}>
        <PrinterIcon /> Yazdır / PDF
      </Button>
      {canWrite && status === "TASLAK" && (
        <>
          <ConfirmButton
            label="Sil"
            icon={<Trash2Icon />}
            variant="outline"
            title="Taslak fatura silinsin mi?"
            description="Bu işlem geri alınamaz."
            confirmLabel="Sil"
            destructive
            pending={pending}
            onConfirm={() => run(() => deleteInvoiceAction(id), "Taslak silindi", () => router.push(backHref))}
          />
          <Button className="h-9" disabled={pending} onClick={() => run(() => updateInvoiceStatusAction(id, "ONAYLANDI"), "Fatura onaylandı")}>
            {pending ? <Loader2Icon className="animate-spin" /> : <CheckIcon />} Onayla
          </Button>
        </>
      )}
      {canWrite && (status === "ONAYLANDI" || status === "KISMI_ODENDI" || status === "ODENDI") && (
        <ConfirmButton
          label="İptal Et"
          icon={<BanIcon />}
          variant="outline"
          title="Fatura iptal edilsin mi?"
          description={
            hasPayments
              ? "Bu faturaya bağlı tahsilat/ödeme var. İptal etmeden önce ödemeleri geri almanız gerekir."
              : "İptal edilen fatura cari bakiyeden düşülür. e-Fatura ise alıcıya GİB portalı/entegratör üzerinden iptal bildirimi de yapılmalıdır."
          }
          confirmLabel="İptal Et"
          destructive
          disabled={hasPayments}
          pending={pending}
          onConfirm={() => run(() => updateInvoiceStatusAction(id, "IPTAL"), "Fatura iptal edildi")}
        />
      )}
    </div>
  );
}

function ConfirmButton({
  label,
  icon,
  variant,
  title,
  description,
  confirmLabel,
  destructive,
  disabled,
  pending,
  onConfirm,
}: {
  label: string;
  icon: React.ReactNode;
  variant: "outline" | "default";
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  disabled?: boolean;
  pending: boolean;
  onConfirm: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant={variant} className="h-9" disabled={pending} />}>
        {icon} {label}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Vazgeç</DialogClose>
          <Button
            variant={destructive ? "destructive" : "default"}
            disabled={disabled || pending}
            onClick={() => {
              setOpen(false);
              onConfirm();
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

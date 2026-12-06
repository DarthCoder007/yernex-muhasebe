"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckIcon, FileOutputIcon, Loader2Icon, PrinterIcon, SendIcon, Trash2Icon, XIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { ProposalStatus } from "@/lib/proposals/rules";
import { convertProposalAction, deleteProposalAction, setProposalStatusAction } from "@/app/(dashboard)/teklifler/actions";

type Busy = "SENT" | "ACCEPTED" | "REJECTED" | "convert" | "delete" | null;

/** Teklif detayındaki işlemler. İzleyici (VIEWER) yalnızca yazdırabilir. */
export function ProposalActions({
  id,
  proposalNo,
  status,
  convertedInvoiceId,
  canWrite,
}: {
  id: string;
  proposalNo: string;
  status: ProposalStatus;
  convertedInvoiceId: string | null;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<Busy>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const converted = !!convertedInvoiceId;

  const setStatus = (next: "SENT" | "ACCEPTED" | "REJECTED", ok: string) => {
    setBusy(next);
    start(async () => {
      const res = await setProposalStatusAction(id, next);
      setBusy(null);
      if (res.success) {
        toast.success(ok);
        router.refresh();
      } else toast.error(res.error ?? "İşlem başarısız");
    });
  };

  const convert = () => {
    setBusy("convert");
    start(async () => {
      const res = await convertProposalAction(id);
      setBusy(null);
      if (res.success && res.id) {
        toast.success("Taslak satış faturası oluşturuldu", { description: "Kontrol edip onaylayabilirsiniz." });
        router.push(`/satislar/${res.id}`);
      } else toast.error(res.error ?? "Dönüştürülemedi");
    });
  };

  const remove = () => {
    setBusy("delete");
    start(async () => {
      const res = await deleteProposalAction(id);
      setBusy(null);
      if (res.success) {
        toast.success("Teklif silindi");
        router.push("/teklifler");
      } else toast.error(res.error ?? "Silinemedi");
    });
  };

  const spin = (b: Busy) => busy === b && <Loader2Icon className="animate-spin" />;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canWrite && !converted && (
        <>
          {status === "DRAFT" && (
            <Button variant="outline" className="h-9" disabled={pending} onClick={() => setStatus("SENT", "Teklif gönderildi olarak işaretlendi")}>
              {spin("SENT") || <SendIcon />} Gönderildi
            </Button>
          )}
          {status === "REJECTED" && (
            <Button variant="outline" className="h-9" disabled={pending} onClick={() => setStatus("SENT", "Teklif yeniden gönderildi")}>
              {spin("SENT") || <SendIcon />} Yeniden Gönder
            </Button>
          )}
          {(status === "DRAFT" || status === "SENT") && (
            <Button variant="outline" className="h-9" disabled={pending} onClick={() => setStatus("ACCEPTED", "Teklif kabul edildi")}>
              {spin("ACCEPTED") || <CheckIcon />} Kabul Edildi
            </Button>
          )}
          {(status === "DRAFT" || status === "SENT" || status === "ACCEPTED" || status === "EXPIRED") && (
            <Button variant="ghost" className="h-9" disabled={pending} onClick={() => setStatus("REJECTED", "Teklif reddedildi olarak işaretlendi")}>
              {spin("REJECTED") || <XIcon />} Reddedildi
            </Button>
          )}
          {status === "ACCEPTED" && (
            <Button className="h-9" disabled={pending} onClick={convert} data-testid="convert-to-invoice">
              {spin("convert") || <FileOutputIcon />} Tek Tıkla Faturaya Dönüştür
            </Button>
          )}
        </>
      )}
      {converted && (
        <Button variant="outline" className="h-9" render={<Link href={`/satislar/${convertedInvoiceId}`} />}>
          <FileOutputIcon /> Faturayı Aç
        </Button>
      )}
      <Button variant="outline" className="h-9" onClick={() => window.print()}>
        <PrinterIcon /> Yazdır / PDF
      </Button>
      {canWrite && !converted && (
        <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
          <DialogTrigger render={<Button variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive" aria-label="Teklifi sil" />}>
            <Trash2Icon />
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Teklif silinsin mi?</DialogTitle>
              <DialogDescription>{proposalNo} kalıcı olarak silinir.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Vazgeç</DialogClose>
              <Button variant="destructive" disabled={pending} onClick={remove}>
                {spin("delete")} Sil
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

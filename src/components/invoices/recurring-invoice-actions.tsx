"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon, PauseIcon, PlayIcon, Trash2Icon, ZapIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  deleteRecurringInvoiceAction,
  generateRecurringInvoiceAction,
  setRecurringInvoiceActiveAction,
} from "@/app/(dashboard)/satislar/actions";

export function RecurringInvoiceActions({ id, name, status }: { id: string; name: string; status: "ACTIVE" | "PAUSED" | "ENDED" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<"gen" | "toggle" | "del" | null>(null);
  const [confirm, setConfirm] = useState(false);

  const run = (kind: "gen" | "toggle" | "del", fn: () => Promise<{ success?: boolean; error?: string; count?: number; warning?: string; id?: string }>, ok: (r: { count?: number; id?: string }) => string) => {
    setBusy(kind);
    start(async () => {
      const res = await fn();
      setBusy(null);
      if (res.success) {
        toast.success(ok(res), res.warning ? { description: res.warning } : undefined);
        if (kind === "del") setConfirm(false);
        router.refresh();
      } else toast.error(res.error ?? "İşlem başarısız");
    });
  };

  return (
    <div className="flex items-center justify-end gap-1">
      {status === "ACTIVE" && (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => run("gen", () => generateRecurringInvoiceAction(id), (r) => (r.count && r.count > 1 ? `${r.count} fatura üretildi` : "Fatura üretildi"))}
        >
          {busy === "gen" ? <Loader2Icon className="animate-spin" /> : <ZapIcon />} Şimdi Üret
        </Button>
      )}
      {status !== "ENDED" && (
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() =>
            run("toggle", () => setRecurringInvoiceActiveAction(id, status !== "ACTIVE"), () => (status === "ACTIVE" ? "Şablon duraklatıldı" : "Şablon devam ediyor"))
          }
        >
          {busy === "toggle" ? <Loader2Icon className="animate-spin" /> : status === "ACTIVE" ? <PauseIcon /> : <PlayIcon />}
          {status === "ACTIVE" ? "Duraklat" : "Devam Et"}
        </Button>
      )}
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogTrigger render={<Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" aria-label={`${name} şablonunu sil`} />}>
          <Trash2Icon />
        </DialogTrigger>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Şablon silinsin mi?</DialogTitle>
            <DialogDescription>{name} — Daha önce üretilmiş faturalar silinmez; yalnızca gelecekteki otomatik üretim durur.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Vazgeç</DialogClose>
            <Button variant="destructive" disabled={pending} onClick={() => run("del", () => deleteRecurringInvoiceAction(id), () => "Şablon silindi")}>
              {busy === "del" && <Loader2Icon className="animate-spin" />} Sil
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

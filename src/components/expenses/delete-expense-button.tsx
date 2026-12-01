"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon, Trash2Icon } from "lucide-react";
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
import { deleteExpenseAction } from "@/app/(dashboard)/giderler/actions";

export function DeleteExpenseButton({ id, label, hasPayments }: { id: string; label: string; hasPayments: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={<Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" aria-label={`${label} giderini sil`} />}
      >
        <Trash2Icon />
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Gider silinsin mi?</DialogTitle>
          <DialogDescription>
            {label}
            {hasPayments && " — Bağlı ödemeler geri alınır ve tutar ilgili hesaba iade edilir."} Bu işlem geri alınamaz.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Vazgeç</DialogClose>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const res = await deleteExpenseAction(id);
                if (res.success) {
                  toast.success("Gider silindi");
                  setOpen(false);
                  router.refresh();
                } else {
                  toast.error(res.error ?? "Silinemedi");
                }
              })
            }
          >
            {pending && <Loader2Icon className="animate-spin" />} Sil
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

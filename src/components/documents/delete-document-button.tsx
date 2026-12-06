"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export function DeleteDocumentButton({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const remove = () =>
    start(async () => {
      const res = await fetch(`/api/v1/documents/${id}`, { method: "DELETE" }).catch(() => null);
      if (res?.ok) {
        toast.success("Evrak silindi");
        setOpen(false);
        router.refresh();
      } else {
        const body = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
        toast.error(body?.error?.message ?? "Evrak silinemedi");
      }
    });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" aria-label={`${title} evrakını sil`} />}>
        <Trash2Icon />
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Evrak silinsin mi?</DialogTitle>
          <DialogDescription>{title} — kayıt ve yüklenen dosya kalıcı olarak silinir.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Vazgeç</DialogClose>
          <Button variant="destructive" disabled={pending} onClick={remove}>
            {pending && <Loader2Icon className="animate-spin" />} Sil
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

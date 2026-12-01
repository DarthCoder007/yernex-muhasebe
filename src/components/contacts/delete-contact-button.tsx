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
import { FormAlert } from "@/components/forms/form-alert";
import { deleteContactAction } from "@/app/(dashboard)/cariler/actions";

export function DeleteContactButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const confirm = () =>
    startTransition(async () => {
      const res = await deleteContactAction(id);
      if (res.success) {
        toast.success("Cari kart silindi");
        setOpen(false);
        router.push("/cariler");
      } else {
        setError(res.error);
      }
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setError(undefined);
      }}
    >
      <DialogTrigger render={<Button variant="outline" className="h-9 text-destructive hover:text-destructive" />}>
        <Trash2Icon /> Sil
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cari kartı sil</DialogTitle>
          <DialogDescription>
            <strong className="text-foreground">{name}</strong> cari kartı listeden kaldırılacak. Faturası, gideri veya
            tahsilat/ödeme hareketi olan cari kartlar silinemez.
          </DialogDescription>
        </DialogHeader>
        <FormAlert message={error} />
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="ghost" />}>Vazgeç</DialogClose>
          <Button variant="destructive" onClick={confirm} disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" />}
            Sil
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

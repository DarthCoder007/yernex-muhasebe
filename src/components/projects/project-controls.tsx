"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PROJECT_STATUSES, PROJECT_STATUS_LABEL, type ProjectStatus } from "@/lib/projects/profitability";
import { deleteProjectAction, setProjectStatusAction } from "@/app/(dashboard)/projeler/actions";

const STATUS_ITEMS = PROJECT_STATUSES.map((s) => ({ value: s, label: PROJECT_STATUS_LABEL[s] }));

export function ProjectControls({ id, name, status }: { id: string; name: string; status: ProjectStatus }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);

  const changeStatus = (next: ProjectStatus) =>
    start(async () => {
      const res = await setProjectStatusAction(id, next);
      if (res.success) {
        toast.success(`Proje durumu: ${PROJECT_STATUS_LABEL[next]}`);
        router.refresh();
      } else toast.error(res.error ?? "Güncellenemedi");
    });

  const remove = () =>
    start(async () => {
      const res = await deleteProjectAction(id);
      if (res.success) {
        toast.success("Proje silindi");
        router.push("/projeler");
      } else toast.error(res.error ?? "Silinemedi");
    });

  return (
    <div className="flex items-center gap-2">
      <Select items={STATUS_ITEMS} value={status} onValueChange={(v) => v && v !== status && changeStatus(v as ProjectStatus)}>
        <SelectTrigger className="h-9 w-44" aria-label="Proje durumu" disabled={pending}>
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
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogTrigger render={<Button variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive" aria-label="Projeyi sil" />}>
          <Trash2Icon />
        </DialogTrigger>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Proje silinsin mi?</DialogTitle>
            <DialogDescription>{name} — Bağlı fatura, gider ve teklifler silinmez; yalnızca proje bağlantıları kaldırılır.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Vazgeç</DialogClose>
            <Button variant="destructive" disabled={pending} onClick={remove}>
              {pending && <Loader2Icon className="animate-spin" />} Sil
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

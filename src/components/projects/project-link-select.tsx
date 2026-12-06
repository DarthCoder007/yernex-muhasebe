"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { ProjectOption } from "@/services/project.service";

const NONE = "__none__";

/**
 * V3-6 · Mevcut fatura / gideri projeye bağlama seçicisi (`PATCH /api/v1/{invoices|expenses}/:id/project`).
 * Seçim değişince hemen kaydedilir; sayfa yenilenir.
 */
export function ProjectLinkSelect({
  kind,
  recordId,
  projectId,
  projects,
  className,
  compact,
}: {
  kind: "invoices" | "expenses";
  recordId: string;
  projectId: string | null;
  projects: ProjectOption[];
  className?: string;
  compact?: boolean;
}) {
  const router = useRouter();
  const [value, setValue] = useState(projectId ?? NONE);
  const [pending, start] = useTransition();
  const items = [{ value: NONE, label: "Proje yok" }, ...projects.map((p) => ({ value: p.id, label: p.name }))];

  const change = (next: string) => {
    const prev = value;
    setValue(next);
    start(async () => {
      try {
        const res = await fetch(`/api/v1/${kind}/${recordId}/project`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ projectId: next === NONE ? null : next }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(json?.error?.message ?? "Proje bağlantısı kaydedilemedi");
        toast.success(next === NONE ? "Proje bağlantısı kaldırıldı" : `Projeye bağlandı: ${json?.data?.project?.name ?? ""}`);
        router.refresh();
      } catch (e) {
        setValue(prev);
        toast.error(e instanceof Error ? e.message : "Proje bağlantısı kaydedilemedi");
      }
    });
  };

  return (
    <div className={cn("flex items-center gap-1.5", className)}>
      <Select items={items} value={value} onValueChange={(v) => v && v !== value && change(v as string)}>
        <SelectTrigger className={cn("w-full", compact ? "h-8 text-xs" : "h-9")} aria-label="Proje" disabled={pending}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((i) => (
            <SelectItem key={i.value} value={i.value}>
              {i.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {pending && <Loader2Icon className="size-4 shrink-0 animate-spin text-muted-foreground" />}
    </div>
  );
}

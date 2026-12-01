import { cn } from "@/lib/utils";

export function BrandMark({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5 font-semibold tracking-tight", className)}>
      <span className="grid size-8 place-items-center rounded-lg bg-current/10 text-sm font-bold ring-1 ring-current/15">
        ÖM
      </span>
      {!compact && <span className="text-base">Ön Muhasebe</span>}
    </div>
  );
}

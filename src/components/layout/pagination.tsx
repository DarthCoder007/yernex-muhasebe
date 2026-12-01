import Link from "next/link";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function Pagination({
  page,
  pageCount,
  total,
  hrefFor,
}: {
  page: number;
  pageCount: number;
  total: number;
  hrefFor: (page: number) => string;
}) {
  if (pageCount <= 1) {
    return <p className="text-xs text-muted-foreground">{total} kayıt</p>;
  }
  const btn = buttonVariants({ variant: "outline", size: "sm" });
  return (
    <div className="flex items-center justify-between">
      <p className="text-xs text-muted-foreground">
        {total} kayıt · Sayfa {page}/{pageCount}
      </p>
      <div className="flex gap-2">
        {page > 1 ? (
          <Link href={hrefFor(page - 1)} className={btn}>
            <ChevronLeftIcon /> Önceki
          </Link>
        ) : (
          <span className={cn(btn, "pointer-events-none opacity-50")}>
            <ChevronLeftIcon /> Önceki
          </span>
        )}
        {page < pageCount ? (
          <Link href={hrefFor(page + 1)} className={btn}>
            Sonraki <ChevronRightIcon />
          </Link>
        ) : (
          <span className={cn(btn, "pointer-events-none opacity-50")}>
            Sonraki <ChevronRightIcon />
          </span>
        )}
      </div>
    </div>
  );
}

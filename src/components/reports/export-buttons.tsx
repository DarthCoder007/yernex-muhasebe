"use client";

import { ChevronDownIcon, FileSpreadsheetIcon, FileTextIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const CSV_SHEETS = [
  { sheet: "satislar", label: "Satış Faturaları" },
  { sheet: "alislar", label: "Alış ve Giderler" },
  { sheet: "icmal", label: "Vergi İcmali" },
] as const;

/** Dışa aktarım: tek tıkla çok sayfalı Excel; CSV her tablo için ayrı dosya. Oturum çerezi ile yetkilendirilir. */
export function ExportButtons({ from, to, disabled }: { from: string; to: string; disabled?: boolean }) {
  const base = `/api/v1/reports/export?from=${from}&to=${to}`;
  return (
    <div className="flex items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" className="h-9" disabled={disabled} />}>
          <FileTextIcon /> CSV <ChevronDownIcon className="size-3.5 opacity-60" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {CSV_SHEETS.map((s) => (
            <DropdownMenuItem key={s.sheet} render={<a href={`${base}&format=csv&sheet=${s.sheet}`} download />}>
              {s.label} (.csv)
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button render={<a href={`${base}&format=xlsx`} download />} className="h-9" disabled={disabled}>
        <FileSpreadsheetIcon /> Excel (.xlsx) İndir
      </Button>
    </div>
  );
}

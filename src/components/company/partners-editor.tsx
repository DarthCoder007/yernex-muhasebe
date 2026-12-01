"use client";

import { PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AnimatePresence, motion } from "@/components/motion/motion";
import { Decimal } from "@/lib/money";
import { cn } from "@/lib/utils";

export type PartnerRow = {
  kind: "ORTAK" | "YONETIM_KURULU";
  name: string;
  taxNumber: string;
  sharePercent: string;
  title: string;
};

export const emptyPartner = (kind: PartnerRow["kind"]): PartnerRow => ({ kind, name: "", taxNumber: "", sharePercent: "", title: "" });

/** Tamamen boş satırları atar; formda `partners` gizli alanına JSON olarak yazılır. */
export function cleanPartners(rows: PartnerRow[]) {
  return rows
    .filter((r) => r.name.trim() || r.taxNumber.trim() || r.sharePercent.trim() || r.title.trim())
    .map((r) => ({
      kind: r.kind,
      name: r.name,
      taxNumber: r.taxNumber || undefined,
      sharePercent: r.sharePercent || undefined,
      title: r.title || undefined,
    }));
}

export function shareTotal(rows: PartnerRow[]) {
  return rows
    .filter((r) => r.kind === "ORTAK" && /^\d{1,3}([.,]\d{1,2})?$/.test(r.sharePercent.trim()))
    .reduce((a, r) => a.plus(r.sharePercent.trim().replace(",", ".")), new Decimal(0));
}

/**
 * Ortak (pay oranlı) ve yönetim kurulu listesi. Hata anahtarları sunucu ile aynıdır:
 * `partners.{index}.{alan}` (index = birleşik dizideki sıra).
 */
export function PartnersEditor({
  kind,
  rows,
  onChange,
  errors,
  disabled,
  requireShares,
}: {
  kind: PartnerRow["kind"];
  rows: PartnerRow[];
  onChange: (rows: PartnerRow[]) => void;
  errors: Record<string, string | undefined>;
  disabled?: boolean;
  /** Ortaklık: TCKN + pay zorunlu (etiketlerde gösterilir) */
  requireShares?: boolean;
}) {
  const indexed = rows.map((r, i) => ({ r, i })).filter((x) => x.r.kind === kind);
  const update = (i: number, patch: Partial<PartnerRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const remove = (i: number) => onChange(rows.filter((_, j) => j !== i));
  const isOwner = kind === "ORTAK";
  const total = shareTotal(rows);

  return (
    <div className="space-y-2" data-testid={`partners-${kind}`}>
      <AnimatePresence initial={false}>
        {indexed.map(({ r, i }, n) => {
          const err = (f: string) => errors[`partners.${i}.${f}`];
          return (
            <motion.div
              key={i}
              layout
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, height: 0 }}
              className={cn("grid gap-2 rounded-lg border p-3", isOwner ? "sm:grid-cols-[1fr_10rem_6.5rem_auto]" : "sm:grid-cols-[1fr_10rem_9rem_auto]")}
            >
              <div className="grid gap-1">
                <Input
                  aria-label={`${isOwner ? "Ortak" : "Üye"} ${n + 1} ad soyad / ünvan`}
                  placeholder={isOwner ? "Ad soyad / ünvan" : "Üye adı soyadı"}
                  value={r.name}
                  disabled={disabled}
                  onChange={(e) => update(i, { name: e.target.value })}
                  aria-invalid={!!err("name")}
                />
                {err("name") && <p className="text-xs text-destructive">{err("name")}</p>}
              </div>
              <div className="grid gap-1">
                <Input
                  aria-label={`${isOwner ? "Ortak" : "Üye"} ${n + 1} TCKN/VKN`}
                  placeholder={requireShares ? "TCKN / VKN *" : "TCKN / VKN"}
                  inputMode="numeric"
                  maxLength={11}
                  value={r.taxNumber}
                  disabled={disabled}
                  onChange={(e) => update(i, { taxNumber: e.target.value.replace(/\D/g, "") })}
                  aria-invalid={!!err("taxNumber")}
                  className="font-mono"
                />
                {err("taxNumber") && <p className="text-xs text-destructive">{err("taxNumber")}</p>}
              </div>
              {isOwner ? (
                <div className="grid gap-1">
                  <div className="relative">
                    <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-xs text-muted-foreground">%</span>
                    <Input
                      aria-label={`Ortak ${n + 1} pay oranı`}
                      placeholder={requireShares ? "Pay *" : "Pay"}
                      inputMode="decimal"
                      value={r.sharePercent}
                      disabled={disabled}
                      onChange={(e) => update(i, { sharePercent: e.target.value.replace(/[^\d.,]/g, "") })}
                      aria-invalid={!!err("sharePercent")}
                      className="pl-6 tabular-nums"
                    />
                  </div>
                  {err("sharePercent") && <p className="text-xs text-destructive">{err("sharePercent")}</p>}
                </div>
              ) : (
                <Input
                  aria-label={`Üye ${n + 1} görevi`}
                  placeholder="Görev (ör. Başkan)"
                  value={r.title}
                  disabled={disabled}
                  onChange={(e) => update(i, { title: e.target.value })}
                />
              )}
              <Button type="button" variant="ghost" size="icon" disabled={disabled} onClick={() => remove(i)} aria-label="Satırı sil">
                <Trash2Icon />
              </Button>
            </motion.div>
          );
        })}
      </AnimatePresence>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => onChange([...rows, emptyPartner(kind)])}>
          <PlusIcon /> {isOwner ? "Ortak ekle" : "Yönetim kurulu üyesi ekle"}
        </Button>
        {isOwner && indexed.length > 0 && (
          <span className={cn("text-xs tabular-nums", total.eq(100) ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>
            Pay toplamı: %{total.toFixed(2).replace(".", ",")}
          </span>
        )}
      </div>
      {isOwner && errors.partners && (
        <p className="text-xs text-destructive" role="alert">
          {errors.partners}
        </p>
      )}
    </div>
  );
}

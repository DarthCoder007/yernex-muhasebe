"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangleIcon, ArrowLeftIcon, CheckCircle2Icon, FileSpreadsheetIcon, Loader2Icon, UploadIcon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDateTr } from "@/lib/labels";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";
import { COLUMN_ROLE_LABEL, type ColumnMapping, type ColumnRole } from "@/lib/bank/statement-types";
import type { CommitResult, PreviewRow, StatementPreview } from "@/services/bank-import.service";

type Category = { id: string; name: string };
type RowChoice = { include: boolean; action: string; categoryId: string; vatRate: string };

const MAP_ROLES: ColumnRole[] = ["date", "description", "amount", "debit", "credit", "reference"];
const VAT_ITEMS = ["0", "1", "10", "20"].map((v) => ({ value: v, label: `KDV %${v}` }));

function defaultChoice(r: PreviewRow): RowChoice {
  if (r.status === "DUPLICATE") return { include: false, action: "SKIP", categoryId: "", vatRate: "0" };
  const s = r.suggestions[0];
  if (s) return { include: true, action: `${s.kind}:${s.id}`, categoryId: "", vatRate: "0" };
  if (r.suggestedCategory) return { include: true, action: "NEW", categoryId: r.suggestedCategory.id, vatRate: "0" };
  return { include: false, action: "SKIP", categoryId: "", vatRate: "0" };
}

export function ImportStatementDialog({ account, categories }: { account: { id: string; name: string; currency: CurrencyCode }; categories: Category[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<StatementPreview | null>(null);
  const [choices, setChoices] = useState<RowChoice[]>([]);
  const [mapping, setMapping] = useState<(ColumnMapping & { headerRow: number }) | null>(null);
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState<"preview" | "commit" | null>(null);
  const [result, setResult] = useState<CommitResult | null>(null);

  const reset = () => {
    setFile(null);
    setPreview(null);
    setChoices([]);
    setMapping(null);
    setError(undefined);
    setResult(null);
  };

  async function loadPreview(f: File, map?: ColumnMapping & { headerRow: number }) {
    setLoading("preview");
    setError(undefined);
    try {
      const fd = new FormData();
      fd.set("file", f);
      if (map) fd.set("mapping", JSON.stringify(map));
      const res = await fetch(`/api/v1/accounts/${account.id}/import-statement`, { method: "POST", body: fd });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "Dosya okunamadı.");
        return;
      }
      const p = json.data as StatementPreview;
      setPreview(p);
      setChoices(p.rows.map(defaultChoice));
      setMapping({ headerRow: p.headerRow ?? 0, ...p.mapping });
    } catch {
      setError("Bağlantı hatası.");
    } finally {
      setLoading(null);
    }
  }

  async function commit() {
    if (!preview) return;
    setLoading("commit");
    setError(undefined);
    try {
      const rows = preview.rows.map((r, i) => {
        const c = choices[i];
        const base = { line: r.line, date: r.date, description: r.description, amount: r.amount, reference: r.reference };
        if (!c.include || c.action === "SKIP" || r.status === "DUPLICATE") return { ...base, action: "SKIP" };
        if (c.action === "NEW") return { ...base, action: "NEW_EXPENSE", categoryId: c.categoryId, vatRate: Number(c.vatRate) };
        const [kind, id] = c.action.split(":");
        return { ...base, action: kind === "INVOICE" ? "INVOICE" : "EXPENSE", targetId: id };
      });
      const res = await fetch(`/api/v1/accounts/${account.id}/import-statement`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rows }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "İçe aktarma başarısız.");
        return;
      }
      const r = json.data as CommitResult;
      setResult(r);
      if (r.imported > 0) {
        toast.success(`${r.imported} hareket içe aktarıldı`, r.errors ? { description: `${r.errors} satırda hata var` } : undefined);
        router.refresh();
      }
    } catch {
      setError("Bağlantı hatası.");
    } finally {
      setLoading(null);
    }
  }

  const selected = useMemo(
    () => (preview ? preview.rows.filter((r, i) => r.status === "NEW" && choices[i]?.include && choices[i]?.action !== "SKIP").length : 0),
    [preview, choices],
  );
  const incompleteNew = preview?.rows.some((r, i) => choices[i]?.include && choices[i]?.action === "NEW" && !choices[i]?.categoryId);
  const headerOptions = preview ? (preview.sampleRows[mapping?.headerRow ?? 0] ?? []).map((h, i) => ({ value: String(i), label: `${i + 1}. sütun${h ? ` · ${h.slice(0, 24)}` : ""}` })) : [];

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" className="h-8 w-full" />}>
        <FileSpreadsheetIcon /> Ekstre İçe Aktar
      </DialogTrigger>
      <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Ekstre İçe Aktar · {account.name}</DialogTitle>
          <DialogDescription>
            {preview ? "2/2 · Satırları kontrol edin, eşleştirmeleri onaylayın." : "1/2 · Bankanızın internet şubesinden indirdiğiniz Excel (.xlsx) veya CSV ekstresini yükleyin."}
          </DialogDescription>
        </DialogHeader>

        {error && (
          <p className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" /> {error}
          </p>
        )}

        {result ? (
          <div className="grid gap-3" data-testid="import-result">
            <p className="flex items-center gap-2 text-sm font-medium">
              <CheckCircle2Icon className="size-4 text-emerald-600" />
              {result.imported} içe aktarıldı · {result.duplicates} zaten kayıtlı · {result.skipped} atlandı · {result.errors} hata
            </p>
            {result.results
              .filter((r) => r.status === "ERROR")
              .map((r) => (
                <p key={r.line} className="text-xs text-destructive">
                  Satır {r.line}: {r.message}
                </p>
              ))}
            <DialogFooter>
              <DialogClose render={<Button />}>Kapat</DialogClose>
            </DialogFooter>
          </div>
        ) : !preview ? (
          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) {
                setFile(f);
                void loadPreview(f);
              }
            }}
            className="grid cursor-pointer place-items-center gap-2 rounded-xl border border-dashed px-6 py-14 text-center hover:bg-muted/40"
          >
            {loading === "preview" ? <Loader2Icon className="size-7 animate-spin text-primary" /> : <UploadIcon className="size-7 text-muted-foreground" />}
            <span className="text-sm font-medium">{loading === "preview" ? `${file?.name} okunuyor…` : "Dosya seçin veya sürükleyin"}</span>
            <span className="text-xs text-muted-foreground">Garanti BBVA, Akbank, Enpara, QNB, İş Bankası, Yapı Kredi… · .xlsx / .csv · en fazla 5 MB</span>
            <input
              type="file"
              accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
              className="sr-only"
              aria-label="Ekstre dosyası seç"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setFile(f);
                  void loadPreview(f);
                }
              }}
            />
          </label>
        ) : (
          <div className="grid gap-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge variant="outline">{preview.format}</Badge>
              {preview.bank && <Badge variant="secondary">{preview.bank}</Badge>}
              <span className="text-muted-foreground">
                {preview.counts.total} satır · <span className="text-foreground">{preview.counts.new} yeni</span> · {preview.counts.duplicate} zaten içe aktarılmış ·
                giriş <span className="text-emerald-700 dark:text-emerald-400">{formatMoney(preview.counts.incoming, account.currency)}</span> · çıkış{" "}
                <span className="text-rose-700 dark:text-rose-400">{formatMoney(preview.counts.outgoing, account.currency)}</span>
                {preview.skipped.length > 0 && ` · ${preview.skipped.length} satır atlandı (başlık/toplam/geçersiz)`}
              </span>
            </div>

            {/* Sütun eşleme */}
            {mapping && (
              <details className="rounded-lg border px-3 py-2" open={preview.headerRow === null || preview.rows.length === 0}>
                <summary className="cursor-pointer text-sm font-medium">
                  Sütun eşleme {preview.headerRow === null ? "· başlık satırı bulunamadı, sütunları seçin" : `· başlık ${preview.headerRow + 1}. satırda`}
                </summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-4">
                  <label className="grid gap-1 text-xs">
                    Başlık satırı
                    <input
                      type="number"
                      min={1}
                      max={40}
                      value={mapping.headerRow + 1}
                      onChange={(e) => setMapping({ ...mapping, headerRow: Math.max(0, Number(e.target.value) - 1) })}
                      className="h-9 rounded-md border bg-background px-2 text-sm"
                    />
                  </label>
                  {MAP_ROLES.map((role) => (
                    <label key={role} className="grid gap-1 text-xs">
                      {COLUMN_ROLE_LABEL[role]}
                      <Select
                        items={[{ value: "-", label: "—" }, ...headerOptions]}
                        value={mapping[role] === undefined ? "-" : String(mapping[role])}
                        onValueChange={(v) => {
                          const next = { ...mapping };
                          if (!v || v === "-") delete next[role];
                          else next[role] = Number(v);
                          setMapping(next);
                        }}
                      >
                        <SelectTrigger className="h-9 w-full" aria-label={COLUMN_ROLE_LABEL[role]}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="-">—</SelectItem>
                          {headerOptions.map((o) => (
                            <SelectItem key={o.value} value={o.value}>
                              {o.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </label>
                  ))}
                  <label className="flex items-center gap-2 self-end pb-2 text-xs">
                    <Checkbox checked={!!mapping.invert} onCheckedChange={(c) => setMapping({ ...mapping, invert: c === true })} />
                    İşaretleri ters çevir (kart ekstresi)
                  </label>
                </div>
                <div className="mt-3 flex justify-end">
                  <Button size="sm" variant="outline" disabled={loading !== null || !file} onClick={() => file && void loadPreview(file, mapping)}>
                    {loading === "preview" && <Loader2Icon className="animate-spin" />} Yeniden oku
                  </Button>
                </div>
              </details>
            )}

            {preview.rows.length > 0 && (
              <div className="max-h-[52vh] overflow-auto rounded-lg border" data-testid="import-preview">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-muted text-xs text-muted-foreground">
                    <tr>
                      <th className="w-8 px-2 py-2" />
                      <th className="px-2 py-2 text-left font-medium">Tarih</th>
                      <th className="px-2 py-2 text-left font-medium">Açıklama</th>
                      <th className="px-2 py-2 text-right font-medium">Tutar</th>
                      <th className="px-2 py-2 text-left font-medium">Eşleştirme</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((r, i) => {
                      const c = choices[i];
                      const dup = r.status === "DUPLICATE";
                      const incoming = !r.amount.startsWith("-");
                      const update = (patch: Partial<RowChoice>) => setChoices((cs) => cs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                      const items = [
                        { value: "SKIP", label: "Atla" },
                        ...r.suggestions.map((s) => ({ value: `${s.kind}:${s.id}`, label: `${s.label} · %${s.score}` })),
                        ...(incoming ? [] : [{ value: "NEW", label: "Yeni gider (peşin ödendi)" }]),
                      ];
                      return (
                        <tr key={r.line} className={cn("border-t align-top", dup && "opacity-55")} data-testid="import-row" data-status={r.status}>
                          <td className="px-2 py-2">
                            <Checkbox
                              checked={c.include && !dup}
                              disabled={dup}
                              onCheckedChange={(v) => update({ include: v === true, action: v === true && c.action === "SKIP" ? (items[1]?.value ?? "SKIP") : c.action })}
                              aria-label={`Satır ${r.line} dahil`}
                            />
                          </td>
                          <td className="px-2 py-2 whitespace-nowrap tabular-nums">{formatDateTr(r.date)}</td>
                          <td className="max-w-80 px-2 py-2">
                            <div className="line-clamp-2">{r.description}</div>
                            <div className="mt-0.5 flex flex-wrap gap-1">
                              {r.reference && <span className="font-mono text-[10px] text-muted-foreground">{r.reference}</span>}
                              {dup && <Badge variant="secondary" className="text-[10px]">Zaten içe aktarılmış</Badge>}
                              {!dup && r.similarExisting && (
                                <Badge variant="outline" className="border-amber-500/40 text-[10px] text-amber-700 dark:text-amber-400">
                                  Aynı gün/tutarda kayıt var
                                </Badge>
                              )}
                            </div>
                          </td>
                          <td className={cn("px-2 py-2 text-right whitespace-nowrap tabular-nums font-medium", incoming ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400")}>
                            {formatMoney(r.amount, account.currency)}
                          </td>
                          <td className="px-2 py-2">
                            {dup ? (
                              <span className="text-xs text-muted-foreground">—</span>
                            ) : (
                              <div className="grid gap-1.5">
                                <Select items={items} value={c.action} onValueChange={(v) => v && update({ action: v as string, include: v !== "SKIP" })}>
                                  <SelectTrigger className="h-8 w-64 text-xs" aria-label={`Satır ${r.line} eşleştirme`}>
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {items.map((o) => (
                                      <SelectItem key={o.value} value={o.value}>
                                        {o.label}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                                {c.action === "NEW" && (
                                  <div className="flex gap-1.5">
                                    <Select
                                      items={categories.map((k) => ({ value: k.id, label: k.name }))}
                                      value={c.categoryId || null}
                                      onValueChange={(v) => update({ categoryId: (v as string) ?? "" })}
                                    >
                                      <SelectTrigger className="h-8 w-40 text-xs" aria-label={`Satır ${r.line} kategori`}>
                                        <SelectValue placeholder="Kategori" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {categories.map((k) => (
                                          <SelectItem key={k.id} value={k.id}>
                                            {k.name}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                    <Select items={VAT_ITEMS} value={c.vatRate} onValueChange={(v) => v && update({ vatRate: v as string })}>
                                      <SelectTrigger className="h-8 w-22 text-xs" aria-label={`Satır ${r.line} KDV`}>
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {VAT_ITEMS.map((o) => (
                                          <SelectItem key={o.value} value={o.value}>
                                            {o.label}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                )}
                                {r.suggestions[0] && c.action === `${r.suggestions[0].kind}:${r.suggestions[0].id}` && (
                                  <span className="text-[10px] text-muted-foreground">{r.suggestions[0].reasons.join(" · ")}</span>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              Faturaya bağlanan satırlar tahsilat/ödeme olarak işlenir ve faturanın kalanını düşer. “Yeni gider” satırları peşin ödenmiş gider olarak kaydedilir; belgesi
              olmayan harcamalarda KDV indirilemeyeceği için varsayılan oran %0&apos;dır.
            </p>

            <DialogFooter className="sm:justify-between">
              <Button variant="ghost" onClick={reset} disabled={loading !== null}>
                <ArrowLeftIcon /> Başka dosya
              </Button>
              <Button onClick={() => void commit()} disabled={loading !== null || selected === 0 || !!incompleteNew}>
                {loading === "commit" && <Loader2Icon className="animate-spin" />}
                {selected} hareketi içe aktar
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

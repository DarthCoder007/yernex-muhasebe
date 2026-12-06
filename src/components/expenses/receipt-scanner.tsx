"use client";

import { useRef, useState } from "react";
import { AlertTriangleIcon, CheckCircle2Icon, Loader2Icon, ScanLineIcon, SparklesIcon, XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { confidenceLabel, type ReceiptScanResult } from "@/lib/receipt/receipt-parse";

const MAX_FILE = 5 * 1024 * 1024;
const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

export type ScanOutcome = { result: ReceiptScanResult; supplier: { id: string; name: string } | null };

type Status =
  | { kind: "idle" }
  | { kind: "scanning"; name: string }
  | { kind: "done"; name: string; result: ReceiptScanResult }
  | { kind: "notice"; name: string; message: string }
  | { kind: "error"; message: string };

/**
 * Fiş / fatura tarama alanı: tıkla veya sürükle-bırak. Dosya her durumda gider formuna fiş eki olarak
 * bağlanır (`onFile`); AI Vision açıksa okunan alanlar `onScanned` ile forma aktarılır.
 */
export function ReceiptScanner({
  onFile,
  onScanned,
}: {
  onFile: (file: File | null) => void;
  onScanned: (o: ScanOutcome) => void;
}) {
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function handle(file: File | undefined) {
    if (!file) return;
    if (!ACCEPT.split(",").includes(file.type)) {
      setStatus({ kind: "error", message: "Yalnızca JPG, PNG, WEBP veya PDF yükleyebilirsiniz." });
      return;
    }
    if (file.size > MAX_FILE) {
      setStatus({ kind: "error", message: "Dosya 5 MB'tan büyük olamaz." });
      return;
    }
    onFile(file);
    setStatus({ kind: "scanning", name: file.name });
    try {
      const fd = new FormData();
      fd.set("file", file);
      const res = await fetch("/api/v1/expenses/scan-receipt", { method: "POST", body: fd });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setStatus({ kind: "notice", name: file.name, message: json?.error?.message ?? "Belge okunamadı; alanları elle doldurun." });
        return;
      }
      const data = json.data;
      if (data.status === "OK") {
        onScanned({ result: data.result, supplier: data.supplier });
        setStatus({ kind: "done", name: file.name, result: data.result });
      } else {
        setStatus({ kind: "notice", name: file.name, message: data.message });
      }
    } catch {
      setStatus({ kind: "notice", name: file.name, message: "Bağlantı hatası; fiş eklendi, alanları elle doldurun." });
    }
  }

  const clear = () => {
    onFile(null);
    setStatus({ kind: "idle" });
    if (inputRef.current) inputRef.current.value = "";
  };

  const busy = status.kind === "scanning";
  const fileName = status.kind === "scanning" || status.kind === "done" || status.kind === "notice" ? status.name : null;

  return (
    <div className="grid gap-2" data-testid="receipt-scanner">
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!busy) void handle(e.dataTransfer.files?.[0]);
        }}
        className={cn(
          "relative flex cursor-pointer items-center gap-3 overflow-hidden rounded-xl border border-dashed border-primary/40 bg-primary/5 px-4 py-3 transition-colors hover:bg-primary/10",
          dragging && "border-primary bg-primary/15",
          busy && "pointer-events-none",
        )}
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
          {busy ? <Loader2Icon className="size-5 animate-spin" /> : <ScanLineIcon className="size-5" />}
        </span>
        <span className="grid min-w-0 gap-0.5">
          <span className="flex items-center gap-1.5 text-sm font-medium">
            Fiş / Fatura Tara <span className="inline-flex items-center gap-0.5 rounded-full bg-primary/15 px-1.5 py-px text-[10px] font-semibold text-primary"><SparklesIcon className="size-3" /> AI Vision</span>
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {busy ? `${fileName} okunuyor…` : (fileName ?? "Fotoğraf çekin, seçin veya buraya sürükleyin · JPG, PNG, WEBP, PDF (5 MB)")}
          </span>
        </span>
        {busy && <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 animate-pulse bg-primary" />}
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          aria-label="Fiş veya fatura görseli seç"
          onChange={(e) => void handle(e.target.files?.[0])}
        />
        {fileName && !busy && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              clear();
            }}
            className="ml-auto grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted"
            aria-label="Fişi kaldır"
          >
            <XIcon className="size-4" />
          </button>
        )}
      </label>

      {status.kind === "done" && <ScanSummary result={status.result} />}
      {status.kind === "notice" && (
        <p className="flex items-start gap-1.5 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300" role="status">
          <AlertTriangleIcon className="mt-px size-3.5 shrink-0" /> {status.message}
        </p>
      )}
      {status.kind === "error" && (
        <p className="text-xs text-destructive" role="alert">
          {status.message}
        </p>
      )}
    </div>
  );
}

function ScanSummary({ result }: { result: ReceiptScanResult }) {
  const c = confidenceLabel(result.confidence);
  return (
    <div className="grid gap-1.5 rounded-lg border bg-muted/40 px-3 py-2 text-xs" role="status" data-testid="receipt-scan-summary">
      <p className="flex flex-wrap items-center gap-2">
        <CheckCircle2Icon className="size-3.5 text-emerald-600" />
        <span className="font-medium">Alanlar fişten dolduruldu — kaydetmeden önce kontrol edin.</span>
        <span
          className={cn(
            "rounded-full px-1.5 py-px text-[10px] font-semibold",
            c.tone === "high" && "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
            c.tone === "medium" && "bg-amber-500/15 text-amber-700 dark:text-amber-400",
            c.tone === "low" && "bg-rose-500/15 text-rose-700 dark:text-rose-400",
          )}
        >
          {c.label} · %{Math.round(result.confidence * 100)}
        </span>
      </p>
      {result.isKkegLikely && (
        <p className="text-rose-700 dark:text-rose-400">KKEG olabilir: {result.kkegReason}</p>
      )}
      {result.warnings.map((w) => (
        <p key={w} className="flex items-start gap-1.5 text-amber-800 dark:text-amber-300">
          <AlertTriangleIcon className="mt-px size-3 shrink-0" /> {w}
        </p>
      ))}
    </div>
  );
}

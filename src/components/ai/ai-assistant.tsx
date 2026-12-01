"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRightIcon,
  ArrowUpIcon,
  BanknoteIcon,
  CalendarClockIcon,
  CircleAlertIcon,
  LockIcon,
  PercentIcon,
  ReceiptTextIcon,
  SparklesIcon,
  Trash2Icon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { queuePrefill } from "@/lib/ai/prefill-store";
import type { AiAction, AiCommand, AiResponse } from "@/lib/ai/types";
import { cn } from "@/lib/utils";

// -----------------------------------------------------------------------------
// Durum & kısayol (Ctrl+K / ⌘K)
// -----------------------------------------------------------------------------

type AiContextValue = {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  canWrite: boolean;
};
const AiContext = createContext<AiContextValue | null>(null);

export function useAiAssistant() {
  const ctx = useContext(AiContext);
  if (!ctx) throw new Error("useAiAssistant, AiAssistantProvider içinde kullanılmalıdır.");
  return ctx;
}

export function AiAssistantProvider({
  companyName,
  canWrite,
  children,
}: {
  companyName: string;
  canWrite: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((o) => !o), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <AiContext.Provider value={{ open, setOpen, toggle, canWrite }}>
      {children}
      <AiAssistantSheet open={open} onOpenChange={setOpen} companyName={companyName} canWrite={canWrite} />
    </AiContext.Provider>
  );
}

// -----------------------------------------------------------------------------
// Üst bardaki buton
// -----------------------------------------------------------------------------

export function AiAssistantButton() {
  const { toggle } = useAiAssistant();
  return (
    <Button
      onClick={toggle}
      aria-label="YERNEX AI asistanını aç (Ctrl+K)"
      className="h-10 gap-2 bg-gradient-to-r from-emerald-600 to-teal-700 px-3 text-white shadow-sm shadow-emerald-500/25 transition-[filter,transform] hover:from-emerald-600 hover:to-teal-700 hover:brightness-110 active:scale-[0.98] sm:px-4"
    >
      <SparklesIcon />
      <span className="hidden sm:inline">YERNEX AI</span>
      <kbd className="ml-1 hidden rounded border border-white/25 bg-white/10 px-1.5 font-sans text-[10px] font-medium xl:inline">
        Ctrl K
      </kbd>
    </Button>
  );
}

// -----------------------------------------------------------------------------
// Sağ çekmece
// -----------------------------------------------------------------------------

type Message =
  | { id: string; role: "user"; content: string }
  | { id: string; role: "assistant"; content: string; result?: AiResponse; error?: boolean };

const QUICK_COMMANDS: { icon: React.ComponentType<{ className?: string }>; label: string; command: AiCommand; prompt: string }[] = [
  { icon: PercentIcon, label: "Bu ayki KDV yükümü", command: "VAT", prompt: "Bu ay ödeyeceğim KDV tutarını hesapla ve özetle." },
  { icon: CalendarClockIcon, label: "Vadesi geçen alacaklar", command: "OVERDUE", prompt: "Vadesi geçmiş tahsil edilmemiş faturaları listele." },
  { icon: BanknoteIcon, label: "30 günlük nakit akışı", command: "CASHFLOW", prompt: "Önümüzdeki 30 gün için nakit akışı tahmini çıkar." },
  { icon: ReceiptTextIcon, label: "KKEG özeti", command: "KKEG", prompt: "Bu yılki Kanunen Kabul Edilmeyen Giderlerimi özetle." },
];

const WRITE_EXAMPLES = [
  "Acme'ye 15.000 TL + KDV danışmanlık faturası kes",
  "Ofis kirası 25.000 TL ödedim",
  "Kasadan bankaya 5.000 TL virman",
];

async function askApi(message: string, command?: AiCommand): Promise<AiResponse> {
  const res = await fetch("/api/v1/ai-assistant", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message, command }),
  });
  const json = (await res.json().catch(() => null)) as { data?: AiResponse; error?: { message: string } } | null;
  if (!res.ok || !json?.data) throw new Error(json?.error?.message ?? "YERNEX AI şu anda yanıt veremiyor.");
  return json.data;
}

function AiAssistantSheet({
  open,
  onOpenChange,
  companyName,
  canWrite,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyName: string;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [mode, setMode] = useState<AiResponse["source"] | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, thinking]);

  /** Form aksiyonu: çekmeceyi kapat, ön doldurmayı kuyruğa koy ve hedef sayfaya git. */
  const runAction = (action: AiAction) => {
    onOpenChange(false);
    if (action.kind !== "navigate") queuePrefill(action);
    router.push(action.route);
  };

  const send = async (text: string, command?: AiCommand) => {
    const content = text.trim();
    if (!content || thinking) return;
    setMessages((m) => [...m, { id: crypto.randomUUID(), role: "user", content }]);
    setInput("");
    setThinking(true);
    try {
      const result = await askApi(content, command);
      setMode(result.source);
      setMessages((m) => [...m, { id: crypto.randomUUID(), role: "assistant", content: result.reply, result }]);
      if (result.action?.auto) {
        const action = result.action;
        // Maddeler okunabilsin diye kısa bir an bekleyip formu açar.
        setTimeout(() => runAction(action), 700);
      }
    } catch (err) {
      setMessages((m) => [
        ...m,
        { id: crypto.randomUUID(), role: "assistant", content: err instanceof Error ? err.message : "Bir hata oluştu.", error: true },
      ]);
    } finally {
      setThinking(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md" initialFocus={inputRef}>
        <SheetHeader className="border-b px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-emerald-400 via-emerald-600 to-teal-700 text-white shadow-sm shadow-emerald-600/30">
              <SparklesIcon className="size-4" />
            </span>
            <div className="min-w-0">
              <SheetTitle className="flex items-center gap-2">
                YERNEX AI
                {mode && (
                  <Badge variant="secondary" className="text-[10px]">
                    {mode === "llm" ? "Claude" : "Hızlı mod"}
                  </Badge>
                )}
                {!canWrite && (
                  <Badge variant="outline" className="gap-1 text-[10px]">
                    <LockIcon className="size-2.5" /> Salt okunur
                  </Badge>
                )}
              </SheetTitle>
              <SheetDescription className="truncate text-xs">Finans asistanı · {companyName}</SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-5 py-5" aria-live="polite">
          {messages.length === 0 ? (
            <div className="yx-rise space-y-6">
              <div className="space-y-1">
                <p className="text-sm font-medium">Size nasıl yardımcı olabilirim?</p>
                <p className="text-sm text-muted-foreground">
                  Canlı verilerinizle KDV, alacak ve nakit sorularını yanıtlarım
                  {canWrite ? "; fatura, gider, cari ve virman formlarını sizin için doldururum." : "."}
                </p>
              </div>
              <div className="grid gap-2">
                {QUICK_COMMANDS.map(({ icon: Icon, label, command, prompt }) => (
                  <button
                    key={command}
                    type="button"
                    onClick={() => send(prompt, command)}
                    disabled={thinking}
                    className="group flex items-center gap-3 rounded-xl border bg-card px-3 py-2.5 text-left text-sm transition-all hover:-translate-y-px hover:border-emerald-500/30 hover:bg-emerald-500/5 hover:shadow-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50"
                  >
                    <span className="grid size-7 place-items-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                      <Icon className="size-3.5" />
                    </span>
                    <span className="flex-1 font-medium">{label}</span>
                    <ArrowRightIcon className="size-3.5 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5" />
                  </button>
                ))}
              </div>
              {canWrite && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">Ya da doğal dille yazın:</p>
                  <div className="flex flex-wrap gap-1.5">
                    {WRITE_EXAMPLES.map((ex) => (
                      <button
                        key={ex}
                        type="button"
                        onClick={() => {
                          setInput(ex);
                          inputRef.current?.focus();
                        }}
                        className="rounded-full border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        {ex}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {messages.map((m) => (
                <div key={m.id} className={cn("yx-rise flex", m.role === "user" ? "justify-end" : "justify-start")}>
                  {m.role === "user" ? (
                    <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-primary-foreground">
                      {m.content}
                    </div>
                  ) : (
                    <AssistantBubble message={m} onAction={runAction} />
                  )}
                </div>
              ))}
              {thinking && (
                <div className="flex gap-1 px-1 py-2" aria-label="Yanıt hazırlanıyor">
                  {[0, 150, 300].map((d) => (
                    <span key={d} className="size-1.5 animate-bounce rounded-full bg-emerald-500/60" style={{ animationDelay: `${d}ms` }} />
                  ))}
                </div>
              )}
            </div>
          )}
          <div ref={endRef} />
        </div>

        <div className="border-t p-4">
          {messages.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {QUICK_COMMANDS.map(({ label, command, prompt }) => (
                <button
                  key={command}
                  type="button"
                  disabled={thinking}
                  onClick={() => send(prompt, command)}
                  className="shrink-0 rounded-full border px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
            className="relative"
          >
            <Textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(input);
                }
              }}
              placeholder={canWrite ? "Örn. Acme'ye 10.000 TL + KDV fatura kes…" : "Bir soru sorun…"}
              rows={2}
              maxLength={1000}
              className="max-h-40 min-h-16 resize-none pr-12"
            />
            <Button type="submit" size="icon-sm" className="absolute right-2 bottom-2" disabled={!input.trim() || thinking} aria-label="Gönder">
              <ArrowUpIcon />
            </Button>
          </form>
          <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Enter ile gönder · Shift+Enter yeni satır</span>
            {messages.length > 0 && (
              <button type="button" onClick={() => setMessages([])} className="flex items-center gap-1 hover:text-foreground">
                <Trash2Icon className="size-3" /> Temizle
              </button>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function AssistantBubble({
  message,
  onAction,
}: {
  message: Extract<Message, { role: "assistant" }>;
  onAction: (a: AiAction) => void;
}) {
  const r = message.result;
  const steps = r?.steps.slice(0, 3) ?? [];
  return (
    <div
      className={cn(
        "max-w-[90%] space-y-2.5 rounded-2xl rounded-bl-md px-3.5 py-3 text-sm leading-relaxed",
        message.error ? "bg-destructive/10 text-destructive" : r?.denied ? "bg-amber-500/10" : "bg-muted text-foreground",
      )}
    >
      <p className="flex gap-2">
        {(message.error || r?.denied) && <CircleAlertIcon className="mt-0.5 size-4 shrink-0" />}
        <span>{message.content}</span>
      </p>
      {steps.length > 0 && (
        <ul className="space-y-1 border-t border-foreground/10 pt-2 text-[13px] text-muted-foreground">
          {steps.map((s) => (
            <li key={s} className="flex gap-2">
              <span className="mt-2 size-1 shrink-0 rounded-full bg-emerald-500" aria-hidden />
              <span>{s}</span>
            </li>
          ))}
        </ul>
      )}
      {r?.action && (
        <Button
          size="sm"
          variant={r.action.auto ? "default" : "outline"}
          className="h-8 gap-1.5"
          onClick={() => onAction(r.action!)}
        >
          {r.action.auto ? "Formu aç" : r.action.label}
          <ArrowRightIcon className="size-3.5" />
        </Button>
      )}
    </div>
  );
}

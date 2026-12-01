"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  ArrowUpIcon,
  BanknoteIcon,
  CalendarClockIcon,
  PercentIcon,
  ReceiptTextIcon,
  SparklesIcon,
  Trash2Icon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

// -----------------------------------------------------------------------------
// Durum & kısayol (Ctrl+K / ⌘K)
// -----------------------------------------------------------------------------

type AiContextValue = { open: boolean; setOpen: (open: boolean) => void; toggle: () => void };
const AiContext = createContext<AiContextValue | null>(null);

export function useAiAssistant() {
  const ctx = useContext(AiContext);
  if (!ctx) throw new Error("useAiAssistant, AiAssistantProvider içinde kullanılmalıdır.");
  return ctx;
}

export function AiAssistantProvider({ companyName, children }: { companyName: string; children: React.ReactNode }) {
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
    <AiContext.Provider value={{ open, setOpen, toggle }}>
      {children}
      <AiAssistantSheet open={open} onOpenChange={setOpen} companyName={companyName} />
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
      className="h-10 gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 px-4 text-white shadow-sm shadow-indigo-500/20 hover:from-violet-600/90 hover:to-indigo-600/90"
    >
      <SparklesIcon />
      AI Finans Asistanı
      <kbd className="ml-1 hidden rounded border border-white/25 bg-white/10 px-1.5 font-sans text-[10px] font-medium xl:inline">
        Ctrl K
      </kbd>
    </Button>
  );
}

// -----------------------------------------------------------------------------
// Sağ çekmece
// -----------------------------------------------------------------------------

type Message = { id: string; role: "user" | "assistant"; content: string };

const QUICK_PROMPTS = [
  { icon: PercentIcon, label: "Bu ayki KDV yükümü", prompt: "Bu ay ödeyeceğim KDV tutarını hesapla ve özetle." },
  { icon: CalendarClockIcon, label: "Vadesi geçen alacaklar", prompt: "Vadesi geçmiş tahsil edilmemiş faturaları listele." },
  { icon: BanknoteIcon, label: "30 günlük nakit akışı", prompt: "Önümüzdeki 30 gün için nakit akışı tahmini çıkar." },
  { icon: ReceiptTextIcon, label: "KKEG özeti", prompt: "Bu yılki Kanunen Kabul Edilmeyen Giderlerimi özetle." },
];

function AiAssistantSheet({
  open,
  onOpenChange,
  companyName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyName: string;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, thinking]);

  const send = (text: string) => {
    const content = text.trim();
    if (!content || thinking) return;
    setMessages((m) => [...m, { id: crypto.randomUUID(), role: "user", content }]);
    setInput("");
    setThinking(true);

    // TODO (Adım 6): /api/v1/ai/chat endpoint'ine bağlanacak (streaming).
    setTimeout(() => {
      setMessages((m) => [
        ...m,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content:
            "AI asistan bağlantısı henüz aktif değil (Adım 6'da eklenecek). Bağlandığında bu soruyu şirketinizin fatura, gider ve hesap verileriyle yanıtlayacağım.",
        },
      ]);
      setThinking(false);
    }, 600);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md"
        initialFocus={inputRef}
      >
        <SheetHeader className="border-b px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-violet-600 to-indigo-600 text-white">
              <SparklesIcon className="size-4" />
            </span>
            <div className="min-w-0">
              <SheetTitle className="flex items-center gap-2">
                AI Finans Asistanı
                <Badge variant="secondary" className="text-[10px]">
                  Önizleme
                </Badge>
              </SheetTitle>
              <SheetDescription className="truncate text-xs">{companyName}</SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {messages.length === 0 ? (
            <div className="space-y-5">
              <div className="space-y-1">
                <p className="text-sm font-medium">Size nasıl yardımcı olabilirim?</p>
                <p className="text-sm text-muted-foreground">
                  Faturalarınız, giderleriniz, KDV ve nakit durumunuz hakkında soru sorun.
                </p>
              </div>
              <div className="grid gap-2">
                {QUICK_PROMPTS.map(({ icon: Icon, label, prompt }) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => send(prompt)}
                    className="flex items-center gap-3 rounded-lg border bg-card px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted"
                  >
                    <Icon className="size-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    <span className="font-medium">{label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {messages.map((m) => (
                <div key={m.id} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
                  <div
                    className={cn(
                      "max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
                      m.role === "user"
                        ? "rounded-br-md bg-primary text-primary-foreground"
                        : "rounded-bl-md bg-muted text-foreground",
                    )}
                  >
                    {m.content}
                  </div>
                </div>
              ))}
              {thinking && (
                <div className="flex gap-1 px-1 py-2" aria-label="Yanıt hazırlanıyor">
                  {[0, 150, 300].map((d) => (
                    <span
                      key={d}
                      className="size-1.5 animate-bounce rounded-full bg-muted-foreground/60"
                      style={{ animationDelay: `${d}ms` }}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
          <div ref={endRef} />
        </div>

        <div className="border-t p-4">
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
              placeholder="Bir soru sorun…"
              rows={2}
              className="max-h-40 min-h-16 resize-none pr-12"
            />
            <Button
              type="submit"
              size="icon-sm"
              className="absolute right-2 bottom-2"
              disabled={!input.trim() || thinking}
              aria-label="Gönder"
            >
              <ArrowUpIcon />
            </Button>
          </form>
          <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Enter ile gönder · Shift+Enter yeni satır</span>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="flex items-center gap-1 hover:text-foreground"
              >
                <Trash2Icon className="size-3" /> Temizle
              </button>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

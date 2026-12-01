"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeftRightIcon, FilePlus2Icon, ReceiptIcon, SparklesIcon } from "lucide-react";
import { useAiAssistant } from "@/components/ai/ai-assistant";
import { queuePrefill } from "@/lib/ai/prefill-store";
import { cn } from "@/lib/utils";

const item =
  "group inline-flex h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium text-foreground/80 transition-all duration-200 hover:bg-foreground/[0.06] hover:text-foreground active:scale-[0.97] focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none sm:h-10";

/**
 * Floating Quick-Action Dock — alt ortada cam efektli hızlı aksiyon çubuğu.
 * Yazma aksiyonları İzleyici (VIEWER) rolünde gizlenir; YERNEX AI herkes için açıktır.
 * "Gider Ekle" / "Virman" ilgili sayfaya gider ve dialog'u boş olarak açar.
 */
export function QuickDock() {
  const router = useRouter();
  const pathname = usePathname();
  const { toggle, canWrite } = useAiAssistant();
  // Fatura formunun kendi yapışkan kaydet çubuğu var; dock onu örtmesin.
  if (pathname.startsWith("/satislar/yeni")) return null;

  const openExpense = () => {
    queuePrefill({ kind: "expense", route: "/giderler", prefill: {} });
    router.push("/giderler");
  };
  const openTransfer = () => {
    queuePrefill({ kind: "transfer", route: "/kasa-banka", prefill: {} });
    router.push("/kasa-banka");
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 flex justify-center px-3 print:hidden">
      <nav
        aria-label="Hızlı aksiyonlar"
        className="yx-rise pointer-events-auto flex items-center gap-0.5 rounded-2xl border border-foreground/10 bg-background/70 p-1.5 shadow-[0_12px_40px_-12px_rgba(15,23,42,0.35)] ring-1 ring-white/40 backdrop-blur-md supports-backdrop-filter:bg-background/60 dark:ring-white/5"
      >
        {canWrite && (
          <>
            <Link href="/satislar/yeni" className={item} title="Yeni satış faturası">
              <FilePlus2Icon className="size-4 text-indigo-600 transition-transform group-hover:-translate-y-px dark:text-indigo-400" />
              <span className="hidden sm:inline">Yeni Fatura</span>
              <span className="sr-only sm:hidden">Yeni Fatura</span>
            </Link>
            <button type="button" onClick={openExpense} className={item} title="Gider / fiş ekle">
              <ReceiptIcon className="size-4 text-orange-600 transition-transform group-hover:-translate-y-px dark:text-orange-400" />
              <span className="hidden sm:inline">Gider Ekle</span>
              <span className="sr-only sm:hidden">Gider Ekle</span>
            </button>
            <button type="button" onClick={openTransfer} className={item} title="Hesaplar arası virman">
              <ArrowLeftRightIcon className="size-4 text-emerald-600 transition-transform group-hover:-translate-y-px dark:text-emerald-400" />
              <span className="hidden sm:inline">Virman</span>
              <span className="sr-only sm:hidden">Virman</span>
            </button>
            <span aria-hidden className="mx-1 h-6 w-px bg-foreground/10" />
          </>
        )}
        <button
          type="button"
          onClick={toggle}
          aria-keyshortcuts="Control+K"
          className={cn(
            item,
            "bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-sm shadow-violet-600/30 hover:from-violet-600 hover:to-indigo-600 hover:text-white hover:brightness-110",
          )}
        >
          <SparklesIcon className="size-4" />
          <span>YERNEX AI</span>
          <kbd className="hidden rounded border border-white/25 bg-white/10 px-1.5 font-sans text-[10px] md:inline">Ctrl K</kbd>
        </button>
      </nav>
    </div>
  );
}

import { cn } from "@/lib/utils";

/**
 * Marka sabitleri — tek kaynak. Grafik logo hazır olduğunda `logoSrc`'yi
 * (ör. "/brand/yernex.svg", public/ altında) doldurmak yeterli; tüm ekranlar güncellenir.
 */
export const BRAND = {
  name: "YERNEX",
  byline: "by Shevodesign",
  tagline: "Startup ve KOBİ'ler için akıllı ön muhasebe",
  logoSrc: null as string | null,
} as const;

type Props = {
  className?: string;
  /** Yalnızca monogram (dar alanlar) */
  compact?: boolean;
  /** "by Shevodesign" alt satırı */
  byline?: boolean;
  size?: "sm" | "md" | "lg";
};

const SIZES = {
  sm: { mark: "size-7 text-[13px] rounded-md", word: "text-[13px]", by: "text-[9px]" },
  md: { mark: "size-8 text-sm rounded-lg", word: "text-[15px]", by: "text-[10px]" },
  lg: { mark: "size-10 text-base rounded-xl", word: "text-lg", by: "text-[11px]" },
} as const;

/** YERNEX tipografik logosu: degrade monogram + aralıklı wordmark. */
export function BrandLogo({ className, compact = false, byline = true, size = "md" }: Props) {
  const s = SIZES[size];
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)} aria-label={`${BRAND.name} ${BRAND.byline}`}>
      {BRAND.logoSrc ? (
        // eslint-disable-next-line @next/next/no-img-element -- harici SVG/PNG logo yuvası
        <img src={BRAND.logoSrc} alt="" className={cn("object-contain", s.mark)} />
      ) : (
        <span
          aria-hidden
          className={cn(
            "relative grid shrink-0 place-items-center bg-gradient-to-br from-emerald-400 via-emerald-600 to-teal-700 font-black text-white shadow-sm shadow-emerald-600/30 ring-1 ring-white/20",
            s.mark,
          )}
        >
          Y
          <span className="absolute -right-0.5 -bottom-0.5 size-1.5 rounded-full bg-amber-300 ring-2 ring-current/0" />
        </span>
      )}
      {!compact && (
        <span aria-hidden className="flex flex-col leading-none">
          <span className={cn("font-extrabold tracking-[0.22em]", s.word)}>{BRAND.name}</span>
          {byline && <span className={cn("mt-1 font-medium tracking-wide opacity-60", s.by)}>{BRAND.byline}</span>}
        </span>
      )}
    </span>
  );
}

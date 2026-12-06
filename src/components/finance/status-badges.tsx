import { AlertTriangleIcon, ClockIcon } from "lucide-react";
import { EXPENSE_STATUS_LABEL, INVOICE_STATUS_LABEL } from "@/lib/labels";
import { cn } from "@/lib/utils";

const TONE = {
  neutral: "bg-muted text-muted-foreground ring-border",
  info: "bg-sky-500/10 text-sky-700 ring-sky-500/20 dark:text-sky-300",
  warn: "bg-amber-500/10 text-amber-700 ring-amber-500/25 dark:text-amber-300",
  success: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/20 dark:text-emerald-300",
  danger: "bg-rose-500/10 text-rose-700 ring-rose-500/20 dark:text-rose-300",
} as const;

function Pill({ tone, className, children }: { tone: keyof typeof TONE; className?: string; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-medium whitespace-nowrap ring-1 ring-inset",
        TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const INVOICE_TONE = {
  TASLAK: "neutral",
  ONAYLANDI: "info",
  KISMI_ODENDI: "warn",
  ODENDI: "success",
  IPTAL: "danger",
} as const;

export function InvoiceStatusBadge({ status }: { status: keyof typeof INVOICE_STATUS_LABEL }) {
  return <Pill tone={INVOICE_TONE[status]}>{INVOICE_STATUS_LABEL[status]}</Pill>;
}

const EXPENSE_TONE = { ODENMEDI: "warn", KISMI_ODENDI: "info", ODENDI: "success", IPTAL: "danger" } as const;

export function ExpenseStatusBadge({ status }: { status: keyof typeof EXPENSE_STATUS_LABEL }) {
  return <Pill tone={EXPENSE_TONE[status]}>{EXPENSE_STATUS_LABEL[status]}</Pill>;
}

/** Vade uyarısı: `dueInDays` > 0 gecikmiş, −7..0 yaklaşan. */
export function DueBadge({ dueInDays }: { dueInDays: number | null }) {
  if (dueInDays === null) return null;
  if (dueInDays > 0) {
    return (
      <Pill tone="danger">
        <AlertTriangleIcon className="size-3" /> {dueInDays} gün gecikti
      </Pill>
    );
  }
  if (dueInDays === 0) {
    return (
      <Pill tone="warn">
        <ClockIcon className="size-3" /> Bugün
      </Pill>
    );
  }
  if (dueInDays >= -7) {
    return (
      <Pill tone="warn">
        <ClockIcon className="size-3" /> {-dueInDays} gün kaldı
      </Pill>
    );
  }
  return null;
}

export function KkegBadge() {
  return <Pill tone="danger">KKEG</Pill>;
}

// -----------------------------------------------------------------------------
// V3 · Teklif, proje ve evrak rozetleri
// -----------------------------------------------------------------------------

const PROPOSAL_TONE = { DRAFT: "neutral", SENT: "info", ACCEPTED: "success", REJECTED: "danger", EXPIRED: "warn" } as const;
const PROPOSAL_LABEL = { DRAFT: "Taslak", SENT: "Gönderildi", ACCEPTED: "Kabul edildi", REJECTED: "Reddedildi", EXPIRED: "Süresi doldu" } as const;

export function ProposalStatusBadge({ status }: { status: keyof typeof PROPOSAL_TONE }) {
  return <Pill tone={PROPOSAL_TONE[status]}>{PROPOSAL_LABEL[status]}</Pill>;
}

const PROJECT_TONE = { PLANNING: "neutral", ACTIVE: "info", ON_HOLD: "warn", COMPLETED: "success" } as const;
const PROJECT_LABEL = { PLANNING: "Planlama", ACTIVE: "Devam ediyor", ON_HOLD: "Beklemede", COMPLETED: "Tamamlandı" } as const;

export function ProjectStatusBadge({ status }: { status: keyof typeof PROJECT_TONE }) {
  return <Pill tone={PROJECT_TONE[status]}>{PROJECT_LABEL[status]}</Pill>;
}

/** Evrak bitiş durumu: ikon + metin (yalnız renge dayanmaz). */
export function ExpiryBadge({ state, label }: { state: "NONE" | "VALID" | "EXPIRING" | "EXPIRED"; label: string }) {
  if (state === "NONE") return <Pill tone="neutral">Süresiz</Pill>;
  if (state === "VALID") return <Pill tone="success">{label}</Pill>;
  return (
    <Pill tone={state === "EXPIRED" ? "danger" : "warn"}>
      {state === "EXPIRED" ? <AlertTriangleIcon className="size-3" /> : <ClockIcon className="size-3" />}
      {label}
    </Pill>
  );
}

// -----------------------------------------------------------------------------
// V3 Faz 2 · İzin ve hedef rozetleri
// -----------------------------------------------------------------------------

const LEAVE_TONE = { APPROVED: "success", PENDING: "warn", REJECTED: "danger" } as const;
const LEAVE_LABEL = { APPROVED: "Onaylandı", PENDING: "Bekliyor", REJECTED: "Reddedildi" } as const;

export function LeaveStatusBadge({ status }: { status: keyof typeof LEAVE_TONE }) {
  return <Pill tone={LEAVE_TONE[status]}>{LEAVE_LABEL[status]}</Pill>;
}

const GOAL_TONE = { ACHIEVED: "success", ON_TRACK: "info", BEHIND: "warn", NOT_STARTED: "neutral", MISSED: "danger" } as const;

export function GoalStateBadge({ state, label }: { state: keyof typeof GOAL_TONE; label: string }) {
  return <Pill tone={GOAL_TONE[state]}>{label}</Pill>;
}

/** Personel durumu: izinde / pasif / aktif */
export function EmployeeStateBadge({ isActive, onLeave }: { isActive: boolean; onLeave: boolean }) {
  if (!isActive) return <Pill tone="neutral">Ayrıldı</Pill>;
  if (onLeave) return <Pill tone="warn">İzinde</Pill>;
  return <Pill tone="success">Aktif</Pill>;
}

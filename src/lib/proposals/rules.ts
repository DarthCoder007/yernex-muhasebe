/**
 * V3 · CRM teklif kuralları (saf fonksiyonlar — istemci ve sunucuda kullanılabilir).
 * Durumlar: DRAFT → SENT → ACCEPTED / REJECTED; geçerlilik tarihi geçen açık teklif EXPIRED sayılır.
 */
import { Decimal } from "@/lib/money";

export const PROPOSAL_STATUSES = ["DRAFT", "SENT", "ACCEPTED", "REJECTED", "EXPIRED"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export const PROPOSAL_STATUS_LABEL: Record<ProposalStatus, string> = {
  DRAFT: "Taslak",
  SENT: "Gönderildi",
  ACCEPTED: "Kabul edildi",
  REJECTED: "Reddedildi",
  EXPIRED: "Süresi doldu",
};

/** Açık (taslak / gönderilmiş) teklif geçerlilik tarihini geçtiyse EXPIRED görünür. Tarihler YYYY-MM-DD. */
export function effectiveProposalStatus(status: ProposalStatus, validUntil: string, today: string): ProposalStatus {
  if ((status === "DRAFT" || status === "SENT") && validUntil < today) return "EXPIRED";
  return status;
}

/** Kullanıcının elle yapabileceği durum geçişleri. */
export const PROPOSAL_TRANSITIONS: Record<ProposalStatus, ProposalStatus[]> = {
  DRAFT: ["SENT", "ACCEPTED", "REJECTED"],
  SENT: ["ACCEPTED", "REJECTED"],
  ACCEPTED: ["REJECTED"],
  REJECTED: ["SENT"],
  EXPIRED: ["REJECTED"],
};

/**
 * Durum değişikliği izinli mi? İzinliyse null, değilse kullanıcıya gösterilecek Türkçe gerekçe.
 * `current` etkin durumdur (süresi dolmuşsa EXPIRED).
 */
export function transitionError(current: ProposalStatus, next: ProposalStatus, converted: boolean): string | null {
  if (converted) return "Faturaya dönüştürülmüş teklifin durumu değiştirilemez.";
  if (current === next) return `Teklif zaten "${PROPOSAL_STATUS_LABEL[next]}" durumunda.`;
  if (current === "EXPIRED" && next === "ACCEPTED") return "Teklifin geçerlilik süresi dolmuş; yeni bir teklif hazırlayın.";
  if (!PROPOSAL_TRANSITIONS[current].includes(next)) {
    return `"${PROPOSAL_STATUS_LABEL[current]}" durumundaki teklif "${PROPOSAL_STATUS_LABEL[next]}" yapılamaz.`;
  }
  return null;
}

/** Faturaya dönüştürülebilir mi? İzinliyse null, değilse gerekçe. */
export function conversionError(p: { status: ProposalStatus; converted: boolean }): string | null {
  if (p.converted) return "Bu teklif zaten faturaya dönüştürüldü.";
  if (p.status !== "ACCEPTED") return "Yalnızca kabul edilen teklifler faturaya dönüştürülebilir.";
  return null;
}

/** Şirket + yıl bazında sıralı teklif numarası: TKL-2026-0001. */
export function formatProposalNo(year: number | string, seq: number) {
  return `TKL-${year}-${String(seq).padStart(4, "0")}`;
}

/** Yılın en büyük numarasından sonrakini üretir (boşsa 1). */
export function nextProposalNo(year: number | string, existing: (string | null | undefined)[]) {
  const prefix = `TKL-${year}-`;
  const max = existing.reduce((m, no) => {
    if (!no?.startsWith(prefix)) return m;
    const n = Number(no.slice(prefix.length));
    return Number.isInteger(n) && n > m ? n : m;
  }, 0);
  return formatProposalNo(year, max + 1);
}

export type FunnelRow = { status: ProposalStatus; validUntil: string; grandTotalTry: Decimal.Value; converted: boolean };

export type ProposalFunnel = {
  total: number;
  openCount: number;
  /** Açık (taslak + gönderilmiş, süresi dolmamış) tekliflerin TL toplamı */
  openTotalTry: string;
  acceptedCount: number;
  acceptedTotalTry: string;
  rejectedCount: number;
  expiredCount: number;
  convertedCount: number;
  /** Kazanma oranı % = kabul / (kabul + ret + süresi dolan); karar verilen teklif yoksa null */
  winRate: number | null;
};

export function proposalFunnel(rows: FunnelRow[], today: string): ProposalFunnel {
  let open = new Decimal(0);
  let accepted = new Decimal(0);
  const c = { open: 0, accepted: 0, rejected: 0, expired: 0, converted: 0 };
  for (const r of rows) {
    const s = effectiveProposalStatus(r.status, r.validUntil, today);
    if (r.converted) c.converted++;
    if (s === "DRAFT" || s === "SENT") {
      c.open++;
      open = open.plus(r.grandTotalTry);
    } else if (s === "ACCEPTED") {
      c.accepted++;
      accepted = accepted.plus(r.grandTotalTry);
    } else if (s === "REJECTED") c.rejected++;
    else c.expired++;
  }
  const decided = c.accepted + c.rejected + c.expired;
  return {
    total: rows.length,
    openCount: c.open,
    openTotalTry: open.toFixed(2),
    acceptedCount: c.accepted,
    acceptedTotalTry: accepted.toFixed(2),
    rejectedCount: c.rejected,
    expiredCount: c.expired,
    convertedCount: c.converted,
    winRate: decided ? Math.round((c.accepted / decided) * 1000) / 10 : null,
  };
}

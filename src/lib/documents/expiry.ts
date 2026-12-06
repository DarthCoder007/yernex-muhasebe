/**
 * V3 · Evrak & sözleşme kasası: kategori etiketleri ve bitiş tarihi kuralları (saf fonksiyonlar).
 */
export const DOCUMENT_CATEGORIES = [
  "KURULUS_EVRAKI",
  "VERGI_LEVHASI",
  "IMZA_SIRKULERI",
  "MUSTERI_SOZLESMESI",
  "KIRA_KONTRATI",
  "DIGER",
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const DOCUMENT_CATEGORY_LABEL: Record<DocumentCategory, string> = {
  KURULUS_EVRAKI: "Kuruluş evrakı",
  VERGI_LEVHASI: "Vergi levhası",
  IMZA_SIRKULERI: "İmza sirküleri",
  MUSTERI_SOZLESMESI: "Müşteri sözleşmesi",
  KIRA_KONTRATI: "Kira kontratı",
  DIGER: "Diğer",
};

/** Bu kadar gün içinde bitecek evrak "yaklaşıyor" sayılır ve bildirim zilinde / AI bağlamında görünür. */
export const EXPIRY_WINDOW_DAYS = 30;
/** Süresi dolmuş evrak bu kadar gün daha bildirimde kalır (sonra yalnız listede kırmızı görünür). */
export const EXPIRED_NOTICE_DAYS = 30;

/** b − a (gün). Tarihler YYYY-MM-DD. */
export function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export type ExpiryState = "NONE" | "VALID" | "EXPIRING" | "EXPIRED";

/** Bitiş günü dahil geçerlidir: bugün biten evrak "0 gün kaldı" (EXPIRING), dünkü EXPIRED. */
export function documentExpiry(expiryDate: string | null, today: string): { state: ExpiryState; daysLeft: number | null } {
  if (!expiryDate) return { state: "NONE", daysLeft: null };
  const daysLeft = daysBetween(today, expiryDate);
  if (daysLeft < 0) return { state: "EXPIRED", daysLeft };
  if (daysLeft <= EXPIRY_WINDOW_DAYS) return { state: "EXPIRING", daysLeft };
  return { state: "VALID", daysLeft };
}

/** Bildirim zilinde gösterilmeli mi? Yaklaşan (≤30 gün) veya son 30 günde süresi dolmuş evrak. */
export function needsExpiryNotice(daysLeft: number | null) {
  return daysLeft !== null && daysLeft <= EXPIRY_WINDOW_DAYS && daysLeft >= -EXPIRED_NOTICE_DAYS;
}

export function expiryLabel(daysLeft: number | null) {
  if (daysLeft === null) return "Süresiz";
  if (daysLeft < 0) return `${-daysLeft} gün önce doldu`;
  if (daysLeft === 0) return "Bugün doluyor";
  return `${daysLeft} gün kaldı`;
}

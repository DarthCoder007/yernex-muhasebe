/** Enum → Türkçe etiketler (istemci + sunucu ortak). */

export const CONTACT_TYPE_LABEL = {
  MUSTERI: "Müşteri",
  TEDARIKCI: "Tedarikçi",
  HER_IKISI: "Müşteri & Tedarikçi",
} as const;

export const ACCOUNT_TYPE_LABEL = {
  KASA: "Kasa",
  BANKA: "Banka",
  KREDI_KARTI: "Kredi Kartı",
  POS: "POS",
} as const;

export const ACCOUNT_TYPE_PLURAL = {
  KASA: "Kasalar",
  BANKA: "Banka Hesapları",
  KREDI_KARTI: "Şirket Kredi Kartları",
  POS: "POS Hesapları",
} as const;

export const TRANSACTION_TYPE_LABEL = {
  TAHSILAT: "Tahsilat",
  ODEME: "Ödeme",
  VIRMAN: "Virman",
} as const;

export const STATEMENT_KIND_LABEL = {
  SATIS_FATURASI: "Satış Faturası",
  ALIS_FATURASI: "Alış Faturası",
  GIDER: "Gider",
  TAHSILAT: "Tahsilat",
  ODEME: "Ödeme",
} as const;

export const INVOICE_TYPE_LABEL = {
  E_FATURA: "e-Fatura",
  E_ARSIV: "e-Arşiv",
  IHRACAT: "İhracat",
  PROFORMA: "Proforma",
} as const;

export const INVOICE_DOC_TITLE = {
  E_FATURA: "e-FATURA",
  E_ARSIV: "e-ARŞİV FATURA",
  IHRACAT: "İHRACAT FATURASI",
  PROFORMA: "PROFORMA FATURA",
} as const;

export const INVOICE_STATUS_LABEL = {
  TASLAK: "Taslak",
  ONAYLANDI: "Onaylandı",
  KISMI_ODENDI: "Kısmi Ödendi",
  ODENDI: "Ödendi",
  IPTAL: "İptal",
} as const;

export const EXPENSE_STATUS_LABEL = {
  ODENMEDI: "Ödenmedi",
  KISMI_ODENDI: "Kısmi Ödendi",
  ODENDI: "Ödendi",
  IPTAL: "İptal",
} as const;

/** "2026-12-01" → "01.12.2026" */
export function formatDateTr(isoDate: string) {
  const [y, m, d] = isoDate.slice(0, 10).split("-");
  return `${d}.${m}.${y}`;
}

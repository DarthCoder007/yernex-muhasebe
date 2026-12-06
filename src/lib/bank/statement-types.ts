/** Banka ekstresi sütun rolleri — istemci ve sunucu ortak (Node modülü içermez). */
export const COLUMN_ROLES = ["date", "description", "amount", "debit", "credit", "balance", "reference"] as const;
export type ColumnRole = (typeof COLUMN_ROLES)[number];
export type ColumnMapping = Partial<Record<ColumnRole, number>> & { invert?: boolean };

export const COLUMN_ROLE_LABEL: Record<ColumnRole, string> = {
  date: "Tarih",
  description: "Açıklama",
  amount: "Tutar (±)",
  debit: "Borç (çıkış)",
  credit: "Alacak (giriş)",
  balance: "Bakiye",
  reference: "Referans / Dekont No",
};

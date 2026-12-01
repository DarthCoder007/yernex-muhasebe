/**
 * Raporlama hesapları — saf fonksiyonlar (DB yok; istemci + sunucu + birim testleri).
 * Tüm tutarlar TL karşılığı, decimal.js ile; dışarıya "1234.56" string olarak verilir.
 */
import { Decimal, round2 } from "./money";

const ZERO = new Decimal(0);
const sum = (xs: Decimal.Value[]) => xs.reduce<Decimal>((a, b) => a.plus(b), ZERO);

// -----------------------------------------------------------------------------
// Tarih / dönem yardımcıları ("YYYY-MM-DD", takvim günü — saat dilimi bağımsız)
// -----------------------------------------------------------------------------

/** "2026-12" → n ay öncesi/sonrası ("2026-09" vb.) */
export function addMonths(monthKey: string, n: number) {
  const [y, m] = monthKey.split("-").map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

export function monthEnd(monthKey: string) {
  const [y, m] = monthKey.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${monthKey}-${String(last).padStart(2, "0")}`;
}

/** Bugünden geriye `count` ay (bugünün ayı dahil), eskiden yeniye. */
export function lastMonths(today: string, count: number) {
  const current = today.slice(0, 7);
  return Array.from({ length: count }, (_, i) => addMonths(current, i - count + 1));
}

const MONTHS_TR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const MONTHS_TR_LONG = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

/** "2026-11" → "Kas 2026" (kısa) / "Kasım 2026" (uzun) */
export function monthLabel(monthKey: string, long = false) {
  const [y, m] = monthKey.split("-").map(Number);
  return `${(long ? MONTHS_TR_LONG : MONTHS_TR)[m - 1]} ${y}`;
}

export const PERIOD_PRESETS = [
  { value: "bu-ay", label: "Bu Ay" },
  { value: "gecen-ay", label: "Geçen Ay" },
  { value: "bu-ceyrek", label: "Bu Çeyrek" },
  { value: "bu-yil", label: "Bu Yıl" },
] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number]["value"];

/** Hızlı dönem seçimi → { from, to } (tam takvim dönemleri). */
export function periodForPreset(preset: PeriodPreset, today: string): { from: string; to: string } {
  const month = today.slice(0, 7);
  const year = today.slice(0, 4);
  switch (preset) {
    case "bu-ay":
      return { from: `${month}-01`, to: monthEnd(month) };
    case "gecen-ay": {
      const prev = addMonths(month, -1);
      return { from: `${prev}-01`, to: monthEnd(prev) };
    }
    case "bu-ceyrek": {
      const m = Number(today.slice(5, 7));
      const qStart = `${year}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, "0")}`;
      return { from: `${qStart}-01`, to: monthEnd(addMonths(qStart, 2)) };
    }
    case "bu-yil":
      return { from: `${year}-01-01`, to: `${year}-12-31` };
  }
}

/** Seçili aralık bir ön ayarla birebir eşleşiyorsa onu döndürür (buton vurgusu için). */
export function matchPreset(from: string, to: string, today: string): PeriodPreset | null {
  for (const p of PERIOD_PRESETS) {
    const r = periodForPreset(p.value, today);
    if (r.from === from && r.to === to) return p.value;
  }
  return null;
}

// -----------------------------------------------------------------------------
// Burn rate & runway
// -----------------------------------------------------------------------------

export type MonthFlow = { month: string; income: Decimal.Value; expense: Decimal.Value };

export type BurnRunway = {
  months: string[];
  avgIncome: string;
  avgExpense: string;
  /** Aylık ortalama (Gider − Gelir). ≤ 0 ise şirket nakit üretiyor. */
  monthlyNetBurn: string;
  sustainable: boolean;
  /** Kalan ay (1 ondalık). Sürdürülebilirse null. Net nakit ≤ 0 ve yakım varsa 0. */
  runwayMonths: string | null;
};

export function computeBurnRunway(netCashTry: Decimal.Value, flows: MonthFlow[]): BurnRunway {
  const n = Math.max(flows.length, 1);
  const avgIncome = round2(sum(flows.map((f) => f.income)).div(n));
  const avgExpense = round2(sum(flows.map((f) => f.expense)).div(n));
  const burn = avgExpense.minus(avgIncome);
  const sustainable = burn.lte(0);
  let runwayMonths: string | null = null;
  if (!sustainable) {
    const cash = new Decimal(netCashTry);
    runwayMonths = cash.lte(0) ? "0.0" : cash.div(burn).toDecimalPlaces(1, Decimal.ROUND_DOWN).toFixed(1);
  }
  return {
    months: flows.map((f) => f.month),
    avgIncome: avgIncome.toFixed(2),
    avgExpense: avgExpense.toFixed(2),
    monthlyNetBurn: burn.toFixed(2),
    sustainable,
    runwayMonths,
  };
}

// -----------------------------------------------------------------------------
// KDV pozisyonu
// -----------------------------------------------------------------------------

export type VatPosition = {
  /** Satıcıya kalan hesaplanan KDV (tevkifat düşülmüş). */
  outputVat: string;
  /** İndirilecek KDV (alış faturaları + KKEG olmayan giderler). */
  inputVat: string;
  kind: "ODENECEK" | "DEVREDEN";
  /** Her zaman pozitif tutar; yönü `kind` belirtir. */
  amount: string;
};

export function computeVatPosition(outputVat: Decimal.Value, inputVat: Decimal.Value): VatPosition {
  const diff = new Decimal(outputVat).minus(inputVat);
  return {
    outputVat: new Decimal(outputVat).toFixed(2),
    inputVat: new Decimal(inputVat).toFixed(2),
    kind: diff.gte(0) ? "ODENECEK" : "DEVREDEN",
    amount: diff.abs().toFixed(2),
  };
}

// -----------------------------------------------------------------------------
// Mali müşavir raporu satırları ve icmal
// -----------------------------------------------------------------------------

/** Belge içindeki bir KDV oranının TL karşılığı dökümü. */
export type VatLine = { rate: number; baseTry: string; vatTry: string; tevkifatTry: string };

export type SalesRow = {
  id: string;
  invoiceNumber: string | null;
  ettn: string | null;
  issueDate: string;
  type: string;
  contactName: string;
  taxNumber: string | null;
  currency: string;
  exchangeRate: string;
  /** Belge para biriminde */
  net: string;
  vat: string;
  tevkifat: string;
  stopaj: string;
  grandTotal: string;
  payableTotal: string;
  vatRates: string;
  /** TL karşılıkları */
  netTry: string;
  vatTry: string;
  tevkifatTry: string;
  stopajTry: string;
  grandTotalTry: string;
  vatLines: VatLine[];
};

export type PurchaseRow = {
  id: string;
  kind: "ALIS_FATURASI" | "GIDER";
  date: string;
  documentNumber: string | null;
  category: string;
  contactName: string | null;
  taxNumber: string | null;
  description: string | null;
  currency: string;
  exchangeRate: string;
  net: string;
  vat: string;
  stopaj: string;
  total: string;
  vatRates: string;
  isKkeg: boolean;
  netTry: string;
  vatTry: string;
  /** KKEG ise 0 — KKEG'e ait KDV indirilemez (KDVK 30/d). */
  deductibleVatTry: string;
  tevkifatTry: string;
  stopajTry: string;
  totalTry: string;
  vatLines: VatLine[];
};

export type ReportSummary = {
  sales: {
    count: number;
    netTry: string;
    outputVatTry: string;
    /** Alıcıların 2 No'lu KDV ile beyan edeceği kısım */
    tevkifatTry: string;
    /** Satıcıya kalan hesaplanan KDV */
    sellerVatTry: string;
    /** Müşterilerin kestiği stopaj (geçici vergi/yıllık beyanda mahsup) */
    stopajTry: string;
    grandTotalTry: string;
    byRate: { rate: number; baseTry: string; vatTry: string; tevkifatTry: string }[];
  };
  purchases: {
    invoiceCount: number;
    expenseCount: number;
    netTry: string;
    inputVatInvoicesTry: string;
    inputVatExpensesTry: string;
    deductibleVatTry: string;
    /** KKEG giderlerin KDV'si (indirilemez) */
    nonDeductibleVatTry: string;
    /** Alıcı sıfatıyla 2 No'lu KDV ile beyan edilecek tevkifat */
    tevkifatTry: string;
    /** Muhtasar ile beyan edilecek stopaj */
    stopajTry: string;
    totalTry: string;
    byRate: { rate: number; baseTry: string; deductibleVatTry: string }[];
  };
  vat: VatPosition;
  kkeg: {
    count: number;
    netTry: string;
    vatTry: string;
    totalTry: string;
    byCategory: { category: string; count: number; netTry: string; vatTry: string; totalTry: string }[];
  };
};

const fx = (d: Decimal) => d.toFixed(2);

export function summarizeReport(sales: SalesRow[], purchases: PurchaseRow[]): ReportSummary {
  const salesByRate = new Map<number, { base: Decimal; vat: Decimal; tev: Decimal }>();
  for (const r of sales) {
    for (const l of r.vatLines) {
      const acc = salesByRate.get(l.rate) ?? { base: ZERO, vat: ZERO, tev: ZERO };
      salesByRate.set(l.rate, { base: acc.base.plus(l.baseTry), vat: acc.vat.plus(l.vatTry), tev: acc.tev.plus(l.tevkifatTry) });
    }
  }
  const outputVat = sum(sales.map((r) => r.vatTry));
  const salesTevkifat = sum(sales.map((r) => r.tevkifatTry));
  const sellerVat = outputVat.minus(salesTevkifat);

  const invoices = purchases.filter((r) => r.kind === "ALIS_FATURASI");
  const expenses = purchases.filter((r) => r.kind === "GIDER");
  const inputVatInvoices = sum(invoices.map((r) => r.deductibleVatTry));
  const inputVatExpenses = sum(expenses.map((r) => r.deductibleVatTry));
  const deductible = inputVatInvoices.plus(inputVatExpenses);

  const purchaseByRate = new Map<number, { base: Decimal; vat: Decimal }>();
  for (const r of purchases) {
    if (r.isKkeg) continue;
    for (const l of r.vatLines) {
      const acc = purchaseByRate.get(l.rate) ?? { base: ZERO, vat: ZERO };
      purchaseByRate.set(l.rate, { base: acc.base.plus(l.baseTry), vat: acc.vat.plus(l.vatTry) });
    }
  }

  const kkegRows = purchases.filter((r) => r.isKkeg);
  const kkegByCat = new Map<string, { count: number; net: Decimal; vat: Decimal; total: Decimal }>();
  for (const r of kkegRows) {
    const acc = kkegByCat.get(r.category) ?? { count: 0, net: ZERO, vat: ZERO, total: ZERO };
    kkegByCat.set(r.category, { count: acc.count + 1, net: acc.net.plus(r.netTry), vat: acc.vat.plus(r.vatTry), total: acc.total.plus(r.totalTry) });
  }

  return {
    sales: {
      count: sales.length,
      netTry: fx(sum(sales.map((r) => r.netTry))),
      outputVatTry: fx(outputVat),
      tevkifatTry: fx(salesTevkifat),
      sellerVatTry: fx(sellerVat),
      stopajTry: fx(sum(sales.map((r) => r.stopajTry))),
      grandTotalTry: fx(sum(sales.map((r) => r.grandTotalTry))),
      byRate: [...salesByRate.entries()]
        .sort(([a], [b]) => b - a)
        .map(([rate, v]) => ({ rate, baseTry: fx(v.base), vatTry: fx(v.vat), tevkifatTry: fx(v.tev) })),
    },
    purchases: {
      invoiceCount: invoices.length,
      expenseCount: expenses.length,
      netTry: fx(sum(purchases.map((r) => r.netTry))),
      inputVatInvoicesTry: fx(inputVatInvoices),
      inputVatExpensesTry: fx(inputVatExpenses),
      deductibleVatTry: fx(deductible),
      nonDeductibleVatTry: fx(sum(kkegRows.map((r) => r.vatTry))),
      tevkifatTry: fx(sum(invoices.map((r) => r.tevkifatTry))),
      stopajTry: fx(sum(purchases.map((r) => r.stopajTry))),
      totalTry: fx(sum(purchases.map((r) => r.totalTry))),
      byRate: [...purchaseByRate.entries()]
        .sort(([a], [b]) => b - a)
        .map(([rate, v]) => ({ rate, baseTry: fx(v.base), deductibleVatTry: fx(v.vat) })),
    },
    vat: computeVatPosition(sellerVat, deductible),
    kkeg: {
      count: kkegRows.length,
      netTry: fx(sum(kkegRows.map((r) => r.netTry))),
      vatTry: fx(sum(kkegRows.map((r) => r.vatTry))),
      totalTry: fx(sum(kkegRows.map((r) => r.totalTry))),
      byCategory: [...kkegByCat.entries()]
        .sort(([a], [b]) => a.localeCompare(b, "tr"))
        .map(([category, v]) => ({ category, count: v.count, netTry: fx(v.net), vatTry: fx(v.vat), totalTry: fx(v.total) })),
    },
  };
}

/** Belge tutarını kurla TL'ye çevirir (2 hane, ROUND_HALF_UP). */
export function toTry(amount: Decimal.Value, rate: Decimal.Value) {
  return round2(new Decimal(amount).mul(rate));
}

/** KDV oranlarını "%10, %20" biçiminde listeler. */
export function formatVatRates(rates: number[]) {
  return [...new Set(rates)].sort((a, b) => a - b).map((r) => `%${r}`).join(", ");
}

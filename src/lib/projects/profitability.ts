/**
 * V3 · Proje / iş kârlılığı (saf fonksiyonlar).
 * Gelir: projeye bağlı satış faturalarının KDV hariç matrahı (TL karşılığı).
 * Maliyet: bağlı alış faturalarının matrahı + bağlı giderlerin net tutarı (TL; KKEG dahil — gerçek maliyettir).
 * Taslak, iptal ve proforma faturalar ile iptal giderler hesaba katılmaz.
 */
import { Decimal, round2 } from "@/lib/money";

export const PROJECT_STATUSES = ["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  PLANNING: "Planlama",
  ACTIVE: "Devam ediyor",
  ON_HOLD: "Beklemede",
  COMPLETED: "Tamamlandı",
};

type InvoiceLike = {
  direction: "SATIS" | "ALIS";
  status: string;
  type: string;
  subtotal: Decimal.Value;
  discountTotal: Decimal.Value;
  exchangeRate: Decimal.Value;
};
type ExpenseLike = { status: string; netAmount: Decimal.Value; exchangeRate: Decimal.Value };

/** Faturanın kârlılığa girip girmediği: onaylanmış (veya ödenmiş) ve proforma olmayan. */
export function countsForProfit(inv: Pick<InvoiceLike, "status" | "type">) {
  return inv.type !== "PROFORMA" && inv.status !== "TASLAK" && inv.status !== "IPTAL";
}

/** KDV hariç matrahın TL karşılığı. */
export function invoiceNetTry(inv: InvoiceLike) {
  return round2(new Decimal(inv.subtotal).minus(inv.discountTotal).mul(inv.exchangeRate));
}

export function expenseNetTry(e: Pick<ExpenseLike, "netAmount" | "exchangeRate">) {
  return round2(new Decimal(e.netAmount).mul(e.exchangeRate));
}

export type ProjectFigures = {
  revenueTry: string;
  invoiceCostTry: string;
  expenseCostTry: string;
  costTry: string;
  profitTry: string;
  /** Kâr marjı % = kâr / gelir × 100 (1 ondalık); gelir yoksa null */
  marginPct: number | null;
  /** Bütçe (TL karşılığı) varsa maliyetin bütçeye oranı % */
  budgetTry: string | null;
  budgetUsedPct: number | null;
  overBudget: boolean;
  /** Hesaba girmeyen taslak faturalar (bilgi) */
  draftInvoiceCount: number;
};

export function projectFigures(input: { invoices: InvoiceLike[]; expenses: ExpenseLike[]; budgetTry?: Decimal.Value | null }): ProjectFigures {
  let revenue = new Decimal(0);
  let invoiceCost = new Decimal(0);
  let expenseCost = new Decimal(0);
  let drafts = 0;
  for (const inv of input.invoices) {
    if (!countsForProfit(inv)) {
      if (inv.status === "TASLAK" && inv.type !== "PROFORMA") drafts++;
      continue;
    }
    const net = invoiceNetTry(inv);
    if (inv.direction === "SATIS") revenue = revenue.plus(net);
    else invoiceCost = invoiceCost.plus(net);
  }
  for (const e of input.expenses) {
    if (e.status === "IPTAL") continue;
    expenseCost = expenseCost.plus(expenseNetTry(e));
  }
  const cost = invoiceCost.plus(expenseCost);
  const profit = revenue.minus(cost);
  const budget = input.budgetTry === null || input.budgetTry === undefined ? null : new Decimal(input.budgetTry);
  const pct = (a: Decimal, b: Decimal) => Math.round(a.div(b).mul(1000).toNumber()) / 10;
  return {
    revenueTry: revenue.toFixed(2),
    invoiceCostTry: invoiceCost.toFixed(2),
    expenseCostTry: expenseCost.toFixed(2),
    costTry: cost.toFixed(2),
    profitTry: profit.toFixed(2),
    marginPct: revenue.gt(0) ? pct(profit, revenue) : null,
    budgetTry: budget ? budget.toFixed(2) : null,
    budgetUsedPct: budget && budget.gt(0) ? pct(cost, budget) : null,
    overBudget: !!budget && budget.gt(0) && cost.gt(budget),
    draftInvoiceCount: drafts,
  };
}

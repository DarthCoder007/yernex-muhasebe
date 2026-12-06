/**
 * Raporlama ve finansal analiz.
 *
 * Esaslar:
 *  - Gelir/gider tahakkuk esaslıdır ve KDV hariç (matrah) tutarlarla hesaplanır:
 *      Gelir = onaylı satış faturaları (ONAYLANDI/KISMI_ODENDI/ODENDI, proforma hariç)
 *      Gider = onaylı alış faturaları + iptal edilmemiş giderler (KKEG dahil — nakit yine çıkar)
 *  - Dövizli belgeler belgenin kendi kuruyla TL'ye çevrilir; nakit pozisyonu ise
 *    güncel TCMB döviz alış kuruyla (VUK değerleme) hesaplanır.
 *  - Okuma yetkisi yeterlidir (VIEWER dahil).
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { Decimal, round2, toDecimal } from "@/lib/money";
import { tryValuationRate } from "@/lib/fx";
import { INVOICE_TYPE_LABEL } from "@/lib/labels";
import {
  addMonths,
  computeBurnRunway,
  computeVatPosition,
  formatVatRates,
  lastMonths,
  monthEnd,
  summarizeReport,
  toTry,
  type BurnRunway,
  type PurchaseRow,
  type ReportSummary,
  type SalesRow,
  type VatLine,
  type VatPosition,
} from "@/lib/report-calc";
import { todayIstanbul, dateOnlyToDate } from "@/lib/validations/common";
import { reportPeriodSchema, type ReportPeriodInput } from "@/lib/validations/report";
import { authorize, parseOrThrow, type Actor } from "./context";
import { listAccounts } from "./account.service";
import { getTcmbRates, type FxRates } from "./exchange-rate.service";
import { getInvoiceStats } from "./invoice.service";
import { listExpenses, type ExpenseDTO } from "./expense.service";
import { getCompanyProfile } from "./company.service";

const APPROVED = ["ONAYLANDI", "KISMI_ODENDI", "ODENDI"] as const;
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
const fix2 = (v: Decimal.Value) => new Decimal(v).toFixed(2);

// -----------------------------------------------------------------------------
// Nakit pozisyonu
// -----------------------------------------------------------------------------

export type CashPosition = {
  /** Kasa + Banka + POS (TL karşılığı) */
  liquidTry: string;
  /** Kredi kartı bakiyeleri (borç negatiftir) */
  cardTry: string;
  /** Net likidite = liquid + card */
  netCashTry: string;
  accountCount: number;
  fxDate: string;
  fxSource: FxRates["source"];
};

export async function getCashPosition(actor: Actor, fx: FxRates): Promise<CashPosition> {
  const accounts = await listAccounts(actor);
  let liquid = new Decimal(0);
  let card = new Decimal(0);
  for (const a of accounts) {
    const tl = round2(new Decimal(a.currentBalance).mul(tryValuationRate(a.currency, fx.rates)));
    if (a.type === "KREDI_KARTI") card = card.plus(tl);
    else liquid = liquid.plus(tl);
  }
  return {
    liquidTry: liquid.toFixed(2),
    cardTry: card.toFixed(2),
    netCashTry: liquid.plus(card).toFixed(2),
    accountCount: accounts.length,
    fxDate: fx.date,
    fxSource: fx.source,
  };
}

// -----------------------------------------------------------------------------
// Aylık gelir / gider serisi (TL, KDV hariç)
// -----------------------------------------------------------------------------

export type MonthlyPoint = { month: string; income: string; expense: string };

async function getMonthlyFlows(companyId: string, fromMonth: string, toMonth: string): Promise<MonthlyPoint[]> {
  const from = `${fromMonth}-01`;
  const to = monthEnd(toMonth);
  const [inv, exp] = await Promise.all([
    prisma.$queryRaw<{ m: string; direction: "SATIS" | "ALIS"; total: string }[]>(Prisma.sql`
      SELECT to_char("issueDate", 'YYYY-MM') AS m, "direction",
             SUM(ROUND(("subtotal" - "discountTotal") * "exchangeRate", 2))::text AS total
      FROM "Invoice"
      WHERE "companyId" = ${companyId} AND "type" <> 'PROFORMA'
        AND "status" IN ('ONAYLANDI','KISMI_ODENDI','ODENDI')
        AND "issueDate" BETWEEN ${from}::date AND ${to}::date
      GROUP BY 1, 2
    `),
    prisma.$queryRaw<{ m: string; total: string }[]>(Prisma.sql`
      SELECT to_char("expenseDate", 'YYYY-MM') AS m, SUM(ROUND("netAmount" * "exchangeRate", 2))::text AS total
      FROM "Expense"
      WHERE "companyId" = ${companyId} AND "status" <> 'IPTAL'
        AND "expenseDate" BETWEEN ${from}::date AND ${to}::date
      GROUP BY 1
    `),
  ]);

  const points = new Map<string, { income: Decimal; expense: Decimal }>();
  for (let m = fromMonth; m <= toMonth; m = addMonths(m, 1)) points.set(m, { income: new Decimal(0), expense: new Decimal(0) });
  for (const r of inv) {
    const p = points.get(r.m);
    if (!p) continue;
    if (r.direction === "SATIS") p.income = p.income.plus(r.total);
    else p.expense = p.expense.plus(r.total);
  }
  for (const r of exp) {
    const p = points.get(r.m);
    if (p) p.expense = p.expense.plus(r.total);
  }
  return [...points.entries()].map(([month, v]) => ({ month, income: v.income.toFixed(2), expense: v.expense.toFixed(2) }));
}

// -----------------------------------------------------------------------------
// Dönem KDV pozisyonu
// -----------------------------------------------------------------------------

async function getVatPositionForRange(companyId: string, from: string, to: string): Promise<VatPosition> {
  const [row] = await prisma.$queryRaw<{ output: string | null; input_inv: string | null; input_exp: string | null }[]>(Prisma.sql`
    SELECT
      (SELECT SUM(ROUND(("vatTotal" - "tevkifatTotal") * "exchangeRate", 2)) FROM "Invoice"
        WHERE "companyId" = ${companyId} AND "direction" = 'SATIS' AND "type" <> 'PROFORMA'
          AND "status" IN ('ONAYLANDI','KISMI_ODENDI','ODENDI')
          AND "issueDate" BETWEEN ${from}::date AND ${to}::date)::text AS output,
      (SELECT SUM(ROUND("vatTotal" * "exchangeRate", 2)) FROM "Invoice"
        WHERE "companyId" = ${companyId} AND "direction" = 'ALIS' AND "type" <> 'PROFORMA'
          AND "status" IN ('ONAYLANDI','KISMI_ODENDI','ODENDI')
          AND "issueDate" BETWEEN ${from}::date AND ${to}::date)::text AS input_inv,
      (SELECT SUM(ROUND("vatAmount" * "exchangeRate", 2)) FROM "Expense"
        WHERE "companyId" = ${companyId} AND "status" <> 'IPTAL' AND NOT "isKkeg"
          AND "expenseDate" BETWEEN ${from}::date AND ${to}::date)::text AS input_exp
  `);
  const input = new Decimal(row?.input_inv ?? 0).plus(row?.input_exp ?? 0);
  return computeVatPosition(row?.output ?? 0, input);
}

// -----------------------------------------------------------------------------
// Dashboard
// -----------------------------------------------------------------------------

export type ActionInvoice = {
  id: string;
  invoiceNumber: string | null;
  contactName: string;
  dueDate: string;
  /** > 0 gecikmiş gün, ≤ 0 kalan gün */
  dueInDays: number;
  currency: string;
  remaining: string;
  remainingTry: string;
};

export type Dashboard = {
  today: string;
  cash: CashPosition;
  burn: BurnRunway;
  vat: VatPosition & { month: string };
  overdue: { amountTry: string; count: number };
  monthly: MonthlyPoint[];
  actionInvoices: ActionInvoice[];
  recentExpenses: ExpenseDTO[];
};

export async function getDashboard(actor: Actor): Promise<Dashboard> {
  await authorize(actor, "read");
  const today = todayIstanbul();
  const currentMonth = today.slice(0, 7);
  const chartMonths = lastMonths(today, 6);
  const burnMonths = [-3, -2, -1].map((n) => addMonths(currentMonth, n)); // son 3 tam ay
  const flowStart = burnMonths[0] < chartMonths[0] ? burnMonths[0] : chartMonths[0];
  const horizon = new Date(`${today}T00:00:00Z`);
  horizon.setUTCDate(horizon.getUTCDate() + 7);

  const fx = await getTcmbRates();
  const [cash, flows, vat, stats, dueRows, recent] = await Promise.all([
    getCashPosition(actor, fx),
    getMonthlyFlows(actor.companyId, flowStart, currentMonth),
    getVatPositionForRange(actor.companyId, `${currentMonth}-01`, monthEnd(currentMonth)),
    getInvoiceStats(actor, "SATIS"),
    prisma.invoice.findMany({
      where: {
        companyId: actor.companyId,
        direction: "SATIS",
        type: { not: "PROFORMA" },
        status: { in: ["ONAYLANDI", "KISMI_ODENDI"] },
        dueDate: { not: null, lte: horizon },
      },
      include: { contact: { select: { name: true } } },
      orderBy: [{ dueDate: "asc" }, { issueDate: "asc" }],
      take: 8,
    }),
    listExpenses(actor, { pageSize: 6 }),
  ]);

  const byMonth = new Map(flows.map((f) => [f.month, f]));
  const burn = computeBurnRunway(
    cash.netCashTry,
    burnMonths.map((m) => byMonth.get(m) ?? { month: m, income: "0", expense: "0" }),
  );

  return {
    today,
    cash,
    burn,
    vat: { ...vat, month: currentMonth },
    overdue: { amountTry: stats.overdueTry, count: stats.overdueCount },
    monthly: chartMonths.map((m) => byMonth.get(m) ?? { month: m, income: "0.00", expense: "0.00" }),
    actionInvoices: dueRows.map((i) => {
      const remaining = toDecimal(i.payableTotal).minus(toDecimal(i.paidAmount));
      const due = dateOnly(i.dueDate!);
      return {
        id: i.id,
        invoiceNumber: i.invoiceNumber,
        contactName: i.contact.name,
        dueDate: due,
        dueInDays: Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / 86_400_000),
        currency: i.currency,
        remaining: remaining.toFixed(2),
        remainingTry: toTry(remaining, toDecimal(i.exchangeRate)).toFixed(2),
      };
    }),
    recentExpenses: recent.items,
  };
}

// -----------------------------------------------------------------------------
// Mali müşavir dönem raporu
// -----------------------------------------------------------------------------

export type AccountantReport = {
  period: { from: string; to: string };
  company: { name: string; taxIdType: string; taxNumber: string; taxOffice: string };
  sales: SalesRow[];
  purchases: PurchaseRow[];
  summary: ReportSummary;
  generatedAt: string;
};

type ItemLite = { vatRate: Prisma.Decimal; lineSubtotal: Prisma.Decimal; vatAmount: Prisma.Decimal; tevkifatAmount: Prisma.Decimal };

function vatLinesOf(items: ItemLite[], rate: Decimal): VatLine[] {
  const by = new Map<number, { base: Decimal; vat: Decimal; tev: Decimal }>();
  for (const i of items) {
    const r = toDecimal(i.vatRate).toNumber();
    const acc = by.get(r) ?? { base: new Decimal(0), vat: new Decimal(0), tev: new Decimal(0) };
    by.set(r, {
      base: acc.base.plus(toDecimal(i.lineSubtotal)),
      vat: acc.vat.plus(toDecimal(i.vatAmount)),
      tev: acc.tev.plus(toDecimal(i.tevkifatAmount)),
    });
  }
  return [...by.entries()]
    .sort(([a], [b]) => b - a)
    .map(([r, v]) => ({ rate: r, baseTry: fix2(toTry(v.base, rate)), vatTry: fix2(toTry(v.vat, rate)), tevkifatTry: fix2(toTry(v.tev, rate)) }));
}

const sumLines = (lines: VatLine[], k: keyof Omit<VatLine, "rate">) =>
  lines.reduce((a, l) => a.plus(l[k]), new Decimal(0)).toFixed(2);

export async function getAccountantReport(actor: Actor, input: ReportPeriodInput = {}): Promise<AccountantReport> {
  await authorize(actor, "read");
  const period = parseOrThrow(reportPeriodSchema, input);
  const range = { gte: dateOnlyToDate(period.from), lte: dateOnlyToDate(period.to) };
  const itemSelect = { vatRate: true, lineSubtotal: true, vatAmount: true, tevkifatAmount: true } as const;

  const [invoices, expenses, company] = await Promise.all([
    prisma.invoice.findMany({
      where: { companyId: actor.companyId, type: { not: "PROFORMA" }, status: { in: [...APPROVED] }, issueDate: range },
      include: { contact: { select: { name: true, taxNumber: true } }, items: { select: itemSelect } },
      orderBy: [{ issueDate: "asc" }, { invoiceNumber: "asc" }],
    }),
    prisma.expense.findMany({
      where: { companyId: actor.companyId, status: { not: "IPTAL" }, expenseDate: range },
      include: { category: { select: { name: true } }, contact: { select: { name: true, taxNumber: true } } },
      orderBy: [{ expenseDate: "asc" }, { createdAt: "asc" }],
    }),
    getCompanyProfile(actor.companyId),
  ]);

  const sales: SalesRow[] = [];
  const purchases: PurchaseRow[] = [];

  for (const inv of invoices) {
    const rate = toDecimal(inv.exchangeRate);
    const lines = vatLinesOf(inv.items, rate);
    const net = toDecimal(inv.subtotal).minus(toDecimal(inv.discountTotal));
    const rates = formatVatRates(inv.items.map((i) => toDecimal(i.vatRate).toNumber()));
    if (inv.direction === "SATIS") {
      sales.push({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        ettn: inv.ettn,
        issueDate: dateOnly(inv.issueDate),
        type: INVOICE_TYPE_LABEL[inv.type],
        contactName: inv.contact.name,
        taxNumber: inv.contact.taxNumber,
        currency: inv.currency,
        exchangeRate: rate.toFixed(),
        net: fix2(net),
        vat: fix2(toDecimal(inv.vatTotal)),
        tevkifat: fix2(toDecimal(inv.tevkifatTotal)),
        stopaj: fix2(toDecimal(inv.stopajTotal)),
        grandTotal: fix2(toDecimal(inv.grandTotal)),
        payableTotal: fix2(toDecimal(inv.payableTotal)),
        vatRates: rates,
        netTry: sumLines(lines, "baseTry"),
        vatTry: sumLines(lines, "vatTry"),
        tevkifatTry: sumLines(lines, "tevkifatTry"),
        stopajTry: fix2(toTry(toDecimal(inv.stopajTotal), rate)),
        grandTotalTry: fix2(toDecimal(inv.grandTotalTry)),
        vatLines: lines,
      });
    } else {
      const vatTry = sumLines(lines, "vatTry");
      purchases.push({
        id: inv.id,
        kind: "ALIS_FATURASI",
        date: dateOnly(inv.issueDate),
        documentNumber: inv.invoiceNumber,
        category: "Alış Faturası",
        contactName: inv.contact.name,
        taxNumber: inv.contact.taxNumber,
        description: inv.notes,
        currency: inv.currency,
        exchangeRate: rate.toFixed(),
        net: fix2(net),
        vat: fix2(toDecimal(inv.vatTotal)),
        stopaj: fix2(toDecimal(inv.stopajTotal)),
        total: fix2(toDecimal(inv.grandTotal)),
        vatRates: rates,
        isKkeg: false,
        netTry: sumLines(lines, "baseTry"),
        vatTry,
        deductibleVatTry: vatTry,
        tevkifatTry: sumLines(lines, "tevkifatTry"),
        stopajTry: fix2(toTry(toDecimal(inv.stopajTotal), rate)),
        totalTry: fix2(toDecimal(inv.grandTotalTry)),
        vatLines: lines,
      });
    }
  }

  for (const e of expenses) {
    const rate = toDecimal(e.exchangeRate);
    const vatRate = toDecimal(e.vatRate).toNumber();
    const netTry = fix2(toTry(toDecimal(e.netAmount), rate));
    const vatTry = fix2(toTry(toDecimal(e.vatAmount), rate));
    purchases.push({
      id: e.id,
      kind: "GIDER",
      date: dateOnly(e.expenseDate),
      documentNumber: e.documentNumber,
      category: e.category.name,
      contactName: e.contact?.name ?? null,
      taxNumber: e.contact?.taxNumber ?? null,
      description: e.description,
      currency: e.currency,
      exchangeRate: rate.toFixed(),
      net: fix2(toDecimal(e.netAmount)),
      vat: fix2(toDecimal(e.vatAmount)),
      stopaj: fix2(toDecimal(e.stopajAmount)),
      total: fix2(toDecimal(e.totalAmount)),
      vatRates: `%${vatRate}`,
      isKkeg: e.isKkeg,
      netTry,
      vatTry,
      deductibleVatTry: e.isKkeg ? "0.00" : vatTry,
      tevkifatTry: "0.00",
      stopajTry: fix2(toTry(toDecimal(e.stopajAmount), rate)),
      totalTry: fix2(new Decimal(netTry).plus(vatTry)),
      vatLines: [{ rate: vatRate, baseTry: netTry, vatTry, tevkifatTry: "0.00" }],
    });
  }
  purchases.sort((a, b) => a.date.localeCompare(b.date));

  return {
    period,
    company: { name: company.name, taxIdType: company.taxIdType, taxNumber: company.taxNumber, taxOffice: company.taxOffice },
    sales,
    purchases,
    summary: summarizeReport(sales, purchases),
    generatedAt: new Date().toISOString(),
  };
}

// -----------------------------------------------------------------------------
// YERNEX AI sorguları — asistan bu fonksiyonlarla canlı rakam üretir
// -----------------------------------------------------------------------------

/** Bu ayın tahmini KDV pozisyonu (dashboard KPI'ı ile aynı hesap). */
export async function getVatSummary(actor: Actor): Promise<VatPosition & { month: string }> {
  await authorize(actor, "read");
  const month = todayIstanbul().slice(0, 7);
  const vat = await getVatPositionForRange(actor.companyId, `${month}-01`, monthEnd(month));
  return { ...vat, month };
}

/**
 * Belirli bir ayın KDV pozisyonu — dashboard KPI'ıyla birebir aynı hesap (vergi takvimi 28'i kalemi).
 */
export async function getVatPositionForMonth(actor: Actor, month: string): Promise<VatPosition & { month: string }> {
  await authorize(actor, "read");
  const vat = await getVatPositionForRange(actor.companyId, `${month}-01`, monthEnd(month));
  return { ...vat, month };
}

/** Dönem kazancı (KDV hariç, TL): gelir − gider; vergi matrahı = kazanç + KKEG. */
export async function getProfitForRange(actor: Actor, from: string, to: string) {
  const report = await getAccountantReport(actor, { from, to });
  const s = report.summary;
  const profit = new Decimal(s.sales.netTry).minus(s.purchases.netTry);
  return {
    from,
    to,
    incomeTry: s.sales.netTry,
    expenseTry: s.purchases.netTry,
    profitTry: profit.toFixed(2),
    kkegTry: s.kkeg.netTry,
    taxBaseTry: profit.plus(s.kkeg.netTry).toFixed(2),
    stopajTry: s.purchases.stopajTry,
  };
}

export type OverdueReceivables = {
  count: number;
  amountTry: string;
  /** En çok geciken ilk kayıtlar */
  items: { id: string; invoiceNumber: string | null; contactName: string; dueDate: string; overdueDays: number; currency: string; remaining: string }[];
};

/** Vadesi geçmiş, tahsil edilmemiş satış faturaları (en eski vade önce). */
export async function getOverdueReceivables(actor: Actor, limit = 5): Promise<OverdueReceivables> {
  await authorize(actor, "read");
  const today = todayIstanbul();
  const [stats, rows] = await Promise.all([
    getInvoiceStats(actor, "SATIS"),
    prisma.invoice.findMany({
      where: {
        companyId: actor.companyId,
        direction: "SATIS",
        type: { not: "PROFORMA" },
        status: { in: ["ONAYLANDI", "KISMI_ODENDI"] },
        dueDate: { lt: new Date(`${today}T00:00:00Z`) },
      },
      include: { contact: { select: { name: true } } },
      orderBy: [{ dueDate: "asc" }, { issueDate: "asc" }],
      take: limit,
    }),
  ]);
  return {
    count: stats.overdueCount,
    amountTry: stats.overdueTry,
    items: rows.map((i) => {
      const due = dateOnly(i.dueDate!);
      return {
        id: i.id,
        invoiceNumber: i.invoiceNumber,
        contactName: i.contact.name,
        dueDate: due,
        overdueDays: Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / 86_400_000),
        currency: i.currency,
        remaining: toDecimal(i.payableTotal).minus(toDecimal(i.paidAmount)).toFixed(2),
      };
    }),
  };
}

export type CashForecast = {
  days: number;
  from: string;
  to: string;
  cash: CashPosition;
  /** Vadesi ufuk içinde (gecikmişler dahil) olan açık alacaklar */
  inflowTry: string;
  inflowCount: number;
  /** Vadesi ufuk içinde olan açık alış faturaları + ödenmemiş giderler */
  outflowTry: string;
  outflowCount: number;
  /** Net nakit + tahsilatlar − ödemeler */
  projectedTry: string;
  burn: BurnRunway;
};

/**
 * Kayıtlı belgelere dayalı nakit akışı tahmini. Henüz kaydedilmemiş düzenli giderler
 * (kira, maaş vb.) dahil değildir; bunun için son 3 ayın ortalama gideri ayrıca döner.
 */
export async function getCashForecast(actor: Actor, days = 30): Promise<CashForecast> {
  await authorize(actor, "read");
  const today = todayIstanbul();
  const end = new Date(`${today}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + days);
  const to = dateOnly(end);
  const currentMonth = today.slice(0, 7);
  const burnMonths = [-3, -2, -1].map((n) => addMonths(currentMonth, n));

  const fx = await getTcmbRates();
  const [cash, flows, [inv], [exp]] = await Promise.all([
    getCashPosition(actor, fx),
    getMonthlyFlows(actor.companyId, burnMonths[0], burnMonths[2]),
    prisma.$queryRaw<{ in_total: string | null; in_count: bigint; out_total: string | null; out_count: bigint }[]>(Prisma.sql`
      SELECT
        SUM(CASE WHEN "direction" = 'SATIS' THEN ROUND(("payableTotal" - "paidAmount") * "exchangeRate", 2) END)::text AS in_total,
        COUNT(*) FILTER (WHERE "direction" = 'SATIS') AS in_count,
        SUM(CASE WHEN "direction" = 'ALIS' THEN ROUND(("payableTotal" - "paidAmount") * "exchangeRate", 2) END)::text AS out_total,
        COUNT(*) FILTER (WHERE "direction" = 'ALIS') AS out_count
      FROM "Invoice"
      WHERE "companyId" = ${actor.companyId} AND "type" <> 'PROFORMA'
        AND "status" IN ('ONAYLANDI','KISMI_ODENDI')
        AND COALESCE("dueDate", "issueDate") <= ${to}::date
    `),
    prisma.$queryRaw<{ total: string | null; count: bigint }[]>(Prisma.sql`
      SELECT SUM(ROUND(("payableAmount" - "paidAmount") * "exchangeRate", 2))::text AS total, COUNT(*) AS count
      FROM "Expense"
      WHERE "companyId" = ${actor.companyId} AND "status" IN ('ODENMEDI','KISMI_ODENDI')
        AND COALESCE("dueDate", "expenseDate") <= ${to}::date
    `),
  ]);

  const inflow = new Decimal(inv?.in_total ?? 0);
  const outflow = new Decimal(inv?.out_total ?? 0).plus(exp?.total ?? 0);
  return {
    days,
    from: today,
    to,
    cash,
    inflowTry: inflow.toFixed(2),
    inflowCount: Number(inv?.in_count ?? 0),
    outflowTry: outflow.toFixed(2),
    outflowCount: Number(inv?.out_count ?? 0) + Number(exp?.count ?? 0),
    projectedTry: new Decimal(cash.netCashTry).plus(inflow).minus(outflow).toFixed(2),
    burn: computeBurnRunway(cash.netCashTry, flows),
  };
}

/** Yılbaşından bugüne KKEG özeti (mali müşavir raporuyla aynı kaynak). */
export async function getKkegSummary(actor: Actor) {
  const today = todayIstanbul();
  const report = await getAccountantReport(actor, { from: `${today.slice(0, 4)}-01-01`, to: today });
  return { period: report.period, ...report.summary.kkeg };
}

/**
 * Akıllı Türkiye Vergi Takvimi — şirket türüne göre yükümlülükler + canlı tutarlar + "Ödendi" takibi.
 *
 * Tutar kaynakları (tahmindir; kesin beyan mali müşavirdedir):
 *  - KDV (28'i)      → report.service getVatPositionForMonth (dashboard KDV KPI'ı ile aynı hesap)
 *  - Muhtasar (26'sı) → dönemdeki alış faturası + giderlerden kesilen stopaj (mali müşavir raporu)
 *  - Geçici vergi    → yıl başından kümülatif matrah × %15 (gelir) / %25 (kurumlar) − önceki dönemler
 *  - Yıllık          → gelir vergisi tarifesi (ortaklıkta ortak başına) / %25 kurumlar vergisi
 *  - SGK / Bağ-Kur   → bordro YERNEX'te tutulmadığından tutar yok
 */
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ServiceError } from "@/lib/errors";
import { Decimal } from "@/lib/money";
import { COMPANY_TYPE_META, type CompanyTypeValue } from "@/lib/company-types";
import { addDays, daysBetween, generateObligations, type Obligation, type ObligationKind } from "@/lib/tax/tax-calendar";
import { PROVISIONAL_TAX_RATE, computeIncomeTax, distributeProfit, flatTax, CORPORATE_TAX_RATE } from "@/lib/tax/income-tax";
import { todayIstanbul, dateOnlyToDate } from "@/lib/validations/common";
import { authorize, parseOrThrow, type Actor } from "./context";
import { getOverdueReceivables, getProfitForRange, getVatPositionForMonth } from "./report.service";
import { getExpiringDocuments } from "./document.service";
import { DOCUMENT_CATEGORY_LABEL, expiryLabel } from "@/lib/documents/expiry";
import { getCompanyDetails } from "./company.service";

export type TaxAmount = {
  /** "1234.56" — her zaman ≥ 0 */
  value: string;
  /** "Ödenecek KDV", "Devreden KDV", "Tahmini stopaj" … */
  label: string;
  /** Dönem henüz kapanmadıysa veya hesap tahminse true */
  estimated: boolean;
  /** KDV devrediyorsa ödeme yoktur */
  payable: boolean;
};

export type TaxCalendarItem = Omit<Obligation, "periodFrom" | "periodTo"> & {
  daysLeft: number;
  status: "DONE" | "OVERDUE" | "UPCOMING";
  completedAt: string | null;
  amount: TaxAmount | null;
  note: string | null;
};

export type TaxCalendar = {
  today: string;
  companyType: CompanyTypeValue;
  from: string;
  to: string;
  items: TaxCalendarItem[];
};

const calendarQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(366).default(90),
  pastDays: z.coerce.number().int().min(0).max(365).default(30),
});

type ProfitRange = Awaited<ReturnType<typeof getProfitForRange>>;

/** Aynı istek içinde aynı dönem raporunu bir kez hesaplar. */
function memo<T>(fn: (key: string) => Promise<T>) {
  const m = new Map<string, Promise<T>>();
  return (key: string) => {
    if (!m.has(key)) m.set(key, fn(key));
    return m.get(key)!;
  };
}

async function amountFor(
  o: Obligation,
  ctx: {
    actor: Actor;
    type: CompanyTypeValue;
    today: string;
    profit: (range: string) => Promise<ProfitRange>;
    partners: { name: string; sharePercent: string }[];
  },
): Promise<{ amount: TaxAmount | null; note: string | null }> {
  const periodOpen = o.periodTo >= ctx.today;
  const annual = COMPANY_TYPE_META[ctx.type].annualTax;
  switch (o.kind as ObligationKind) {
    case "KDV": {
      const vat = await getVatPositionForMonth(ctx.actor, o.periodFrom.slice(0, 7));
      const payable = vat.kind === "ODENECEK";
      return {
        amount: { value: vat.amount, label: payable ? "Ödenecek KDV" : "Devreden KDV", estimated: periodOpen, payable },
        note: periodOpen ? "Dönem devam ediyor; tutar ay sonuna kadar değişebilir." : null,
      };
    }
    case "MUHTASAR": {
      const p = await ctx.profit(`${o.periodFrom}|${o.periodTo}`);
      return {
        amount: { value: p.stopajTry, label: "Kesilen stopaj", estimated: periodOpen, payable: new Decimal(p.stopajTry).gt(0) },
        note: "Gider ve alış faturalarındaki stopaj; ücret (bordro) stopajı ve SGK primleri dahil değildir.",
      };
    }
    case "GECICI": {
      const rate = PROVISIONAL_TAX_RATE[annual];
      const q = Number(o.key.slice(-1));
      const year = o.periodFrom.slice(0, 4);
      const cur = await ctx.profit(`${o.periodFrom}|${o.periodTo}`);
      const prevTax =
        q > 1
          ? new Decimal(flatTax((await ctx.profit(`${year}-01-01|${prevQuarterEnd(year, q)}`)).taxBaseTry, rate))
          : new Decimal(0);
      const due = Decimal.max(new Decimal(flatTax(cur.taxBaseTry, rate)).minus(prevTax), 0);
      return {
        amount: { value: due.toFixed(2), label: `Tahmini geçici vergi (%${rate})`, estimated: true, payable: due.gt(0) },
        note:
          ctx.type === "ORTAKLIK"
            ? "Ortaklıkta geçici vergiyi her ortak kendi payı için öder; gösterilen toplamdır."
            : "Yıl başından kümülatif matrah (kazanç + KKEG) üzerinden; önceki dönemler mahsup edildi.",
      };
    }
    case "YILLIK_GV": {
      const p = await ctx.profit(`${o.periodFrom}|${o.periodTo}`);
      if (ctx.type === "ORTAKLIK" && ctx.partners.length > 0) {
        const shares = distributeProfit(p.taxBaseTry, ctx.partners);
        const total = shares.reduce((a, s) => a.plus(computeIncomeTax(s.amount).tax), new Decimal(0));
        return {
          amount: { value: total.toFixed(2), label: "Ortakların toplam tahmini gelir vergisi", estimated: true, payable: total.gt(0) },
          note: shares.map((s) => `${s.name}: %${s.sharePercent} → matrah ${s.amount}`).join(" · "),
        };
      }
      const t = computeIncomeTax(p.taxBaseTry);
      return {
        amount: { value: t.tax, label: `Tahmini gelir vergisi (dilim %${t.marginalRate})`, estimated: true, payable: new Decimal(t.tax).gt(0) },
        note: "Yıl içinde ödenen geçici vergiler mahsup edilir; diğer gelirler ve indirimler dahil değildir.",
      };
    }
    case "YILLIK_KV": {
      const p = await ctx.profit(`${o.periodFrom}|${o.periodTo}`);
      const tax = flatTax(p.taxBaseTry, CORPORATE_TAX_RATE);
      return {
        amount: { value: tax, label: `Tahmini kurumlar vergisi (%${CORPORATE_TAX_RATE})`, estimated: true, payable: new Decimal(tax).gt(0) },
        note: "Yıl içinde ödenen geçici vergiler mahsup edilir.",
      };
    }
    case "SGK":
    default:
      return { amount: null, note: "Bordro/prim tutarları YERNEX'te tutulmuyor; tutarı SGK e-Bildirge / Bağ-Kur borç dökümünden kontrol edin." };
  }
}

const prevQuarterEnd = (year: string, q: number) => {
  const month = (q - 1) * 3;
  return new Date(Date.UTC(Number(year), month, 0)).toISOString().slice(0, 10);
};

/** Önümüzdeki N gün (+ son M günün tamamlanmamışları) için vergi takvimi. */
export async function getTaxCalendar(actor: Actor, query: unknown = {}): Promise<TaxCalendar> {
  await authorize(actor, "read");
  const q = parseOrThrow(calendarQuerySchema, query);
  const today = todayIstanbul();
  const from = addDays(today, -q.pastDays);
  const to = addDays(today, q.days);

  const company = await getCompanyDetails(actor.companyId);
  const obligations = generateObligations(company.type, from, to);
  const statuses = await prisma.taxObligationStatus.findMany({
    where: { companyId: actor.companyId, key: { in: obligations.map((o) => o.key) } },
  });
  const done = new Map(statuses.map((s) => [s.key, s.completedAt.toISOString()]));
  const partners = company.partners
    .filter((p) => p.kind === "ORTAK" && p.sharePercent)
    .map((p) => ({ name: p.name, sharePercent: p.sharePercent! }));

  const profit = memo((range) => {
    const [f, t] = range.split("|");
    return getProfitForRange(actor, f, t);
  });

  const items = await Promise.all(
    obligations
      // Geçmişte kalıp tamamlanmış kalemler listeyi kalabalıklaştırmasın.
      .filter((o) => o.dueDate >= today || !done.has(o.key) || daysBetween(o.dueDate, today) <= 7)
      .map(async (o): Promise<TaxCalendarItem> => {
        const { amount, note } = await amountFor(o, { actor, type: company.type, today, profit, partners });
        const completedAt = done.get(o.key) ?? null;
        const daysLeft = daysBetween(today, o.dueDate);
        const { periodFrom: _f, periodTo: _t, ...rest } = o;
        void _f;
        void _t;
        return {
          ...rest,
          daysLeft,
          status: completedAt ? "DONE" : daysLeft < 0 ? "OVERDUE" : "UPCOMING",
          completedAt,
          amount,
          note,
        };
      }),
  );

  return { today, companyType: company.type, from, to, items };
}

const statusSchema = z.object({
  key: z.string().regex(/^(MUHTASAR|KDV|SGK|GECICI|YILLIK_GV|YILLIK_KV):[0-9Q-]{4,10}$/, "Geçersiz takvim kalemi"),
  done: z.boolean({ error: "done (true/false) zorunludur" }),
});

/** Bir takvim kalemini "Ödendi / Tamamlandı" işaretler veya işareti kaldırır. */
export async function setTaxObligationStatus(actor: Actor, input: unknown) {
  await authorize(actor, "write");
  const { key, done } = parseOrThrow(statusSchema, input);
  const company = await prisma.company.findUniqueOrThrow({ where: { id: actor.companyId }, select: { type: true } });
  // Anahtar bu şirket türü için gerçekten üretilen bir yükümlülük olmalı (±1 yıl).
  const today = todayIstanbul();
  const ob = generateObligations(company.type, addDays(today, -400), addDays(today, 400)).find((o) => o.key === key);
  if (!ob) throw new ServiceError("VALIDATION", "Bu şirket türü için böyle bir vergi takvimi kalemi yok.", { key: ["Geçersiz kalem"] });

  if (done) {
    const row = await prisma.taxObligationStatus.upsert({
      where: { companyId_key: { companyId: actor.companyId, key } },
      create: { companyId: actor.companyId, key, dueDate: dateOnlyToDate(ob.dueDate), completedById: actor.userId },
      update: {},
    });
    return { key, done: true, completedAt: row.completedAt.toISOString() };
  }
  await prisma.taxObligationStatus.deleteMany({ where: { companyId: actor.companyId, key } });
  return { key, done: false, completedAt: null };
}

// -----------------------------------------------------------------------------
// Bildirim merkezi
// -----------------------------------------------------------------------------

export type AppNotification = {
  id: string;
  kind: "TAX" | "INVOICE" | "RISK" | "DOCUMENT";
  severity: "critical" | "warning";
  title: string;
  detail: string;
  dueDate: string | null;
  daysLeft: number | null;
  href: string;
};

/**
 * Kritik finansal risk: en son güncellenen risk raporu (son 35 gün) CRITICAL ise.
 * Sonraki rapor iyileşirse uyarı kendiliğinden kalkar.
 */
async function getCriticalRiskNotification(companyId: string): Promise<AppNotification | null> {
  const latest = await prisma.riskReport.findFirst({
    where: { companyId, updatedAt: { gte: new Date(Date.now() - 35 * 86_400_000) } },
    orderBy: { updatedAt: "desc" },
    select: { id: true, periodType: true, periodLabel: true, riskScore: true, riskLevel: true, updatedAt: true },
  });
  if (!latest || latest.riskLevel !== "CRITICAL") return null;
  return {
    id: `risk:${latest.id}`,
    kind: "RISK",
    severity: "critical",
    title: `Kritik finansal risk · skor ${latest.riskScore}/100`,
    detail: `${latest.periodType === "WEEKLY" ? "Haftalık" : "Aylık"} rapor (${latest.periodLabel}) — tavsiye reçetesini inceleyin`,
    dueDate: null,
    daysLeft: null,
    href: `/risk-raporlari?donem=${latest.periodType === "WEEKLY" ? "haftalik" : "aylik"}`,
  };
}

/** 7 gün içinde yaklaşan / geciken vergi kalemleri + vadesi geçmiş alacaklar + kritik risk raporu. */
export async function getNotifications(actor: Actor): Promise<{ count: number; items: AppNotification[] }> {
  const [cal, overdue, risk, expiring] = await Promise.all([
    getTaxCalendar(actor, { days: 7, pastDays: 30 }),
    getOverdueReceivables(actor, 5),
    getCriticalRiskNotification(actor.companyId),
    getExpiringDocuments(actor.companyId),
  ]);
  const tax: AppNotification[] = cal.items
    // Devreden KDV'de ödeme yoktur ama beyanname yine verilmelidir → tüm tamamlanmamış kalemler.
    .filter((i) => i.status !== "DONE" && i.daysLeft <= 7)
    .map((i) => ({
      id: `tax:${i.key}`,
      kind: "TAX",
      severity: i.daysLeft <= 3 ? "critical" : "warning",
      title: i.title,
      detail: `${i.periodLabel}${i.amount ? ` · ${i.amount.label}` : ""}`,
      dueDate: i.dueDate,
      daysLeft: i.daysLeft,
      href: "/vergi-takvimi",
    }));
  const inv: AppNotification[] = overdue.items.map((o) => ({
    id: `inv:${o.id}`,
    kind: "INVOICE",
    severity: o.overdueDays >= 30 ? "critical" : "warning",
    title: `Vadesi geçmiş alacak: ${o.contactName}`,
    detail: `${o.invoiceNumber ?? "Taslak"} · ${o.overdueDays} gün gecikti`,
    dueDate: o.dueDate,
    daysLeft: -o.overdueDays,
    href: `/satislar/${o.id}`,
  }));
  // V3 · Evrak kasası: bitişi 30 gün içinde olan / son 30 günde dolan sözleşme ve evraklar
  const docs: AppNotification[] = expiring.map((d) => ({
    id: `doc:${d.id}:${d.expiryDate}`,
    kind: "DOCUMENT",
    severity: d.daysLeft <= 7 ? "critical" : "warning",
    title: d.daysLeft < 0 ? `Süresi doldu: ${d.title}` : `Süresi doluyor: ${d.title}`,
    detail: `${DOCUMENT_CATEGORY_LABEL[d.category]}${d.contactName ? ` · ${d.contactName}` : ""} · ${expiryLabel(d.daysLeft)}`,
    dueDate: d.expiryDate,
    daysLeft: d.daysLeft,
    href: "/evrak-kasasi?durum=yaklasan",
  }));
  const items = [...(risk ? [risk] : []), ...tax, ...docs, ...inv];
  return { count: (risk ? 1 : 0) + tax.length + docs.length + overdue.count, items };
}

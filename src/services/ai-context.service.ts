/**
 * YERNEX AI — canlı şirket özeti (sistem prompt'una eklenir).
 * Şirket türü, net nakit, burn/runway, bu ayın KDV'si, YBB KKEG, en büyük 3 gider kategorisi
 * ve önümüzdeki 15 günün vergi takvimi. V3: açık teklifler (CRM) ve süresi 30 gün içinde dolacak evrak/sözleşmeler.
 * Tüm rakamlar servis katmanında canlı hesaplanır.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatMoney } from "@/lib/money";
import { COMPANY_TYPE_META } from "@/lib/company-types";
import { todayIstanbul } from "@/lib/validations/common";
import type { Actor } from "./context";
import { getCompanyProfile } from "./company.service";
import { getDashboard, getKkegSummary } from "./report.service";
import { getTaxCalendar } from "./tax-calendar.service";
import { summarizeProposalsForAi } from "./proposal.service";
import { getExpiringDocuments } from "./document.service";
import { getTeamCost } from "./team.service";
import { DOCUMENT_CATEGORY_LABEL, expiryLabel } from "@/lib/documents/expiry";

export async function getTopExpenseCategories(companyId: string, from: string, to: string, limit = 3) {
  const rows = await prisma.$queryRaw<{ name: string; total: string }[]>(Prisma.sql`
    SELECT c."name" AS name, SUM(ROUND(e."netAmount" * e."exchangeRate", 2))::text AS total
    FROM "Expense" e JOIN "ExpenseCategory" c ON c."id" = e."categoryId"
    WHERE e."companyId" = ${companyId} AND e."status" <> 'IPTAL'
      AND e."expenseDate" BETWEEN ${from}::date AND ${to}::date
    GROUP BY c."name" ORDER BY SUM(e."netAmount" * e."exchangeRate") DESC LIMIT ${limit}
  `);
  return rows.map((r) => ({ name: r.name, totalTry: r.total }));
}

/** Hata durumunda boş metin döner — AI çağrısı özet olmadan da çalışır. */
export async function buildAiCompanyContext(actor: Actor): Promise<string> {
  try {
    const today = todayIstanbul();
    const from = `${today.slice(0, 4)}-01-01`;
    const [profile, dash, kkeg, top, cal, funnel, docs, team] = await Promise.all([
      getCompanyProfile(actor.companyId),
      getDashboard(actor),
      getKkegSummary(actor),
      getTopExpenseCategories(actor.companyId, from, today),
      getTaxCalendar(actor, { days: 15, pastDays: 0 }),
      summarizeProposalsForAi(actor.companyId, today),
      getExpiringDocuments(actor.companyId, today),
      getTeamCost(actor.companyId),
    ]);
    const tl = (v: string) => formatMoney(v, "TRY");
    const runway = dash.burn.sustainable
      ? "nakit üretiyor (burn yok)"
      : `aylık net yakım ${tl(dash.burn.monthlyNetBurn)}, runway ${dash.burn.runwayMonths ?? "-"} ay`;
    const lines = [
      `Bugün: ${today}`,
      `Şirket türü: ${COMPANY_TYPE_META[profile.type].label}`,
      `Net nakit: ${tl(dash.cash.netCashTry)}`,
      `Burn/Runway: ${runway}`,
      `Bu ayın KDV'si (${dash.vat.month}): ${dash.vat.kind === "ODENECEK" ? "ödenecek" : "devreden"} ${tl(dash.vat.amount)}`,
      `YBB KKEG toplamı: ${tl(kkeg.totalTry)} (${kkeg.count} kayıt)`,
      `YBB en büyük gider kategorileri: ${top.length ? top.map((t) => `${t.name} ${tl(t.totalTry)}`).join("; ") : "kayıt yok"}`,
      `Önümüzdeki 15 günün vergi yükümlülükleri: ${
        cal.items.filter((i) => i.status !== "DONE").map((i) => `${i.dueDate} ${i.title}${i.amount ? ` ≈ ${tl(i.amount.value)}` : ""} (${i.daysLeft} gün)`).join("; ") || "yok"
      }`,
      `Teklifler (CRM): ${funnel.openCount} açık teklif ${tl(funnel.openTotalTry)}; kazanma oranı ${funnel.winRate === null ? "henüz karar yok" : `%${funnel.winRate.toLocaleString("tr-TR")}`}`,
      `Süresi 30 gün içinde dolacak / yeni dolmuş evrak ve sözleşmeler: ${
        docs.map((d) => `${d.title} (${DOCUMENT_CATEGORY_LABEL[d.category]}${d.contactName ? `, ${d.contactName}` : ""}) bitiş ${d.expiryDate} — ${expiryLabel(d.daysLeft)}`).join("; ") || "yok"
      }`,
      `Ekip: ${team.activeCount} aktif personel, aylık tahmini işveren maliyeti ${tl(team.monthlyTeamCost)}`,
    ];
    return lines.join("\n");
  } catch (err) {
    console.error("[ai] Canlı şirket özeti oluşturulamadı.", err);
    return "";
  }
}

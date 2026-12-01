/**
 * Şirket türüne göre mevzuat içgörüleri (Dashboard + Raporlar kartı).
 *  - SAHIS    → yıllık gelir vergisi dilimi tahmini (%15–%40), Bağ-Kur ve genç girişimci notları
 *  - LIMITED/ANONIM → %25 kurumlar vergisi karşılığı, sermaye/YK bilgisi, huzur hakkı notu
 *  - ORTAKLIK → dönem kâr/zararının ortak paylarına göre dağılımı
 * Tahminler yıl başından bugüne (YBB) matrahın yıllıklandırılmasıyla yapılır; bilgi amaçlıdır.
 */
import { Decimal } from "@/lib/money";
import { COMPANY_TYPE_META, type CompanyTypeValue } from "@/lib/company-types";
import { CORPORATE_TAX_RATE, INCOME_TAX_YEAR, computeIncomeTax, distributeProfit, flatTax } from "@/lib/tax/income-tax";
import { todayIstanbul } from "@/lib/validations/common";
import { authorize, type Actor } from "./context";
import { getCompanyDetails } from "./company.service";
import { getProfitForRange } from "./report.service";

export type InsightNote = { tone: "info" | "warning"; title: string; text: string };

export type CompanyInsights = {
  type: CompanyTypeValue;
  typeLabel: string;
  period: { from: string; to: string; monthsElapsed: number };
  ytd: { incomeTry: string; expenseTry: string; profitTry: string; kkegTry: string; taxBaseTry: string };
  /** Yıl sonu tahmini matrah (YBB matrah ÷ geçen ay × 12) */
  projectedBaseTry: string;
  incomeTax: null | { year: number; projectedTax: string; marginalRate: number; effectiveRate: string };
  corporateTax: null | { rate: number; ytdProvision: string; projectedTax: string };
  corporate: null | { capitalTry: string | null; boardCount: number; partnerCount: number };
  distribution: null | {
    basis: "YBB_KAZANC";
    totalTry: string;
    partners: { name: string; taxNumber: string | null; sharePercent: string; amount: string; projectedIncomeTax: string }[];
  };
  notes: InsightNote[];
  missing: string[];
};

export async function getCompanyInsights(actor: Actor): Promise<CompanyInsights> {
  await authorize(actor, "read");
  const today = todayIstanbul();
  const from = `${today.slice(0, 4)}-01-01`;
  const [company, p] = await Promise.all([getCompanyDetails(actor.companyId), getProfitForRange(actor, from, today)]);
  const meta = COMPANY_TYPE_META[company.type];

  // Yıllıklandırma: geçen gün oranı (ocak başında aşırı büyütmemek için en az 1 ay).
  const dayOfYear = Math.max(1, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1);
  const monthsElapsed = Math.max(1, Math.round((dayOfYear / 365) * 12 * 10) / 10);
  const projected = new Decimal(p.taxBaseTry).div(Math.max(dayOfYear, 30)).times(365);
  const projectedBaseTry = projected.toFixed(2);

  const notes: InsightNote[] = [];
  let incomeTax: CompanyInsights["incomeTax"] = null;
  let corporateTax: CompanyInsights["corporateTax"] = null;
  let corporate: CompanyInsights["corporate"] = null;
  let distribution: CompanyInsights["distribution"] = null;

  if (company.type === "SAHIS") {
    const t = computeIncomeTax(projectedBaseTry);
    incomeTax = { year: INCOME_TAX_YEAR, projectedTax: t.tax, marginalRate: t.marginalRate, effectiveRate: t.effectiveRate };
    notes.push(
      {
        tone: "warning",
        title: "Bağ-Kur primi",
        text: "İşletme sahibi olarak 4/b (Bağ-Kur) primleriniz her ayın son gününe kadar ödenir; ödenen primler ticari kazancın tespitinde gider yazılabilir. \"SGK / Bağ-Kur Primleri\" kategorisini kullanın.",
      },
      {
        tone: "info",
        title: "Genç girişimci istisnası",
        text: "İlk kez ticari faaliyete başlayan ve 29 yaşını doldurmamış mükelleflerin kazancının belirli bir tutarı 3 vergilendirme dönemi boyunca gelir vergisinden istisnadır (GVK 20/A) ve 1 yıl Bağ-Kur desteği bulunur. Güncel tutarı mali müşavirinizle doğrulayın.",
      },
    );
  }

  if (company.type === "LIMITED" || company.type === "ANONIM") {
    corporateTax = {
      rate: CORPORATE_TAX_RATE,
      ytdProvision: flatTax(p.taxBaseTry, CORPORATE_TAX_RATE),
      projectedTax: flatTax(projectedBaseTry, CORPORATE_TAX_RATE),
    };
    corporate = {
      capitalTry: company.capital,
      boardCount: company.partners.filter((x) => x.kind === "YONETIM_KURULU").length,
      partnerCount: company.partners.filter((x) => x.kind === "ORTAK").length,
    };
    notes.push({
      tone: "info",
      title: "Huzur hakkı ve ortaklar",
      text:
        company.type === "ANONIM"
          ? "Yönetim kurulu üyelerine ödenen huzur hakları ücret niteliğindedir; gelir vergisi stopajı muhtasarda beyan edilir. \"Huzur Hakkı\" gider kategorisini kullanın."
          : "Müdür/ortaklara ödenen huzur hakkı ve ücretler muhtasarda beyan edilir. Ortaklarla para hareketleri (ortaklar cari hesabı) gider değildir; ayrı izlenmelidir.",
    });
  }

  if (company.type === "ORTAKLIK") {
    const owners = company.partners.filter((x) => x.kind === "ORTAK" && x.sharePercent);
    const split = distributeProfit(
      p.taxBaseTry,
      owners.map((o) => ({ name: o.name, taxNumber: o.taxNumber, sharePercent: o.sharePercent! })),
    );
    distribution = {
      basis: "YBB_KAZANC",
      totalTry: p.taxBaseTry,
      partners: split.map((s) => ({
        ...s,
        projectedIncomeTax: computeIncomeTax(new Decimal(s.amount).div(Math.max(dayOfYear, 30)).times(365)).tax,
      })),
    };
    notes.push({
      tone: "info",
      title: "Ortak bazında beyan",
      text: "Ortaklık kazancı dönem sonunda ortaklara payları oranında dağıtılır; her ortak kendi payını yıllık gelir vergisi beyannamesiyle (Mart) beyan eder.",
    });
  }

  if (company.missing.length > 0) {
    notes.unshift({
      tone: "warning",
      title: "Eksik şirket bilgisi",
      text: `${meta.short} için zorunlu alanlar eksik: ${company.missing.join(", ")}. Ayarlar → Şirket Bilgileri'nden tamamlayın.`,
    });
  }

  return {
    type: company.type,
    typeLabel: meta.label,
    period: { from, to: today, monthsElapsed },
    ytd: { incomeTry: p.incomeTry, expenseTry: p.expenseTry, profitTry: p.profitTry, kkegTry: p.kkegTry, taxBaseTry: p.taxBaseTry },
    projectedBaseTry,
    incomeTax,
    corporateTax,
    corporate,
    distribution,
    notes,
    missing: company.missing,
  };
}

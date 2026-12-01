import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { TaxCalendarList } from "@/components/tax/tax-calendar-list";
import { CompanyInsightsCard } from "@/components/tax/company-insights-card";
import { getActor } from "@/lib/active-company";
import { COMPANY_TYPE_META } from "@/lib/company-types";
import { formatDateTr } from "@/lib/labels";
import { getTaxCalendar } from "@/services/tax-calendar.service";
import { getCompanyInsights } from "@/services/company-insights.service";

export const metadata: Metadata = { title: "Vergi Takvimi" };

export default async function TaxCalendarPage() {
  const actor = await getActor();
  const [cal, insights] = await Promise.all([getTaxCalendar(actor, { days: 90, pastDays: 30 }), getCompanyInsights(actor)]);
  return (
    <>
      <PageHeader
        title="Vergi Takvimi"
        description={`${COMPANY_TYPE_META[cal.companyType].label} · ${formatDateTr(cal.today)} – ${formatDateTr(cal.to)} arası yükümlülükler. Hafta sonu ve resmi tatile denk gelen son günler bir sonraki iş gününe kaydırılır.`}
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <TaxCalendarList items={cal.items} canWrite={actor.role !== "VIEWER"} />
        <CompanyInsightsCard insights={insights} />
      </div>
    </>
  );
}

import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { getActor } from "@/lib/active-company";
import { getCompanyDetails } from "@/services/company.service";
import { CompanySettingsForm } from "./company-settings-form";

export const metadata: Metadata = { title: "Ayarlar" };

export default async function SettingsPage() {
  const actor = await getActor();
  const company = await getCompanyDetails(actor.companyId);
  return (
    <>
      <PageHeader title="Ayarlar" description="Şirket bilgileri, ortaklar ve türe özel mevzuat alanları" />
      <CompanySettingsForm company={company} canEdit={actor.role === "OWNER" || actor.role === "ADMIN"} />
    </>
  );
}

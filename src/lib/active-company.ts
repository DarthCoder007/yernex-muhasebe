import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getActiveCompanyCookie, requireUser } from "@/lib/auth/session";
import { listUserCompanies, type CompanySummary } from "@/services/company.service";
import type { Actor } from "@/services/context";

/**
 * Dashboard bağlamı: oturumdaki kullanıcı, üyesi olduğu şirketler ve aktif şirket.
 * Şirketi yoksa sihirbaza yönlendirir. Cookie'deki şirket üyelik listesinde
 * yoksa (çıkarılmış, silinmiş vb.) ilk şirkete düşer.
 */
export const getDashboardContext = cache(async () => {
  const user = await requireUser();
  // Yönetici geçici şifre ürettiyse önce şifre değiştirilmeli.
  if (user.mustChangePassword) redirect("/sifre-degistir");
  const companies = await listUserCompanies(user.id);
  if (companies.length === 0) redirect("/sirket-olustur");

  const cookieId = await getActiveCompanyCookie();
  const activeCompany = companies.find((c) => c.id === cookieId) ?? companies[0];
  return { user, companies, activeCompany };
});

/** Web katmanı (sayfa + server action) için servis aktörü: oturumdaki kullanıcı + aktif şirket. */
export async function getActor(): Promise<Actor & { role: CompanySummary["role"] }> {
  const { user, activeCompany } = await getDashboardContext();
  return { userId: user.id, companyId: activeCompany.id, role: activeCompany.role };
}

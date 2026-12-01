import type { Metadata } from "next";
import { forbidden } from "next/navigation";
import { ActivityIcon, Building2Icon, FileTextIcon, UsersIcon } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StaggerGroup, StaggerItem } from "@/components/motion/motion";
import { getDashboardContext } from "@/lib/active-company";
import { COMPANY_TYPE_META, COMPANY_TYPE_VALUES } from "@/lib/company-types";
import { getAdminOverview, listAdminCompanies, listAdminUsers } from "@/services/admin.service";
import { AdminUsersTable } from "./admin-users-table";
import { AdminCompaniesTable } from "./admin-companies-table";

export const metadata: Metadata = { title: "Sistem Yönetimi (Üstün Göz)" };

const ACTION_LABEL: Record<string, string> = {
  USER_SUSPEND: "Askıya aldı",
  USER_ACTIVATE: "Aktifleştirdi",
  SUPERADMIN_GRANT: "Süper admin yaptı",
  SUPERADMIN_REVOKE: "Süper admin yetkisini aldı",
  PASSWORD_RESET: "Geçici şifre üretti",
  COMPANY_AUDIT_VIEW: "Şirketi denetledi",
};

export default async function AdminPage() {
  const { user } = await getDashboardContext();
  if (!user.isSuperAdmin) forbidden();

  const [o, users, companies] = await Promise.all([
    getAdminOverview(user.id),
    listAdminUsers(user.id, { pageSize: 100 }),
    listAdminCompanies(user.id, { pageSize: 100 }),
  ]);

  const kpis = [
    { icon: UsersIcon, label: "Kullanıcılar", value: o.users.total, hint: `${o.users.active} aktif · ${o.users.suspended} askıda · ${o.users.superAdmins} süper admin` },
    {
      icon: Building2Icon,
      label: "Şirketler",
      value: o.companies.total,
      hint: COMPANY_TYPE_VALUES.map((t) => `${COMPANY_TYPE_META[t].short} ${o.companies.byType[t]}`).join(" · "),
    },
    { icon: FileTextIcon, label: "Toplam Fatura", value: o.invoices.total, hint: "Tüm şirketler" },
    { icon: ActivityIcon, label: "Aktif Oturum (24s)", value: o.activeSessions24h, hint: "Son 24 saatte görülen aktif kullanıcı" },
  ];

  return (
    <>
      <PageHeader title="Sistem Yönetimi (Üstün Göz)" description="Platform geneli kullanıcı, şirket ve güvenlik yönetimi" />
      <div className="space-y-6">
        <StaggerGroup className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-testid="admin-kpis">
          {kpis.map((k) => (
            <StaggerItem key={k.label}>
              <Card className="yx-edge h-full">
                <CardHeader className="flex flex-row items-center justify-between">
                  <CardTitle className="text-[11px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">{k.label}</CardTitle>
                  <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary ring-1 ring-primary/15">
                    <k.icon className="size-4" />
                  </span>
                </CardHeader>
                <CardContent>
                  <p className="text-[1.75rem] leading-tight font-semibold tabular-nums">{k.value.toLocaleString("tr-TR")}</p>
                  <p className="mt-2 text-xs text-muted-foreground">{k.hint}</p>
                </CardContent>
              </Card>
            </StaggerItem>
          ))}
        </StaggerGroup>

        <AdminUsersTable users={users.items} currentUserId={user.id} total={users.total} />

        <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
          <AdminCompaniesTable companies={companies.items} total={companies.total} />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Son Yönetici İşlemleri</CardTitle>
            </CardHeader>
            <CardContent>
              {o.recentActions.length === 0 ? (
                <p className="text-sm text-muted-foreground">Henüz işlem yok.</p>
              ) : (
                <ul className="space-y-2.5 text-sm">
                  {o.recentActions.map((a, i) => (
                    <li key={i} className="space-y-0.5">
                      <p>
                        <span className="font-medium">{a.actorEmail ?? "—"}</span> · {ACTION_LABEL[a.action] ?? a.action}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {a.targetUserEmail ?? a.targetCompanyName ?? ""} · {new Date(a.createdAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { forbidden, notFound } from "next/navigation";
import { ArrowLeftIcon, EyeIcon } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StaggerGroup, StaggerItem } from "@/components/motion/motion";
import { getDashboardContext } from "@/lib/active-company";
import { COMPANY_TYPE_META } from "@/lib/company-types";
import { ServiceError } from "@/lib/errors";
import { formatMoney } from "@/lib/money";
import { getCompanyAudit } from "@/services/admin.service";

export const metadata: Metadata = { title: "Şirket Denetimi · Üstün Göz" };

const ROLE_LABEL: Record<string, string> = { OWNER: "Sahip", ADMIN: "Yönetici", ACCOUNTANT: "Muhasebeci", VIEWER: "İzleyici" };

export default async function CompanyAuditPage({ params }: PageProps<"/admin/sirketler/[id]">) {
  const { id } = await params;
  const { user } = await getDashboardContext();
  if (!user.isSuperAdmin) forbidden();

  let audit: Awaited<ReturnType<typeof getCompanyAudit>>;
  try {
    audit = await getCompanyAudit(user.id, id);
  } catch (err) {
    if (err instanceof ServiceError && err.code === "NOT_FOUND") notFound();
    throw err;
  }
  const { company: c, dashboard: d, members } = audit;
  const meta = COMPANY_TYPE_META[c.type];

  const rows: [string, string][] = [
    ["Tür", meta.label],
    [c.taxIdType, c.taxNumber],
    ["Vergi dairesi", c.taxOffice],
    ["Ticaret sicil", c.tradeRegistryNo ?? "—"],
    ["MERSİS", c.mersisNo ?? "—"],
    ["Sermaye", c.capital ? formatMoney(c.capital) : "—"],
    ["e-Fatura", c.isEInvoiceUser ? "Evet" : "Hayır"],
  ];
  const kpis = [
    ["Net nakit", formatMoney(d.cash.netCashTry)],
    [d.vat.kind === "ODENECEK" ? "Ödenecek KDV" : "Devreden KDV", formatMoney(d.vat.amount)],
    ["Vadesi geçmiş alacak", `${formatMoney(d.overdue.amountTry)} (${d.overdue.count})`],
    ["Runway", d.burn.sustainable ? "Nakit üretiyor" : `${d.burn.runwayMonths ?? "-"} ay`],
  ];

  return (
    <>
      <PageHeader
        title={c.name}
        description="Salt okunur denetim görünümü — bu ekrandan veri değiştirilemez; görüntüleme yönetici kaydına işlenir."
        actions={
          <Link href="/admin" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeftIcon className="size-4" /> Üstün Göz
          </Link>
        }
      />
      <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-amber-500/12 px-3 py-1 text-xs font-medium text-amber-800 dark:text-amber-300" data-testid="audit-badge">
        <EyeIcon className="size-3.5" /> Denetim modu (salt okunur)
      </div>
      <div className="space-y-6">
        <StaggerGroup className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {kpis.map(([label, value]) => (
            <StaggerItem key={label}>
              <Card className="h-full">
                <CardContent className="space-y-1 pt-6">
                  <p className="text-[11px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">{label}</p>
                  <p className="text-xl font-semibold tabular-nums">{value}</p>
                </CardContent>
              </Card>
            </StaggerItem>
          ))}
        </StaggerGroup>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Şirket Kimliği</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-2 text-sm">
                {rows.map(([k, v]) => (
                  <div key={k} className="grid grid-cols-[9rem_1fr] gap-3">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="font-medium">{v}</dd>
                  </div>
                ))}
              </dl>
              {c.partners.length > 0 && (
                <div className="mt-4 space-y-1 border-t pt-3 text-sm">
                  {c.partners.map((p) => (
                    <p key={p.id}>
                      {p.kind === "ORTAK" ? "Ortak" : "YK"}: {p.name}
                      {p.sharePercent ? ` · %${p.sharePercent}` : ""}
                      {p.title ? ` · ${p.title}` : ""}
                    </p>
                  ))}
                </div>
              )}
              {c.missing.length > 0 && <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">Eksik zorunlu alanlar: {c.missing.join(", ")}</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Üyeler</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y text-sm">
                {members.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{m.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{m.email}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {ROLE_LABEL[m.role] ?? m.role}
                      {!m.isActive && " · askıda"}
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

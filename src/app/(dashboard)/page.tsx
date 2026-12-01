import type { Metadata } from "next";
import { ArrowDownLeftIcon, ArrowUpRightIcon, LandmarkIcon, PercentIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/layout/page-header";
import { getDashboardContext } from "@/lib/active-company";

export const metadata: Metadata = { title: "Genel Bakış" };

const KPIS = [
  { label: "Kasa & Banka Toplamı", icon: LandmarkIcon },
  { label: "Açık Alacaklar", icon: ArrowDownLeftIcon },
  { label: "Açık Borçlar", icon: ArrowUpRightIcon },
  { label: "Bu Ay Ödenecek KDV", icon: PercentIcon },
];

export default async function OverviewPage() {
  const { user, activeCompany } = await getDashboardContext();

  return (
    <>
      <PageHeader
        title={`Merhaba, ${user.name.split(" ")[0]}`}
        description={`${activeCompany.name} için finansal özet`}
      />
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {KPIS.map(({ label, icon: Icon }) => (
          <Card key={label}>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
              <Icon className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-semibold tabular-nums">₺0,00</p>
              <p className="mt-1 text-xs text-muted-foreground">Henüz hareket yok</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}

import type { Metadata } from "next";
import { ComingSoon, PageHeader } from "@/components/layout/page-header";

export const metadata: Metadata = { title: "Mali Müşavir Raporları" };

export default function Page() {
  return (
    <>
      <PageHeader title="Mali Müşavir Raporları" description="KDV, KKEG ve dönemsel raporlar" />
      <ComingSoon step={5}>KDV beyan özeti, KKEG listesi ve mali müşavire aktarılabilir dışa aktarımlar burada yer alacak.</ComingSoon>
    </>
  );
}

import type { Metadata } from "next";
import { ComingSoon, PageHeader } from "@/components/layout/page-header";

export const metadata: Metadata = { title: "Ayarlar" };

export default function Page() {
  return (
    <>
      <PageHeader title="Ayarlar" description="Şirket bilgileri, kullanıcılar ve tercihler" />
      <ComingSoon step={5}>Şirket bilgileri düzenleme, kullanıcı davet etme ve rol yönetimi burada yer alacak.</ComingSoon>
    </>
  );
}

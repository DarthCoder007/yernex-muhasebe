import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeftIcon } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { InvoiceForm } from "@/components/invoices/invoice-form";
import { getActor } from "@/lib/active-company";
import { todayIstanbul } from "@/lib/validations/common";
import { listContactOptions } from "@/services/contact.service";
import { getTcmbRates } from "@/services/exchange-rate.service";
import { listProjectOptions } from "@/services/project.service";

export const metadata: Metadata = { title: "Yeni Fatura" };

export default async function NewInvoicePage({ searchParams }: PageProps<"/satislar/yeni">) {
  const sp = await searchParams;
  const isPurchase = sp.yon === "alis";
  const actor = await getActor();
  if (actor.role === "VIEWER") redirect("/satislar");

  const [contacts, fx, projects] = await Promise.all([
    listContactOptions(actor, isPurchase ? "TEDARIKCI" : "MUSTERI"),
    getTcmbRates(),
    listProjectOptions(actor),
  ]);

  return (
    <>
      <Link
        href={isPurchase ? "/satislar?yon=alis" : "/satislar"}
        className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" /> Faturalar
      </Link>
      <PageHeader
        title={isPurchase ? "Alış Faturası Gir" : "Yeni Satış Faturası"}
        description={
          isPurchase
            ? "Tedarikçiden gelen faturayı numarasıyla kaydedin; KDV ve tevkifat otomatik hesaplanır."
            : "KDV, tevkifat ve stopaj satır bazında otomatik hesaplanır. Fatura numarası onayda atanır."
        }
      />
      <InvoiceForm
        key={isPurchase ? "alis" : "satis"}
        direction={isPurchase ? "ALIS" : "SATIS"}
        contacts={contacts}
        rates={fx.rates}
        today={todayIstanbul()}
        projects={projects}
        initialProjectId={typeof sp.proje === "string" ? sp.proje : undefined}
      />
    </>
  );
}

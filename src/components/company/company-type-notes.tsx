import { InfoIcon } from "lucide-react";
import type { CompanyTypeValue } from "@/lib/company-types";
import { CORPORATE_TAX_RATE, INCOME_TAX_BRACKETS, INCOME_TAX_YEAR } from "@/lib/tax/income-tax";

const fmt = (n: number) => n.toLocaleString("tr-TR");

/** Şirket türüne göre kısa mevzuat notları (sihirbaz + ayarlar). */
export function CompanyTypeNotes({ type }: { type: CompanyTypeValue }) {
  const notes: { title: string; text: string }[] = [];
  if (type === "SAHIS") {
    const brackets = INCOME_TAX_BRACKETS.map(([upper, rate], i) => {
      const lower = i === 0 ? 0 : INCOME_TAX_BRACKETS[i - 1][0]!;
      return upper === null ? `${fmt(lower)} TL üzeri %${rate}` : `${fmt(upper)} TL'ye kadar %${rate}`;
    }).join(" · ");
    notes.push(
      { title: `Gelir vergisi (${INCOME_TAX_YEAR})`, text: `Ticari kazanç artan oranlı tarifeyle vergilendirilir: ${brackets}. Panelde yıl sonu tahmini dilim gösterilir.` },
      { title: "Bağ-Kur", text: "4/b prim borcu her ayın son gününe kadar ödenir; vergi takviminde hatırlatılır ve \"SGK / Bağ-Kur Primleri\" kategorisi açılır." },
      { title: "Genç girişimci", text: "29 yaşını doldurmamış ve ilk kez işe başlayanlar için GVK 20/A kazanç istisnası ve 1 yıl Bağ-Kur desteği bulunur." },
    );
  }
  if (type === "LIMITED" || type === "ANONIM") {
    notes.push(
      { title: "Kurumlar vergisi", text: `Kurum kazancı üzerinden %${CORPORATE_TAX_RATE} karşılık panelde YBB olarak hesaplanır; geçici vergi %${CORPORATE_TAX_RATE}.` },
      {
        title: "Huzur hakkı / ortaklar cari",
        text: "\"Huzur Hakkı\" gider kategorisi eklenir. Ortaklar cari (131/331) gider değil bilanço hesabıdır; ortakla para hareketlerini virman/cari olarak izleyin.",
      },
    );
  }
  if (type === "ANONIM") notes.push({ title: "Yönetim kurulu", text: "YK üyeleri ve sermaye A.Ş. özetinde gösterilir; huzur hakları muhtasarda stopaja tabidir." });
  if (type === "ORTAKLIK") {
    notes.push({
      title: "Kâr/zarar dağılımı",
      text: "Dönem kazancı ortakların pay oranlarına göre otomatik dağıtılır; her ortak kendi payını Mart'ta gelir vergisi beyannamesiyle beyan eder.",
    });
  }
  return (
    <ul className="grid gap-2" data-testid="type-notes">
      {notes.map((n) => (
        <li key={n.title} className="flex gap-2 rounded-lg border bg-muted/30 p-3 text-xs leading-relaxed">
          <InfoIcon className="mt-0.5 size-3.5 shrink-0 text-primary" />
          <span>
            <span className="font-medium">{n.title}: </span>
            <span className="text-muted-foreground">{n.text}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

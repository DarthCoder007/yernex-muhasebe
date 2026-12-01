/**
 * Türkiye vergi takvimi — saf fonksiyonlar (DB yok; birim testleriyle doğrulanır).
 * Tarihler "YYYY-MM-DD" takvim günü olarak, saat diliminden bağımsız (UTC) hesaplanır.
 *
 * Kurallar:
 *  - Muhtasar ve Prim Hizmet Beyannamesi: her ayın 26'sı (önceki ay).
 *  - KDV beyannamesi + ödemesi: her ayın 28'i (önceki ay).
 *  - SGK / Bağ-Kur prim ödemesi: her ayın son günü.
 *  - Geçici vergi: Şubat, Mayıs, Ağustos, Kasım 17'si (önceki çeyrek; Şubat = önceki yılın 4. dönemi —
 *    7566 sayılı Kanunla 4. dönem yeniden getirildi).
 *  - Yıllık: SAHIS/ORTAKLIK → Gelir Vergisi 31 Mart; LIMITED/ANONIM → Kurumlar Vergisi 30 Nisan.
 *  - Son gün hafta sonuna veya sabit tarihli resmi tatile denk gelirse izleyen ilk iş gününe kayar
 *    (VUK md. 18). Dini bayramlar her yıl değiştiği için bu listede yoktur.
 */
import type { CompanyTypeValue } from "@/lib/company-types";

export type ObligationKind = "MUHTASAR" | "KDV" | "SGK" | "GECICI" | "YILLIK_GV" | "YILLIK_KV";

export type Obligation = {
  /** Kalıcı anahtar — "Ödendi" işareti bununla saklanır. */
  key: string;
  kind: ObligationKind;
  title: string;
  description: string;
  /** Beyan/ödeme döneminin etiketi: "Kasım 2026", "2026 / 3. dönem", "2026 yılı" */
  periodLabel: string;
  /** Tutar hesabı için dönem aralığı (geçici vergide yıl başından kümülatif). */
  periodFrom: string;
  periodTo: string;
  /** Kanuni son gün ve (gerekirse) iş gününe kaydırılmış son gün. */
  legalDueDate: string;
  dueDate: string;
  shifted: boolean;
};

const MONTHS_TR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

/** Sabit tarihli resmi tatiller (AA-GG). */
export const FIXED_HOLIDAYS = ["01-01", "04-23", "05-01", "05-19", "07-15", "08-30", "10-29"] as const;

const pad = (n: number) => String(n).padStart(2, "0");
const toIso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const fromIso = (s: string) => new Date(`${s}T00:00:00Z`);

export function addDays(iso: string, n: number) {
  const d = fromIso(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toIso(d);
}

export function daysBetween(fromIso_: string, toIso_: string) {
  return Math.round((fromIso(toIso_).getTime() - fromIso(fromIso_).getTime()) / 86_400_000);
}

export function isBusinessDay(iso: string) {
  const dow = fromIso(iso).getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !(FIXED_HOLIDAYS as readonly string[]).includes(iso.slice(5));
}

/** Hafta sonu / resmi tatil → izleyen ilk iş günü (ör. Cumartesi, Pazar → Pazartesi). */
export function shiftToBusinessDay(iso: string) {
  let d = iso;
  while (!isBusinessDay(d)) d = addDays(d, 1);
  return d;
}

export function lastDayOfMonth(year: number, month: number) {
  return toIso(new Date(Date.UTC(year, month, 0)));
}

const ym = (year: number, month: number) => `${year}-${pad(month)}`;
const prevMonth = (year: number, month: number) => (month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 });
const monthLabelTr = (year: number, month: number) => `${MONTHS_TR[month - 1]} ${year}`;

function make(
  o: Omit<Obligation, "dueDate" | "shifted">,
): Obligation {
  const dueDate = shiftToBusinessDay(o.legalDueDate);
  return { ...o, dueDate, shifted: dueDate !== o.legalDueDate };
}

/** Bir ayda son günü düşen yükümlülükler. */
export function obligationsDueInMonth(type: CompanyTypeValue, year: number, month: number): Obligation[] {
  const out: Obligation[] = [];
  const p = prevMonth(year, month);
  const pKey = ym(p.year, p.month);
  const pFrom = `${pKey}-01`;
  const pTo = lastDayOfMonth(p.year, p.month);

  out.push(
    make({
      key: `MUHTASAR:${pKey}`,
      kind: "MUHTASAR",
      title: "Muhtasar ve Prim Hizmet Beyannamesi",
      description: "Stopaj (kira, serbest meslek, huzur hakkı vb.) ve SGK bildirimleri — beyan ve ödeme.",
      periodLabel: monthLabelTr(p.year, p.month),
      periodFrom: pFrom,
      periodTo: pTo,
      legalDueDate: `${ym(year, month)}-26`,
    }),
    make({
      key: `KDV:${pKey}`,
      kind: "KDV",
      title: "KDV Beyannamesi ve Ödemesi",
      description: "1 No'lu KDV beyannamesi; hesaplanan − indirilecek KDV.",
      periodLabel: monthLabelTr(p.year, p.month),
      periodFrom: pFrom,
      periodTo: pTo,
      legalDueDate: `${ym(year, month)}-28`,
    }),
  );

  const bagkur = type === "SAHIS" || type === "ORTAKLIK";
  out.push(
    make({
      key: `SGK:${ym(year, month)}`,
      kind: "SGK",
      title: bagkur ? "Bağ-Kur Prim Ödemesi" : "SGK Prim Ödemesi",
      description: bagkur
        ? "İşletme sahibi/ortakların aylık Bağ-Kur (4/b) primi; çalışan varsa önceki ayın SGK primleri de bu gün ödenir."
        : "Önceki ayın işçi/işveren SGK primleri; şirket ortakları/müdürleri için Bağ-Kur primi.",
      periodLabel: monthLabelTr(year, month),
      periodFrom: `${ym(year, month)}-01`,
      periodTo: lastDayOfMonth(year, month),
      legalDueDate: lastDayOfMonth(year, month),
    }),
  );

  // Geçici vergi: Şubat (önceki yıl 4. dönem), Mayıs (1.), Ağustos (2.), Kasım (3.)
  const quarterByMonth: Record<number, { y: number; q: number }> = {
    2: { y: year - 1, q: 4 },
    5: { y: year, q: 1 },
    8: { y: year, q: 2 },
    11: { y: year, q: 3 },
  };
  const gq = quarterByMonth[month];
  if (gq) {
    out.push(
      make({
        key: `GECICI:${gq.y}-Q${gq.q}`,
        kind: "GECICI",
        title: "Geçici Vergi Beyannamesi",
        description:
          COMPANY_ANNUAL[type] === "KURUMLAR"
            ? "Kurum kazancı üzerinden yıl başından kümülatif %25 geçici vergi; önceki dönemler mahsup edilir."
            : "Ticari kazanç üzerinden yıl başından kümülatif %15 geçici vergi; önceki dönemler mahsup edilir.",
        periodLabel: `${gq.y} / ${gq.q}. dönem`,
        periodFrom: `${gq.y}-01-01`,
        periodTo: lastDayOfMonth(gq.y, gq.q * 3),
        legalDueDate: `${ym(year, month)}-17`,
      }),
    );
  }

  if (month === 3 && COMPANY_ANNUAL[type] === "GELIR") {
    out.push(
      make({
        key: `YILLIK_GV:${year - 1}`,
        kind: "YILLIK_GV",
        title: "Yıllık Gelir Vergisi Beyannamesi",
        description:
          type === "ORTAKLIK"
            ? "Ortaklık kazancı ortaklara payları oranında dağıtılır; her ortak kendi payını beyan eder. 1. taksit ödemesi."
            : "Ticari kazancın yıllık beyanı ve 1. taksit ödemesi (Mart); 2. taksit Temmuz sonu.",
        periodLabel: `${year - 1} yılı`,
        periodFrom: `${year - 1}-01-01`,
        periodTo: `${year - 1}-12-31`,
        legalDueDate: `${ym(year, 3)}-31`,
      }),
    );
  }
  if (month === 4 && COMPANY_ANNUAL[type] === "KURUMLAR") {
    out.push(
      make({
        key: `YILLIK_KV:${year - 1}`,
        kind: "YILLIK_KV",
        title: "Kurumlar Vergisi Beyannamesi",
        description: "Yıllık kurum kazancı üzerinden %25 kurumlar vergisi; yıl içi geçici vergiler mahsup edilir.",
        periodLabel: `${year - 1} yılı`,
        periodFrom: `${year - 1}-01-01`,
        periodTo: `${year - 1}-12-31`,
        legalDueDate: `${ym(year, 4)}-30`,
      }),
    );
  }
  return out;
}

const COMPANY_ANNUAL: Record<CompanyTypeValue, "GELIR" | "KURUMLAR"> = {
  SAHIS: "GELIR",
  ORTAKLIK: "GELIR",
  LIMITED: "KURUMLAR",
  ANONIM: "KURUMLAR",
};

/** [from, to] aralığında (kaydırılmış) son günü olan yükümlülükler, tarih sırasıyla. */
export function generateObligations(type: CompanyTypeValue, from: string, to: string): Obligation[] {
  const out: Obligation[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const endY = Number(to.slice(0, 4));
  const endM = Number(to.slice(5, 7));
  // Kaydırma bir sonraki aya taşıyabilir → bir ay öncesinden başla.
  ({ year: y, month: m } = prevMonth(y, m));
  while (y < endY || (y === endY && m <= endM)) {
    for (const o of obligationsDueInMonth(type, y, m)) {
      if (o.dueDate >= from && o.dueDate <= to) out.push(o);
    }
    m += 1;
    if (m === 13) {
      m = 1;
      y += 1;
    }
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.key.localeCompare(b.key));
}

/**
 * Finansal risk motoru — SAF fonksiyonlar (veritabanı / ağ yok, birim testlenebilir).
 *
 * Dört bileşen 0–100 arası puanlanır (0 = çok sağlıklı, 100 = kritik) ve ağırlıklı ortalama
 * genel skoru verir:
 *   NAKİT     %35 — runway (nakit ömrü): < 1 ay 100 · < 3 ay 80 · < 6 ay 45 · < 12 ay 20
 *   TAHSİLAT  %25 — vadesi geçmiş / açık alacak: > %50 100 · > %25 70 (uyarı eşiği) · > %10 35
 *   VERGİ     %20 — 15 gün içindeki vergi ödemeleri / net nakit: > 1 100 · > %50 70 · > %25 40
 *   GİDER     %20 — max(KKEG / toplam gider, son dönem gider artışı)
 * Bir bileşen ≥ 90 ise seviye en az HIGH olur (tek bir ölümcül risk ortalamada kaybolmasın).
 */
import { Decimal, formatMoney } from "@/lib/money";

export type RiskLevelValue = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type RiskComponentKey = "CASH" | "COLLECTION" | "TAX" | "EXPENSE";
export type RiskSeverity = "info" | "warning" | "critical";

export type RiskInputs = {
  /** Kasa + banka + POS + kredi kartı (TL) */
  netCashTry: string;
  /** Son 3 tam ay ortalaması (report.service BurnRunway) */
  sustainable: boolean;
  runwayMonths: string | null;
  monthlyNetBurnTry: string;
  avgExpenseTry: string;
  /** Açık (tahsil edilmemiş) satış faturaları ve bunların vadesi geçmiş kısmı */
  openReceivablesTry: string;
  overdueReceivablesTry: string;
  overdueReceivablesCount: number;
  /** Ufuk içindeki ödenecek vergi tutarları (tamamlanmamış) */
  upcomingTaxTry: string;
  upcomingTaxCount: number;
  /** Son günü geçmiş ama "Ödendi" işaretlenmemiş kalemler */
  overdueTaxCount: number;
  taxHorizonDays: number;
  /** Yılbaşından bugüne KKEG ve toplam gider */
  kkegTry: string;
  totalExpenseYtdTry: string;
  /** KKEG'nin vergi etkisi için oran (kurumlar %25, şahıs/ortaklık için tahmini dilim) */
  kkegTaxRate: number;
  /** Son dönem gideri ve aynı uzunluktaki önceki dönemlerin ortalaması */
  recentExpenseTry: string;
  baselineExpenseTry: string;
  recentWindowLabel: string;
};

export type RiskComponent = {
  key: RiskComponentKey;
  label: string;
  weight: number;
  score: number;
  level: RiskLevelValue;
  /** Kartta büyük gösterilen değer: "2,4 ay", "%38", … */
  headline: string;
  detail: string;
};

export type RiskFinding = { key: RiskComponentKey; severity: RiskSeverity; title: string; detail: string };

export type RiskRecommendation = {
  priority: number;
  key: RiskComponentKey | "GENERAL";
  severity: RiskSeverity;
  title: string;
  detail: string;
  /** Tavsiyenin uygulanacağı ekran */
  href: string;
};

export type RiskAssessment = {
  score: number;
  level: RiskLevelValue;
  components: RiskComponent[];
  findings: RiskFinding[];
  recommendations: RiskRecommendation[];
};

export const RISK_WEIGHTS: Record<RiskComponentKey, number> = { CASH: 0.35, COLLECTION: 0.25, TAX: 0.2, EXPENSE: 0.2 };

export const RISK_LEVEL_META: Record<RiskLevelValue, { label: string; description: string }> = {
  LOW: { label: "Düşük Risk", description: "Finansal görünüm sağlıklı." },
  MEDIUM: { label: "Orta Risk", description: "İzlenmesi gereken noktalar var." },
  HIGH: { label: "Yüksek Risk", description: "Kısa vadede aksiyon gerekiyor." },
  CRITICAL: { label: "Kritik Risk", description: "Nakit ve yükümlülükler acil müdahale gerektiriyor." },
};

const LEVELS: RiskLevelValue[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

export function levelForScore(score: number): RiskLevelValue {
  if (score >= 75) return "CRITICAL";
  if (score >= 50) return "HIGH";
  if (score >= 25) return "MEDIUM";
  return "LOW";
}

const d = (v: Decimal.Value) => new Decimal(v || 0);
const pct = (ratio: Decimal) => `%${ratio.mul(100).toDecimalPlaces(0).toString()}`;
const money = (v: Decimal.Value) => formatMoney(v);
const months = (v: Decimal.Value) => `${new Decimal(v).toDecimalPlaces(1, Decimal.ROUND_DOWN).toFixed(1).replace(".", ",")} ay`;

// -----------------------------------------------------------------------------
// Bileşen puanları
// -----------------------------------------------------------------------------

export function scoreCash(i: Pick<RiskInputs, "netCashTry" | "sustainable" | "runwayMonths">): number {
  if (i.sustainable || i.runwayMonths === null) return d(i.netCashTry).lt(0) ? 60 : 0;
  const r = Number(i.runwayMonths);
  if (r < 1) return 100;
  if (r < 3) return 80;
  if (r < 6) return 45;
  if (r < 12) return 20;
  return 5;
}

export function overdueRatio(i: Pick<RiskInputs, "openReceivablesTry" | "overdueReceivablesTry">): Decimal {
  const open = d(i.openReceivablesTry);
  return open.lte(0) ? new Decimal(0) : Decimal.min(d(i.overdueReceivablesTry).div(open), 1);
}

export function scoreCollection(i: Pick<RiskInputs, "openReceivablesTry" | "overdueReceivablesTry">): number {
  const r = overdueRatio(i);
  if (r.gt(0.5)) return 100;
  if (r.gt(0.25)) return 70;
  if (r.gt(0.1)) return 35;
  if (r.gt(0)) return 15;
  return 0;
}

/** Vergi ödemelerinin net nakde oranı; nakit ≤ 0 iken ödeme varsa null (sonsuz baskı). */
export function taxPressureRatio(i: Pick<RiskInputs, "upcomingTaxTry" | "netCashTry">): Decimal | null {
  const tax = d(i.upcomingTaxTry);
  if (tax.lte(0)) return new Decimal(0);
  const cash = d(i.netCashTry);
  return cash.lte(0) ? null : tax.div(cash);
}

export function scoreTax(i: Pick<RiskInputs, "upcomingTaxTry" | "netCashTry" | "overdueTaxCount">): number {
  const r = taxPressureRatio(i);
  let s: number;
  if (r === null || r.gt(1)) s = 100;
  else if (r.gt(0.5)) s = 70;
  else if (r.gt(0.25)) s = 40;
  else if (r.gt(0.1)) s = 20;
  else s = r.gt(0) ? 5 : 0;
  return i.overdueTaxCount > 0 ? Math.max(s, 60) : s;
}

export function kkegRatio(i: Pick<RiskInputs, "kkegTry" | "totalExpenseYtdTry">): Decimal {
  const total = d(i.totalExpenseYtdTry);
  return total.lte(0) ? new Decimal(0) : d(i.kkegTry).div(total);
}

/** Son dönem gider artışı (0.4 = %40). Önceki dönem verisi yoksa null. */
export function expenseSpike(i: Pick<RiskInputs, "recentExpenseTry" | "baselineExpenseTry">): Decimal | null {
  const base = d(i.baselineExpenseTry);
  if (base.lte(0)) return null;
  return d(i.recentExpenseTry).div(base).minus(1);
}

export function scoreExpense(i: Pick<RiskInputs, "kkegTry" | "totalExpenseYtdTry" | "recentExpenseTry" | "baselineExpenseTry">): number {
  const k = kkegRatio(i);
  const kScore = k.gt(0.2) ? 70 : k.gt(0.1) ? 40 : k.gt(0.05) ? 20 : 0;
  const sp = expenseSpike(i);
  const sScore = sp === null ? 0 : sp.gt(0.5) ? 70 : sp.gt(0.25) ? 40 : sp.gt(0.1) ? 15 : 0;
  return Math.max(kScore, sScore);
}

// -----------------------------------------------------------------------------
// Genel değerlendirme
// -----------------------------------------------------------------------------

export function assessRisk(i: RiskInputs): RiskAssessment {
  const cash = d(i.netCashTry);
  const burn = d(i.monthlyNetBurnTry);
  const avgExpense = d(i.avgExpenseTry);
  const open = d(i.openReceivablesTry);
  const overdue = d(i.overdueReceivablesTry);
  const tax = d(i.upcomingTaxTry);
  const kkeg = d(i.kkegTry);
  const oRatio = overdueRatio(i);
  const tRatio = taxPressureRatio(i);
  const kRatio = kkegRatio(i);
  const spike = expenseSpike(i);

  const scores: Record<RiskComponentKey, number> = {
    CASH: scoreCash(i),
    COLLECTION: scoreCollection(i),
    TAX: scoreTax(i),
    EXPENSE: scoreExpense(i),
  };

  const components: RiskComponent[] = [
    {
      key: "CASH",
      label: "Nakit Ömrü (Runway)",
      weight: RISK_WEIGHTS.CASH,
      score: scores.CASH,
      level: levelForScore(scores.CASH),
      headline: i.sustainable || i.runwayMonths === null ? (cash.lt(0) ? "Eksi bakiye" : "Sürdürülebilir") : months(i.runwayMonths),
      detail: i.sustainable
        ? `Son 3 ayda nakit üretiliyor. Net nakit ${money(cash)}.`
        : `Aylık net yakım ${money(burn)} · net nakit ${money(cash)}.`,
    },
    {
      key: "COLLECTION",
      label: "Tahsilat Gecikmesi",
      weight: RISK_WEIGHTS.COLLECTION,
      score: scores.COLLECTION,
      level: levelForScore(scores.COLLECTION),
      headline: open.lte(0) ? "Açık alacak yok" : pct(oRatio),
      detail: open.lte(0)
        ? "Tahsil edilmemiş satış faturası yok."
        : `Açık alacak ${money(open)}; bunun ${money(overdue)} kısmı (${i.overdueReceivablesCount} fatura) vadesi geçmiş.`,
    },
    {
      key: "TAX",
      label: "Vergi & Yükümlülük Baskısı",
      weight: RISK_WEIGHTS.TAX,
      score: scores.TAX,
      level: levelForScore(scores.TAX),
      headline: tax.lte(0) ? "Ödeme yok" : tRatio === null ? "Nakit yetersiz" : `Nakdin ${pct(tRatio)}`,
      detail:
        (tax.lte(0)
          ? `Önümüzdeki ${i.taxHorizonDays} günde tutarı hesaplanan vergi ödemesi yok.`
          : `Önümüzdeki ${i.taxHorizonDays} günde ${i.upcomingTaxCount} kalem · ${money(tax)} vergi ödemesi.`) +
        (i.overdueTaxCount > 0 ? ` Son günü geçmiş ${i.overdueTaxCount} kalem "Ödendi" işaretlenmemiş.` : ""),
    },
    {
      key: "EXPENSE",
      label: "KKEG & Gider Sapması",
      weight: RISK_WEIGHTS.EXPENSE,
      score: scores.EXPENSE,
      level: levelForScore(scores.EXPENSE),
      headline: spike !== null && spike.gt(0.25) ? `Gider +${pct(spike)}` : `KKEG ${pct(kRatio)}`,
      detail: `YBB KKEG ${money(kkeg)} (giderlerin ${pct(kRatio)}'i).${
        spike === null
          ? " Karşılaştırma için önceki dönem gideri yok."
          : ` ${i.recentWindowLabel} gider ${money(i.recentExpenseTry)}, önceki ortalama ${money(i.baselineExpenseTry)} (${spike.gte(0) ? "+" : "−"}${pct(spike.abs())}).`
      }`,
    },
  ];

  const raw = components.reduce((acc, c) => acc + c.score * c.weight, 0);
  const score = Math.max(0, Math.min(100, Math.round(raw)));
  let level = levelForScore(score);
  if (Math.max(...components.map((c) => c.score)) >= 90 && LEVELS.indexOf(level) < LEVELS.indexOf("HIGH")) level = "HIGH";

  // ---------------------------------------------------------------------------
  // Bulgular + tavsiye reçetesi (rakamlara dayalı)
  // ---------------------------------------------------------------------------
  const findings: RiskFinding[] = [];
  const recs: Omit<RiskRecommendation, "priority">[] = [];
  const sev = (s: number): RiskSeverity => (s >= 80 ? "critical" : s >= 40 ? "warning" : "info");

  if (scores.CASH >= 45) {
    const runway = i.runwayMonths ?? "0";
    findings.push({
      key: "CASH",
      severity: sev(scores.CASH),
      title: Number(runway) < 3 ? `Nakit ömrü ${months(runway)} — 3 ayın altında` : `Nakit ömrü ${months(runway)}`,
      detail: `Mevcut ${money(cash)} nakit, aylık ${money(burn)} net yakımla tükeniyor.`,
    });
    // Runway'i 6 aya çıkarmak için gereken ek nakit veya yakım azaltımı
    const targetMonths = 6;
    const neededCash = Decimal.max(burn.mul(targetMonths).minus(cash), 0);
    const targetBurn = cash.gt(0) ? cash.div(targetMonths) : new Decimal(0);
    const cut = Decimal.max(burn.minus(targetBurn), 0);
    const cutPct = avgExpense.gt(0) ? cut.div(avgExpense) : null;
    recs.push({
      key: "CASH",
      severity: sev(scores.CASH),
      title: "Nakit ömrünü 6 aya çıkarın",
      detail:
        `Runway'i 6 aya taşımak için ${money(neededCash)} ek nakit (tahsilat, finansman veya sermaye) ya da aylık yakımı ` +
        `${money(cut)} azaltmak gerekiyor${cutPct ? ` (aylık giderlerin ~${pct(cutPct)}'i)` : ""}. Ertelenebilir yatırım ve abonelik giderlerini önceliklendirin.`,
      href: "/giderler",
    });
  } else if (scores.CASH === 60) {
    findings.push({ key: "CASH", severity: "warning", title: "Net nakit eksi bakiyede", detail: `Net nakit ${money(cash)}; kredi kartı borcu likit varlıkları aşıyor.` });
    recs.push({
      key: "CASH",
      severity: "warning",
      title: "Kart borcunu kapatacak nakit planı yapın",
      detail: `Net nakit ${money(cash)}. Kart borcunu faiz işlemeden kapatmak için en az ${money(cash.abs())} tahsilat veya virman planlayın.`,
      href: "/kasa-banka",
    });
  }

  if (scores.COLLECTION >= 35) {
    const target = Decimal.max(overdue.minus(open.mul(0.25)), 0);
    findings.push({
      key: "COLLECTION",
      severity: oRatio.gt(0.5) ? "critical" : oRatio.gt(0.25) ? "warning" : "info",
      title: `Vadesi geçmiş alacak oranı ${pct(oRatio)}${oRatio.gt(0.25) ? " (> %25 uyarı eşiği)" : ""}`,
      detail: `${i.overdueReceivablesCount} faturada ${money(overdue)} tahsil edilmemiş.`,
    });
    const runwayGain = !i.sustainable && burn.gt(0) ? ` Bu tutarın tamamının tahsili nakit ömrünü yaklaşık ${months(overdue.div(burn))} uzatır.` : "";
    recs.push({
      key: "COLLECTION",
      severity: oRatio.gt(0.5) ? "critical" : "warning",
      title: "Gecikmiş alacakları tahsil edin",
      detail:
        (target.gt(0)
          ? `Oranı %25'in altına indirmek için en az ${money(target)} tahsilat gerekiyor. `
          : `Gecikmiş ${money(overdue)} için hatırlatma gönderin. `) +
        `En eski vadeden başlayarak müşterilere hatırlatma yapın, gerekirse taksitlendirme veya erken ödeme iskontosu önerin.${runwayGain}`,
      href: "/satislar?durum=gecikmis",
    });
  }

  if (scores.TAX >= 40 && tax.gt(0)) {
    const shortfall = Decimal.max(tax.minus(cash), 0);
    findings.push({
      key: "TAX",
      severity: sev(scores.TAX),
      title:
        tRatio === null || tRatio.gt(1)
          ? `${i.taxHorizonDays} gün içindeki vergi ödemeleri nakdi aşıyor`
          : `${i.taxHorizonDays} gün içindeki vergiler nakdin ${pct(tRatio)}'i`,
      detail: `${money(tax)} vergi ödemesi · net nakit ${money(cash)}${i.overdueTaxCount > 0 ? ` · ${i.overdueTaxCount} kalem gecikmiş` : ""}.`,
    });
    recs.push({
      key: "TAX",
      severity: sev(scores.TAX),
      title: "Vergi ödemesi için karşılık ayırın",
      detail:
        (shortfall.gt(0)
          ? `Son ödeme günlerine kadar ${money(shortfall)} nakit açığı var; önce bu tutarı tahsil edin veya finanse edin. `
          : `${money(tax)} tutarı ayrı bir hesapta vergi karşılığı olarak bloke edin. `) +
        "Gecikme zammı KKEG'dir ve ayrıca vergi yükü yaratır; ödenen kalemleri Vergi Takvimi'nde işaretleyin.",
      href: "/vergi-takvimi",
    });
  } else if (i.overdueTaxCount > 0) {
    findings.push({
      key: "TAX",
      severity: "warning",
      title: `Son günü geçmiş ${i.overdueTaxCount} vergi kalemi açık`,
      detail: `Önümüzdeki ${i.taxHorizonDays} günde tutarı hesaplanan ödeme yok; gecikmiş kalemler "Ödendi" işaretlenmemiş.`,
    });
    recs.push({
      key: "TAX",
      severity: "warning",
      title: "Gecikmiş vergi kalemlerini kontrol edin",
      detail: `${i.overdueTaxCount} kalemin son günü geçmiş görünüyor. Ödendiyse Vergi Takvimi'nde "Ödendi" olarak işaretleyin.`,
      href: "/vergi-takvimi",
    });
  }

  if (kRatio.gt(0.1)) {
    const extraTax = kkeg.mul(i.kkegTaxRate);
    findings.push({
      key: "EXPENSE",
      severity: kRatio.gt(0.2) ? "warning" : "info",
      title: `KKEG giderlerin ${pct(kRatio)}'i`,
      detail: `Yılbaşından bu yana ${money(kkeg)} KKEG; vergi matrahına eklenir.`,
    });
    recs.push({
      key: "EXPENSE",
      severity: kRatio.gt(0.2) ? "warning" : "info",
      title: "Kanunen kabul edilmeyen giderleri azaltın",
      detail: `${money(kkeg)} KKEG yaklaşık ${money(extraTax)} ek vergi yükü yaratır (%${Math.round(i.kkegTaxRate * 100)} oranla). Belgesiz harcama, ceza ve gecikme zamlarını azaltın; gideri belgeye bağlayın.`,
      href: "/giderler",
    });
  }
  if (spike !== null && spike.gt(0.25)) {
    const excess = d(i.recentExpenseTry).minus(i.baselineExpenseTry);
    findings.push({
      key: "EXPENSE",
      severity: spike.gt(0.5) ? "warning" : "info",
      title: `Ani gider artışı: +${pct(spike)}`,
      detail: `${i.recentWindowLabel} gider ${money(i.recentExpenseTry)}; önceki dönem ortalaması ${money(i.baselineExpenseTry)}.`,
    });
    recs.push({
      key: "EXPENSE",
      severity: spike.gt(0.5) ? "warning" : "info",
      title: "Gider artışının kaynağını inceleyin",
      detail: `Ortalamanın ${money(excess)} üzerinde harcama var. Tek seferlik mi (demirbaş, yıllık ödeme) yoksa kalıcı mı ayırın; kalıcıysa bütçeyi güncelleyin.`,
      href: "/giderler",
    });
  }

  if (recs.length === 0) {
    recs.push({
      key: "GENERAL",
      severity: "info",
      title: "Finansal görünüm sağlıklı — tamponu koruyun",
      detail: i.sustainable
        ? "Şirket son 3 ayda nakit üretiyor. En az 3 aylık gider kadar nakit tamponu tutup fazlasını değerlendirmeyi düşünün."
        : `Nakit ömrü ${months(i.runwayMonths ?? "0")}. Aylık yakımı izlemeye devam edin; 6 ayın altına inerse aksiyon alın.`,
      href: "/",
    });
  }

  const rank: Record<RiskSeverity, number> = { critical: 0, warning: 1, info: 2 };
  const recommendations = recs
    .map((r, idx) => ({ r, idx, s: r.key === "GENERAL" ? 0 : scores[r.key] }))
    .sort((a, b) => rank[a.r.severity] - rank[b.r.severity] || b.s - a.s || a.idx - b.idx)
    .map(({ r }, n) => ({ ...r, priority: n + 1 }));
  findings.sort((a, b) => rank[a.severity] - rank[b.severity]);

  return { score, level, components, findings, recommendations };
}

// -----------------------------------------------------------------------------
// Dönem etiketleri
// -----------------------------------------------------------------------------

const MONTHS_TR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

function addDaysIso(iso: string, n: number) {
  const t = new Date(`${iso}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

export type RiskPeriod = { type: "WEEKLY" | "MONTHLY"; label: string; title: string; from: string; to: string };

/** ISO 8601 hafta (Pazartesi başlar): "2026-W49". */
export function weeklyPeriod(todayIso: string): RiskPeriod {
  const t = new Date(`${todayIso}T00:00:00Z`);
  const dow = (t.getUTCDay() + 6) % 7; // 0 = Pazartesi
  const monday = addDaysIso(todayIso, -dow);
  const thursday = new Date(`${addDaysIso(monday, 3)}T00:00:00Z`);
  const year = thursday.getUTCFullYear();
  const jan1 = Date.UTC(year, 0, 1);
  const week = Math.floor((thursday.getTime() - jan1) / 86_400_000 / 7) + 1;
  const sunday = addDaysIso(monday, 6);
  const fmt = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
  return {
    type: "WEEKLY",
    label: `${year}-W${String(week).padStart(2, "0")}`,
    title: `${year} · ${week}. hafta (${fmt(monday)}–${fmt(sunday)})`,
    from: monday,
    to: sunday,
  };
}

export function monthlyPeriod(todayIso: string): RiskPeriod {
  const [y, m] = todayIso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { type: "MONTHLY", label: todayIso.slice(0, 7), title: `${MONTHS_TR[m - 1]} ${y}`, from: `${todayIso.slice(0, 7)}-01`, to: last };
}

export function periodTitle(type: "WEEKLY" | "MONTHLY", label: string) {
  if (type === "MONTHLY") {
    const [y, m] = label.split("-").map(Number);
    return `${MONTHS_TR[m - 1]} ${y}`;
  }
  const [y, w] = label.split("-W");
  return `${y} · ${Number(w)}. hafta`;
}

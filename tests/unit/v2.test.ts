/**
 * V2.0 — şirket türleri, vergi takvimi (hafta sonu / tatil kaydırma), gelir vergisi dilimleri,
 * ortak kâr dağıtımı ve geçici şifre üretimi.
 */
import { describe, expect, it } from "vitest";
import { Decimal } from "@/lib/money";
import { COMPANY_TYPE_META, normalizeCompanyType } from "@/lib/company-types";
import { createCompanySchema, updateCompanySchema } from "@/lib/validations/company";
import { isValidTckn } from "@/lib/validations/tax-id";
import {
  generateObligations,
  isBusinessDay,
  obligationsDueInMonth,
  shiftToBusinessDay,
} from "@/lib/tax/tax-calendar";
import { CORPORATE_TAX_RATE, computeIncomeTax, distributeProfit, flatTax } from "@/lib/tax/income-tax";
import { generateTempPassword } from "@/lib/auth/temp-password";

function makeTckn(seed = 1) {
  const d = [((seed % 9) + 1), 2, 3, 4, 5, 6, 7, 8, (seed * 7) % 10];
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  d.push((((odd * 7 - even) % 10) + 10) % 10);
  d.push(d.reduce((a, b) => a + b, 0) % 10);
  return d.join("");
}
function makeVkn(seed = 1) {
  const d = Array.from({ length: 9 }, (_, i) => (seed * (i + 3)) % 10);
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    const tmp = (d[i] + 9 - i) % 10;
    let v = (tmp * 2 ** (9 - i)) % 9;
    if (tmp !== 0 && v === 0) v = 9;
    sum += v;
  }
  return d.join("") + ((10 - (sum % 10)) % 10);
}
const errorsOf = (r: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  Object.fromEntries((r.error?.issues ?? []).map((i) => [i.path.map(String).join("."), i.message]));

const base = { name: "Test İşletmesi", taxOffice: "Kadıköy" };
const MERSIS = "0123456789012345";

describe("Şirket türü doğrulaması", () => {
  it("üretilen test TCKN'si geçerli", () => expect(isValidTckn(makeTckn(3))).toBe(true));

  it("SAHIS: 11 haneli TCKN zorunlu, VKN reddedilir", () => {
    expect(createCompanySchema.safeParse({ ...base, type: "SAHIS", taxNumber: makeTckn() }).success).toBe(true);
    const r = createCompanySchema.safeParse({ ...base, type: "SAHIS", taxNumber: makeVkn() });
    expect(errorsOf(r).taxNumber).toMatch(/TCKN/);
  });

  it("LIMITED / ANONIM: VKN + MERSİS + Ticaret Sicil zorunlu", () => {
    for (const type of ["LIMITED", "ANONIM"]) {
      const r = createCompanySchema.safeParse({ ...base, type, taxNumber: makeVkn() });
      const e = errorsOf(r);
      expect(e.mersisNo).toMatch(/MERSİS/);
      expect(e.tradeRegistryNo).toMatch(/Ticaret Sicil/);
      expect(createCompanySchema.safeParse({ ...base, type, taxNumber: makeVkn(), mersisNo: MERSIS, tradeRegistryNo: "12345" }).success).toBe(true);
      expect(errorsOf(createCompanySchema.safeParse({ ...base, type, taxNumber: makeTckn(), mersisNo: MERSIS, tradeRegistryNo: "1" })).taxNumber).toMatch(/VKN/);
    }
  });

  it("eski API değerleri (LTD, AS) yeni türlere eşlenir", () => {
    expect(normalizeCompanyType("LTD")).toBe("LIMITED");
    expect(normalizeCompanyType("AS")).toBe("ANONIM");
    const r = createCompanySchema.safeParse({ ...base, type: "AS", taxNumber: makeVkn(), mersisNo: MERSIS, tradeRegistryNo: "9" });
    expect(r.success && r.data.type).toBe("ANONIM");
  });

  it("ORTAKLIK: en az 2 ortak, TCKN + pay zorunlu, toplam tam %100", () => {
    const p = (share: string, seed: number) => ({ kind: "ORTAK", name: `Ortak ${seed}`, taxNumber: makeTckn(seed), sharePercent: share });
    const ok = createCompanySchema.safeParse({ ...base, type: "ORTAKLIK", taxNumber: makeVkn(), partners: JSON.stringify([p("60", 1), p("40", 2)]) });
    expect(ok.success).toBe(true);
    expect(errorsOf(createCompanySchema.safeParse({ ...base, type: "ORTAKLIK", taxNumber: makeVkn(), partners: [p("100", 1)] })).partners).toMatch(/en az 2/);
    expect(errorsOf(createCompanySchema.safeParse({ ...base, type: "ORTAKLIK", taxNumber: makeVkn(), partners: [p("60", 1), p("30", 2)] })).partners).toMatch(/%100/);
    const noShare = errorsOf(
      createCompanySchema.safeParse({ ...base, type: "ORTAKLIK", taxNumber: makeVkn(), partners: [p("50", 1), { kind: "ORTAK", name: "Ortak X" }] }),
    );
    expect(noShare["partners.1.taxNumber"]).toBeDefined();
    expect(noShare["partners.1.sharePercent"]).toBeDefined();
    // "33,34" virgüllü pay kabul edilir
    const thirds = [p("33,33", 1), p("33,33", 2), p("33,34", 4)];
    expect(createCompanySchema.safeParse({ ...base, type: "ORTAKLIK", taxNumber: makeVkn(), partners: thirds }).success).toBe(true);
  });

  it("Yönetim kurulu yalnız A.Ş.'de; güncellemede de tür kuralları uygulanır", () => {
    const board = [{ kind: "YONETIM_KURULU", name: "Ayşe Yılmaz", title: "Başkan" }];
    const ltd = createCompanySchema.safeParse({ ...base, type: "LIMITED", taxNumber: makeVkn(), mersisNo: MERSIS, tradeRegistryNo: "1", partners: board });
    expect(errorsOf(ltd).partners).toMatch(/A\.Ş\./);
    const as = createCompanySchema.safeParse({ ...base, type: "ANONIM", taxNumber: makeVkn(), mersisNo: MERSIS, tradeRegistryNo: "1", partners: board, capital: "250.000,50" });
    expect(as.success && as.data.capital).toBe("250000.50");
    expect(errorsOf(updateCompanySchema.safeParse({ ...base, type: "LIMITED" })).mersisNo).toBeDefined();
  });

  it("tür meta verisi", () => {
    expect(COMPANY_TYPE_META.SAHIS.taxId).toBe("TCKN");
    expect(COMPANY_TYPE_META.ANONIM.hasBoard).toBe(true);
    expect(COMPANY_TYPE_META.ORTAKLIK.annualTax).toBe("GELIR");
    expect(COMPANY_TYPE_META.LIMITED.annualTax).toBe("KURUMLAR");
  });
});

describe("Vergi takvimi — iş günü kaydırma", () => {
  it("hafta sonu ve sabit resmi tatiller iş günü değildir", () => {
    expect(isBusinessDay("2026-11-28")).toBe(false); // Cumartesi
    expect(isBusinessDay("2026-10-29")).toBe(false); // Cumhuriyet Bayramı (Perşembe)
    expect(isBusinessDay("2026-11-30")).toBe(true);
    expect(shiftToBusinessDay("2026-10-29")).toBe("2026-10-30");
    expect(shiftToBusinessDay("2026-08-30")).toBe("2026-08-31"); // Pazar + tatil
    expect(shiftToBusinessDay("2027-01-01")).toBe("2027-01-04"); // Cuma tatil → Pazartesi
  });

  it("KDV 28'i Cumartesi → Pazartesi'ye kayar (Kasım 2026)", () => {
    const kdv = obligationsDueInMonth("LIMITED", 2026, 11).find((o) => o.kind === "KDV")!;
    expect(kdv).toMatchObject({ key: "KDV:2026-10", legalDueDate: "2026-11-28", dueDate: "2026-11-30", shifted: true });
  });

  it("Muhtasar 26'sı Cumartesi → 28 Aralık Pazartesi", () => {
    const m = obligationsDueInMonth("SAHIS", 2026, 12).find((o) => o.kind === "MUHTASAR")!;
    expect(m).toMatchObject({ key: "MUHTASAR:2026-11", dueDate: "2026-12-28", shifted: true });
  });

  it("SGK/Bağ-Kur ay sonu hafta sonuna denk gelirse kayar; şahısta Bağ-Kur başlığı", () => {
    const oct = obligationsDueInMonth("SAHIS", 2026, 10).find((o) => o.kind === "SGK")!;
    expect(oct.dueDate).toBe("2026-11-02");
    expect(oct.title).toMatch(/Bağ-Kur/);
    const jan = obligationsDueInMonth("ANONIM", 2027, 1).find((o) => o.kind === "SGK")!;
    expect(jan.dueDate).toBe("2027-02-01");
    expect(jan.title).not.toMatch(/Bağ-Kur/);
  });

  it("geçici vergi: Şub/May/Ağu/Kas 17'si; Şubat = önceki yılın 4. dönemi (kümülatif)", () => {
    const feb = obligationsDueInMonth("LIMITED", 2027, 2).find((o) => o.kind === "GECICI")!;
    expect(feb).toMatchObject({ key: "GECICI:2026-Q4", dueDate: "2027-02-17", periodFrom: "2026-01-01", periodTo: "2026-12-31" });
    const nov = obligationsDueInMonth("SAHIS", 2026, 11).find((o) => o.kind === "GECICI")!;
    expect(nov).toMatchObject({ key: "GECICI:2026-Q3", periodFrom: "2026-01-01", periodTo: "2026-09-30" });
    expect(obligationsDueInMonth("SAHIS", 2026, 12).some((o) => o.kind === "GECICI")).toBe(false);
  });

  it("yıllık beyan şirket türüne göre: Mart gelir (Şahıs/Ortaklık), Nisan kurumlar (Ltd/A.Ş.)", () => {
    const year = (t: "SAHIS" | "LIMITED" | "ANONIM" | "ORTAKLIK") => generateObligations(t, "2027-01-01", "2027-05-31").filter((o) => o.kind.startsWith("YILLIK"));
    expect(year("SAHIS").map((o) => [o.kind, o.dueDate])).toEqual([["YILLIK_GV", "2027-03-31"]]);
    expect(year("ORTAKLIK").map((o) => o.kind)).toEqual(["YILLIK_GV"]);
    expect(year("LIMITED").map((o) => [o.kind, o.dueDate])).toEqual([["YILLIK_KV", "2027-04-30"]]);
    expect(year("ANONIM").map((o) => o.kind)).toEqual(["YILLIK_KV"]);
  });

  it("90 günlük pencere sıralı, anahtarlar benzersiz ve kaydırılmış tarih aralıkta", () => {
    const items = generateObligations("ANONIM", "2026-12-01", "2027-03-01");
    const keys = items.map((o) => o.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect([...items].sort((a, b) => a.dueDate.localeCompare(b.dueDate))).toEqual(items);
    expect(items.every((o) => o.dueDate >= "2026-12-01" && o.dueDate <= "2027-03-01" && isBusinessDay(o.dueDate))).toBe(true);
  });
});

describe("Gelir / kurumlar vergisi", () => {
  it("2026 tarifesi: dilim sınırlarında doğru vergi", () => {
    expect(computeIncomeTax("190000").tax).toBe("28500.00");
    expect(computeIncomeTax("400000")).toMatchObject({ tax: "70500.00", marginalRate: 20 });
    expect(computeIncomeTax("1000000")).toMatchObject({ tax: "232500.00", marginalRate: 27 });
    expect(computeIncomeTax("5300000")).toMatchObject({ tax: "1737500.00", marginalRate: 35 });
    expect(computeIncomeTax("6300000")).toMatchObject({ tax: "2137500.00", marginalRate: 40 });
    expect(computeIncomeTax("-5000")).toMatchObject({ tax: "0.00", effectiveRate: "0.00" });
  });
  it("kurumlar vergisi %25 düz oran", () => {
    expect(CORPORATE_TAX_RATE).toBe(25);
    expect(flatTax("1000000.01", 25)).toBe("250000.00");
    expect(flatTax("-1", 25)).toBe("0.00");
  });
});

describe("Ortak kâr dağıtımı", () => {
  it("kuruş yuvarlaması sonrası toplam her zaman girdiye eşit", () => {
    const parts = distributeProfit("100.00", [{ sharePercent: "33.33" }, { sharePercent: "33.33" }, { sharePercent: "33.34" }]);
    expect(parts.map((p) => p.amount)).toEqual(["33.33", "33.33", "33.34"]);
    for (const total of ["0.01", "1000.00", "98765.43", "-1234.57"]) {
      const s = distributeProfit(total, [{ sharePercent: "50" }, { sharePercent: "25" }, { sharePercent: "25" }]);
      expect(s.reduce((a, p) => a.plus(p.amount), new Decimal(0)).toFixed(2)).toBe(new Decimal(total).toFixed(2));
    }
    expect(distributeProfit("10", [])).toEqual([]);
  });
});

describe("Geçici şifre", () => {
  it("12 karakter, harf + rakam, karışık olmayan alfabe, tekrar etmez", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const p = generateTempPassword();
      expect(p).toMatch(/^[a-km-zA-HJ-NP-Z2-9]{12}$/);
      expect(p).toMatch(/\d/);
      expect(p).toMatch(/[A-Za-z]/);
      seen.add(p);
    }
    expect(seen.size).toBe(200);
  });
});

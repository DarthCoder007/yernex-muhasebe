import { describe, expect, it } from "vitest";
import {
  decodeText,
  detectDelimiter,
  findHeader,
  fingerprintKey,
  importHashes,
  mappingFromHeader,
  parseAmountCell,
  parseCsv,
  parseDateCell,
  parseStatementGrid,
  scoreMatch,
  significantTokens,
  suggestCategory,
  suggestDocuments,
  type OpenDocument,
} from "@/lib/bank/statement-parser";

const amt = (c: Parameters<typeof parseAmountCell>[0]) => parseAmountCell(c)?.toFixed(2) ?? null;

describe("hücre çözümleme", () => {
  it("TR / EN tutar biçimleri, işaretler ve B/A ekleri", () => {
    expect(amt("1.234,56")).toBe("1234.56");
    expect(amt("-1.234,56")).toBe("-1234.56");
    expect(amt("1,234.56")).toBe("1234.56");
    expect(amt("(2.500,00)")).toBe("-2500.00");
    expect(amt("750,00-")).toBe("-750.00");
    expect(amt("+500,00 TL")).toBe("500.00");
    expect(amt("₺ 99,9")).toBe("99.90");
    expect(amt("1.234,56 B")).toBe("-1234.56");
    expect(amt("1.234,56 A")).toBe("1234.56");
    expect(amt("−45,10")).toBe("-45.10");
    expect(amt(1250.5)).toBe("1250.50");
    expect(amt("")).toBeNull();
    expect(amt("Devreden")).toBeNull();
  });

  it("tarih biçimleri: GG.AA.YYYY [saat], GG/AA/YY, ISO, Excel Date ve seri numarası", () => {
    expect(parseDateCell("05.12.2026")).toBe("2026-12-05");
    expect(parseDateCell("05.12.2026 14:32:10")).toBe("2026-12-05");
    expect(parseDateCell("5/12/26")).toBe("2026-12-05");
    expect(parseDateCell("2026-12-05T00:00:00")).toBe("2026-12-05");
    expect(parseDateCell(new Date(Date.UTC(2026, 11, 5)))).toBe("2026-12-05");
    expect(parseDateCell(46361)).toBe("2026-12-05");
    expect(parseDateCell("31.02.2026")).toBeNull();
    expect(parseDateCell("Toplam")).toBeNull();
    expect(parseDateCell(12)).toBeNull();
  });
});

describe("CSV", () => {
  it("UTF-8 BOM atılır; geçersiz UTF-8 → Windows-1254 (Türkçe karakterler korunur)", () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x41]))).toBe("A");
    // "Açıklama" Windows-1254: A=41 ç=E7 ı=FD k=6B l=6C a=61 m=6D a=61
    expect(decodeText(new Uint8Array([0x41, 0xe7, 0xfd, 0x6b, 0x6c, 0x61, 0x6d, 0x61]))).toBe("Açıklama");
  });
  it("ayırıcı tespiti ve tırnaklı alanlar", () => {
    expect(detectDelimiter("Tarih;Açıklama;Tutar\n01.12.2026;A;1,00")).toBe(";");
    expect(detectDelimiter("Tarih,Açıklama,Tutar\n2026-12-01,A,1.00")).toBe(",");
    expect(detectDelimiter("Tarih\tAçıklama\tTutar\n01.12.2026\tA\t1")).toBe("\t");
    expect(parseCsv('a;"b;c";"d ""e"""\r\n1;2;3', ";")).toEqual([
      ["a", "b;c", 'd "e"'],
      ["1", "2", "3"],
    ]);
  });
});

describe("başlık tanıma", () => {
  it("tek tutar sütunu (Enpara benzeri) ve borç/alacak sütunları (Akbank benzeri)", () => {
    expect(mappingFromHeader(["Tarih", "Açıklama", "Tutar", "Bakiye"])).toEqual({ date: 0, description: 1, amount: 2, balance: 3 });
    expect(mappingFromHeader(["İşlem Tarihi", "Valör", "Açıklama", "Borç", "Alacak", "Bakiye", "Dekont No"])).toEqual({
      date: 0,
      description: 2,
      debit: 3,
      credit: 4,
      balance: 5,
      reference: 6,
    });
    expect(mappingFromHeader(["Ad", "Soyad"])).toBeNull();
  });
});

/** Garanti BBVA benzeri: üstte hesap bilgisi, altta toplam satırı. Kurgusal veri. */
const garantiLike = [
  ["T. GARANTİ BANKASI A.Ş. Hesap Hareketleri"],
  ["Müşteri", "ÖRNEK YAZILIM LTD. ŞTİ."],
  ["IBAN", "TR00 0000 0000 0000 0000 0000 00"],
  [],
  ["Tarih", "Açıklama", "Etiket", "Tutar", "Bakiye", "Dekont No"],
  ["01.12.2026", "Devreden Bakiye", "", "", "10.000,00", ""],
  ["02.12.2026", "GELEN EFT ACME TEKNOLOJİ A.Ş. FTR2026000000001", "", "12.000,00", "22.000,00", "A1"],
  ["03.12.2026 10:15", "EFT ÜCRETİ", "", "-8,50", "21.991,50", "A2"],
  ["03.12.2026", "OPET AKARYAKIT", "", "-1.250,00", "20.741,50", ""],
  ["03.12.2026", "OPET AKARYAKIT", "", "-1.250,00", "19.491,50", ""],
  ["04.12.2026", "SIFIR TUTAR", "", "0,00", "19.491,50", ""],
  ["", "Toplam", "", "9.491,50", "", ""],
];

describe("parseStatementGrid", () => {
  it("üst bilgi atlanır, başlık bulunur, devreden/toplam/sıfır satırları raporlanır", () => {
    const p = parseStatementGrid(garantiLike);
    expect(p.bank).toBe("Garanti BBVA");
    expect(p.headerRow).toBe(4);
    expect(p.rows.map((r) => [r.line, r.date, r.amount])).toEqual([
      [7, "2026-12-02", "12000.00"],
      [8, "2026-12-03", "-8.50"],
      [9, "2026-12-03", "-1250.00"],
      [10, "2026-12-03", "-1250.00"],
    ]);
    expect(p.rows[0]).toMatchObject({ reference: "A1", balance: "22000.00" });
    expect(p.skipped.map((s) => s.line)).toEqual([6, 11, 12]);
    expect(p.skipped[0].reason).toBe("Tutar okunamadı");
    expect(p.skipped[1].reason).toBe("Tutar sıfır");
  });

  it("borç/alacak ayrı sütunlarda: tutar = alacak − borç; ters çevirme seçeneği", () => {
    const grid = [
      ["Tarih", "Açıklama", "Borç", "Alacak"],
      ["01.12.2026", "Kira ödemesi", "15.000,00", ""],
      ["02.12.2026", "Tahsilat", "", "3.000,00"],
    ];
    expect(parseStatementGrid(grid).rows.map((r) => r.amount)).toEqual(["-15000.00", "3000.00"]);
    const inv = parseStatementGrid(grid, { headerRow: 0, mapping: { date: 0, description: 1, debit: 2, credit: 3, invert: true } });
    expect(inv.rows.map((r) => r.amount)).toEqual(["15000.00", "-3000.00"]);
  });

  it("başlık yoksa satır üretilmez (kullanıcı eşler); elle eşleme ile okunur", () => {
    const grid = [
      ["01.12.2026", "Market", "-45,00"],
      ["02.12.2026", "Maaş", "30.000,00"],
    ];
    expect(findHeader(grid)).toBeNull();
    expect(parseStatementGrid(grid).rows).toEqual([]);
    const p = parseStatementGrid(grid, { headerRow: -1 as never, mapping: { date: 0, description: 1, amount: 2 } });
    expect(p.rows).toHaveLength(2);
  });
});

describe("mükerrer koruması (importHash)", () => {
  const rows = parseStatementGrid(garantiLike).rows;
  it("aynı dosya aynı hash'leri üretir; hesap değişince hash değişir", () => {
    expect(importHashes("acc1", rows)).toEqual(importHashes("acc1", rows));
    expect(importHashes("acc1", rows)[0]).not.toBe(importHashes("acc2", rows)[0]);
    expect(importHashes("acc1", rows)[0]).toMatch(/^[0-9a-f]{64}$/);
  });
  it("aynı gün/tutar/açıklamalı iki gerçek işlem ayrı sayılır (tekrar sırası)", () => {
    const h = importHashes("acc1", rows);
    expect(fingerprintKey(rows[2])).toBe(fingerprintKey(rows[3]));
    expect(h[2]).not.toBe(h[3]);
    expect(new Set(h).size).toBe(4);
  });
  it("referans varsa açıklama farkı (boşluk/büyük harf) hash'i değiştirmez; yeni satır eklenince eskiler korunur", () => {
    const a = { date: "2026-12-02", amount: "12000.00", description: "Gelen EFT", reference: "A1" };
    expect(fingerprintKey(a)).toBe(fingerprintKey({ ...a, description: "GELEN   EFT acme" }));
    const extended = [...rows, { line: 99, date: "2026-12-05", description: "Yeni", amount: "-10.00", reference: null, balance: null }];
    expect(importHashes("acc1", extended).slice(0, 4)).toEqual(importHashes("acc1", rows));
  });
});

describe("eşleştirme önerileri", () => {
  const docs: OpenDocument[] = [
    { id: "inv1", kind: "INVOICE", direction: "IN", number: "FTR2026000000001", contactName: "ACME Teknoloji A.Ş.", remaining: "12000.00", date: "2026-11-20" },
    { id: "inv2", kind: "INVOICE", direction: "IN", number: "FTR2026000000002", contactName: "Beta Danışmanlık Ltd. Şti.", remaining: "12000.00", date: "2026-11-25" },
    { id: "inv3", kind: "INVOICE", direction: "OUT", number: "ABC2026000000077", contactName: "Bulut Sunucu Hizmetleri A.Ş.", remaining: "3600.00", date: "2026-11-30" },
    { id: "exp1", kind: "EXPENSE", direction: "OUT", number: null, contactName: "Kiracı Gayrimenkul", description: "Aralık kirası", remaining: "15000.00", date: "2026-12-01" },
  ];
  it("ayırt edici unvan kelimeleri", () => {
    expect(significantTokens("ACME TEKNOLOJİ A.Ş.")).toEqual(["acme"]);
    expect(significantTokens("Bulut Sunucu Hizmetleri A.Ş.")).toEqual(["bulut", "sunucu"]);
  });
  it("tutar + unvan + fatura no: en iyi öneri doğru fatura (aynı tutarlı diğer fatura geride)", () => {
    const s = suggestDocuments({ amount: "12000.00", description: "GELEN EFT ACME TEKNOLOJİ A.Ş. FTR2026000000001", reference: null }, docs);
    expect(s[0]).toMatchObject({ id: "inv1", kind: "INVOICE", score: 100 });
    expect(s[0].reasons).toContain("Açıklamada belge numarası geçiyor");
    expect(s[1]?.id).toBe("inv2"); // yalnız tutar → 60
    expect(s[1]?.score).toBe(60);
  });
  it("yön uyumu: giriş alış faturasına, çıkış satış faturasına önerilmez; fazla tutar önerilmez", () => {
    expect(scoreMatch({ amount: "3600.00", description: "Bulut Sunucu", reference: null }, docs[2])).toBeNull();
    expect(scoreMatch({ amount: "-12000.00", description: "ACME", reference: null }, docs[0])).toBeNull();
    expect(scoreMatch({ amount: "-4000.00", description: "BULUT SUNUCU", reference: null }, docs[2])).toBeNull();
  });
  it("kısmi ödeme: yalnız unvan yetmez (35 + 10 = 45 < 50); unvan + belge no önerilir (85)", () => {
    const s = scoreMatch({ amount: "-1000.00", description: "BULUT SUNUCU HIZMETLERI ODEME", reference: null }, docs[2]);
    expect(s).toBeNull();
    const strong = scoreMatch({ amount: "-1000.00", description: "BULUT SUNUCU ABC2026000000077", reference: null }, docs[2]);
    expect(strong?.score).toBe(85);
  });
  it("gidere ödeme önerisi ve kategori tahmini", () => {
    expect(suggestDocuments({ amount: "-15000.00", description: "KIRA ODEMESI KIRACI GAYRIMENKUL", reference: null }, docs)[0]).toMatchObject({ id: "exp1", kind: "EXPENSE" });
    const cats = [
      { id: "k1", name: "Banka Masrafları" },
      { id: "k2", name: "Akaryakıt & Ulaşım" },
    ];
    expect(suggestCategory("EFT ÜCRETİ", cats)?.id).toBe("k1");
    expect(suggestCategory("OPET AKARYAKIT", cats)?.id).toBe("k2");
    expect(suggestCategory("XYZ", cats)).toBeNull();
  });
});

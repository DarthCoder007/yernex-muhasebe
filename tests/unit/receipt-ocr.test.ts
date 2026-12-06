import { describe, expect, it, vi } from "vitest";
import {
  confidenceLabel,
  matchSupplier,
  normalizeReceipt,
  normalizeReceiptDate,
  normalizeTaxId,
  resolveVatRate,
  type ReceiptExtraction,
} from "@/lib/receipt/receipt-parse";
import { extractReceiptWithClaude } from "@/services/ai-vision";
import { Decimal } from "@/lib/money";

const categories = [
  { id: "c-yemek", name: "Yemek & İkram" },
  { id: "c-yakit", name: "Akaryakıt & Ulaşım" },
  { id: "c-ceza", name: "Vergi Cezaları & Gecikme Faizleri", isKkegDefault: true },
  { id: "c-diger", name: "Diğer" },
];
const ctx = { categories, today: "2026-12-06" };

const raw = (over: Partial<ReceiptExtraction> = {}): ReceiptExtraction => ({
  isReceipt: true,
  merchantName: "Lezzet Lokantası Ltd. Şti.",
  taxId: "1234567890",
  documentNumber: "0042",
  date: "2026-12-05",
  currency: "TRY",
  netAmount: 1000,
  vatRate: 10,
  vatAmount: 100,
  totalAmount: 1100,
  itemsSummary: "İş yemeği, 4 kişi",
  suggestedCategory: "Yemek & İkram",
  isKkegLikely: false,
  kkegReason: null,
  confidence: 0.92,
  hasMultipleVatRates: false,
  ...over,
});

describe("alan doğrulama", () => {
  it("VKN/TCKN sağlaması; boşluk ve tireler atılır", () => {
    expect(normalizeTaxId("123 456 7890")).toEqual({ taxId: "1234567890", type: "VKN" });
    expect(normalizeTaxId("10000000146")).toEqual({ taxId: "10000000146", type: "TCKN" });
    expect(normalizeTaxId("1111111111")).toEqual({ taxId: null, type: null });
    expect(normalizeTaxId(null).taxId).toBeNull();
  });
  it("tarih: ISO ve GG.AA.YYYY; gelecek, geçersiz ve 10 yıldan eski tarih null", () => {
    expect(normalizeReceiptDate("05.12.2026", "2026-12-06")).toBe("2026-12-05");
    expect(normalizeReceiptDate("2026-12-05", "2026-12-06")).toBe("2026-12-05");
    expect(normalizeReceiptDate("2026-12-07", "2026-12-06")).toBeNull();
    expect(normalizeReceiptDate("31.02.2026", "2026-12-06")).toBeNull();
    expect(normalizeReceiptDate("2010-01-01", "2026-12-06")).toBeNull();
  });
  it("KDV oranı: geçerli oran aynen; geçersizse tutarlardan en yakın orana (±0,6 puan)", () => {
    expect(resolveVatRate(20, null, null)).toBe(20);
    expect(resolveVatRate(18, new Decimal(100), new Decimal(20))).toBe(20);
    expect(resolveVatRate(8, new Decimal(100), new Decimal(10.2))).toBe(10);
    expect(resolveVatRate(18, new Decimal(100), new Decimal(18))).toBeNull(); // eski %18, tutarla da uyuşmuyor
    expect(resolveVatRate(null, null, null)).toBeNull();
  });
});

describe("normalizeReceipt", () => {
  it("tutarlı fiş: alanlar forma hazır, kategori eşleşir, uyarı yok", () => {
    const r = normalizeReceipt(raw(), ctx);
    expect(r).toMatchObject({
      taxId: "1234567890",
      taxIdType: "VKN",
      date: "2026-12-05",
      netAmount: "1000.00",
      vatRate: 10,
      vatAmount: "100.00",
      totalAmount: "1100.00",
      suggestedCategory: { id: "c-yemek" },
      isKkegLikely: false,
      confidence: 0.92,
      warnings: [],
    });
    expect(r.description).toBe("Lezzet Lokantası Ltd. Şti. — İş yemeği, 4 kişi");
  });

  it("yalnız toplam + oran varsa net ve KDV türetilir (toplam / 1,20)", () => {
    const r = normalizeReceipt(raw({ netAmount: null, vatAmount: null, totalAmount: 1200, vatRate: 20 }), ctx);
    expect([r.netAmount, r.vatAmount, r.totalAmount]).toEqual(["1000.00", "200.00", "1200.00"]);
  });

  it("toplam + KDV varsa oran tutarlardan bulunur", () => {
    const r = normalizeReceipt(raw({ netAmount: null, vatRate: null, vatAmount: 20, totalAmount: 120 }), ctx);
    expect(r.netAmount).toBe("100.00");
    expect(r.vatRate).toBe(20);
  });

  it("net + KDV toplamı tutmuyorsa uyarı ve güven düşer", () => {
    const r = normalizeReceipt(raw({ totalAmount: 1500 }), ctx);
    expect(r.warnings.some((w) => w.includes("tutmuyor"))).toBe(true);
    expect(r.confidence).toBe(0.67);
    expect(confidenceLabel(r.confidence).tone).toBe("medium");
  });

  it("eski %18 oranı uyarıyla düzeltilir veya boş bırakılır", () => {
    const fixed = normalizeReceipt(raw({ vatRate: 18, netAmount: 1000, vatAmount: 200, totalAmount: 1200 }), ctx);
    expect(fixed.vatRate).toBe(20);
    expect(fixed.warnings[0]).toContain("%18");
  });

  it("KKEG: model işareti veya kategori varsayılanı veya anahtar kelime", () => {
    expect(normalizeReceipt(raw({ isKkegLikely: true, kkegReason: "Trafik cezası" }), ctx)).toMatchObject({ isKkegLikely: true, kkegReason: "Trafik cezası" });
    const ceza = normalizeReceipt(raw({ suggestedCategory: "Vergi Cezaları & Gecikme Faizleri", itemsSummary: "Gecikme zammı" }), ctx);
    expect(ceza.suggestedCategory?.id).toBe("c-ceza");
    expect(ceza.isKkegLikely).toBe(true);
  });

  it("kategori listede yoksa anahtar kelimeyle tahmin (akaryakıt)", () => {
    const r = normalizeReceipt(raw({ suggestedCategory: "Yakıt", merchantName: "Opet", itemsSummary: "Motorin 40 lt" }), ctx);
    expect(r.suggestedCategory?.id).toBe("c-yakit");
  });

  it("fiş değilse ve tutar yoksa düşük güven + uyarılar; geçersiz VKN/tarih bildirilir", () => {
    const r = normalizeReceipt(
      raw({ isReceipt: false, netAmount: null, vatAmount: null, totalAmount: null, taxId: "1111111111", date: "2030-01-01", confidence: 0.9 }),
      ctx,
    );
    expect(r.confidence).toBeLessThanOrEqual(0.3);
    expect(r.netAmount).toBeNull();
    expect(r.taxId).toBeNull();
    expect(r.date).toBeNull();
    expect(r.warnings.length).toBeGreaterThanOrEqual(4);
    expect(confidenceLabel(r.confidence).tone).toBe("low");
  });

  it("negatif tutar ve çoklu KDV oranı", () => {
    const r = normalizeReceipt(raw({ netAmount: -5, vatAmount: 100, totalAmount: 1100, hasMultipleVatRates: true }), ctx);
    expect(r.netAmount).toBe("1000.00"); // toplam − KDV
    expect(r.warnings.some((w) => w.includes("birden fazla KDV"))).toBe(true);
  });
});

describe("tedarikçi eşleştirme", () => {
  const suppliers = [
    { id: "s1", name: "LEZZET LOKANTASI GIDA SAN. TİC. LTD. ŞTİ.", taxNumber: "9999999999" },
    { id: "s2", name: "Opet Petrolcülük A.Ş.", taxNumber: "1234567890" },
  ];
  it("önce VKN, sonra unvan", () => {
    expect(matchSupplier({ taxId: "1234567890", merchantName: "x" }, suppliers)?.id).toBe("s2");
    expect(matchSupplier({ taxId: null, merchantName: "Lezzet Lokantası" }, suppliers)?.id).toBe("s1");
    expect(matchSupplier({ taxId: null, merchantName: "Bilinmeyen Firma" }, suppliers)).toBeNull();
    expect(matchSupplier({ taxId: null, merchantName: "AŞ" }, suppliers)).toBeNull();
  });
});

describe("extractReceiptWithClaude", () => {
  const ok = (parsed: unknown, stop = "end_turn") => {
    const parse = vi.fn().mockResolvedValue({ stop_reason: stop, parsed_output: parsed });
    return { client: { messages: { parse } }, parse };
  };

  it("görsel image bloğu, PDF document bloğu olarak gönderilir; kategoriler bağlamda", async () => {
    const img = ok(raw());
    const r = await extractReceiptWithClaude({ data: Buffer.from("abc"), mime: "image/png" }, { categories: ["Yemek & İkram"], today: "2026-12-06" }, img.client as never);
    expect(r?.merchantName).toContain("Lezzet");
    const req = img.parse.mock.calls[0][0];
    expect(req.messages[0].content[0]).toMatchObject({ type: "image", source: { type: "base64", media_type: "image/png", data: "YWJj" } });
    expect(req.messages[0].content[1].text).toContain("Yemek & İkram");
    expect(req.output_config.format).toBeDefined();

    const pdf = ok(raw());
    await extractReceiptWithClaude({ data: Buffer.from("%PDF-"), mime: "application/pdf" }, { categories: [], today: "2026-12-06" }, pdf.client as never);
    expect(pdf.parse.mock.calls[0][0].messages[0].content[0]).toMatchObject({ type: "document", source: { media_type: "application/pdf" } });
  });

  it("ret, boş çıktı veya hata → null", async () => {
    expect(await extractReceiptWithClaude({ data: Buffer.from("x"), mime: "image/jpeg" }, { categories: [], today: "2026-12-06" }, ok(null, "refusal").client as never)).toBeNull();
    const boom = { messages: { parse: vi.fn().mockRejectedValue(new Error("ağ")) } };
    expect(await extractReceiptWithClaude({ data: Buffer.from("x"), mime: "image/jpeg" }, { categories: [], today: "2026-12-06" }, boom as never)).toBeNull();
  });
});

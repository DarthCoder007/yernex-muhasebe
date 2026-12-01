import { describe, expect, it } from "vitest";
import {
  extractAmounts,
  extractVat,
  findMentioned,
  findTransferAccounts,
  fold,
  guessCategory,
  matchByName,
  parseIntent,
  parseTrNumber,
  type ParseContext,
} from "@/lib/ai/intent-parser";
import { sanitizeLlmIntent, parseWithLlm, supportsServerFallback } from "@/services/ai-llm";
import { emptyIntent } from "@/lib/ai/types";

const CATEGORY_NAMES = [
  "Kira", "Personel / Maaş", "Muhasebe & Müşavirlik", "Yazılım & Abonelik", "Telefon & İnternet", "Elektrik, Su, Doğalgaz",
  "Akaryakıt & Ulaşım", "Yemek & İkram", "Kırtasiye & Ofis", "Seyahat & Konaklama", "Reklam & Pazarlama", "Banka Masrafları",
  "Vergi Cezaları & Gecikme Faizleri", "Diğer",
];

const ctx: ParseContext = {
  contacts: [
    { id: "c1", name: "Acme Teknoloji A.Ş.", type: "MUSTERI" },
    { id: "c2", name: "Bulut Yazılım Ltd. Şti.", type: "TEDARIKCI" },
    { id: "c3", name: "Çağrı Danışmanlık", type: "HER_IKISI" },
    { id: "c4", name: "Anadolu Gıda", type: "MUSTERI" },
  ],
  categories: CATEGORY_NAMES.map((name, i) => ({ id: `k${i}`, name, isKkegDefault: name.startsWith("Vergi Cezaları") })),
  accounts: [
    { id: "a1", name: "Merkez Kasa", type: "KASA" },
    { id: "a2", name: "Garanti TL", type: "BANKA" },
    { id: "a3", name: "İş Bankası USD", type: "BANKA" },
    { id: "a4", name: "Şirket Kredi Kartı", type: "KREDI_KARTI" },
  ],
};

describe("metin ve sayı yardımcıları", () => {
  it("Türkçe karakterleri sadeleştirir", () => {
    expect(fold("Çağrı İŞ Bankası ĞÜŞÖ")).toBe("cagri is bankasi guso");
  });
  it.each([
    ["5.000", "5000"],
    ["1.250,50", "1250.5"],
    ["12,5", "12.5"],
    ["1,250.50", "1250.5"],
    ["15000", "15000"],
  ])("parseTrNumber(%s) = %s", (raw, expected) => {
    expect(parseTrNumber(raw)!.toString()).toBe(expected);
  });
  it("tutar: para birimi, bin çarpanı, sembol", () => {
    expect(extractAmounts("5 bin TL")[0].value.toString()).toBe("5000");
    expect(extractAmounts("$300 ödeme")[0]).toMatchObject({ currency: "USD" });
    expect(extractAmounts("250 euro")[0]).toMatchObject({ currency: "EUR" });
    expect(extractAmounts("1.250,50₺")[0].value.toString()).toBe("1250.5");
  });
  it("tutar: yüzde, VKN ve adet ifadeleri tutar sayılmaz", () => {
    expect(extractAmounts("%20 KDV, VKN 1234567890, 3 adet")).toHaveLength(0);
  });
  it("KDV oranı ve dahil/hariç", () => {
    expect(extractVat("+ %10 KDV")).toEqual({ rate: 10, included: false });
    expect(extractVat("KDV dahil 1.200 TL")).toEqual({ rate: null, included: true });
    expect(extractVat("kdv %1")).toMatchObject({ rate: 1 });
    expect(extractVat("KDV'siz")).toMatchObject({ rate: 0 });
    expect(extractVat("%18 KDV").rate).toBeNull(); // eski oran → kabul edilmez
    expect(extractVat("%20 stopaj").rate).toBeNull();
  });
});

describe("ad eşleştirme", () => {
  it("kesme işaretli ve işaretsiz hâl ekleriyle cari bulur", () => {
    expect(findMentioned("Acme'ye fatura kes", ctx.contacts)?.id).toBe("c1");
    expect(findMentioned("acmeye fatura kes", ctx.contacts)?.id).toBe("c1");
    expect(findMentioned("Çağrı Danışmanlık'a", ctx.contacts)?.id).toBe("c3");
  });
  it("genel kelime (yazılım, danışmanlık) tek başına eşleşme saymaz", () => {
    expect(findMentioned("danışmanlık hizmeti faturası kes", ctx.contacts)).toBeNull();
    expect(findMentioned("yazılım aboneliği ödedim", ctx.contacts)).toBeNull();
  });
  it("LLM'in verdiği adı birebir veya kelime eşleşmesiyle bulur", () => {
    expect(matchByName("Acme Teknoloji A.Ş.", ctx.contacts)?.id).toBe("c1");
    expect(matchByName("Bulut Yazılım", ctx.contacts)?.id).toBe("c2");
    expect(matchByName("Bilinmeyen Firma", ctx.contacts)).toBeNull();
  });
  it("gider kategorisini anahtar kelimeyle seçer", () => {
    expect(guessCategory("Starbucks kahve", ctx.categories)?.name).toBe("Yemek & İkram");
    expect(guessCategory("Müşteri yemeği", ctx.categories)?.name).toBe("Yemek & İkram"); // k→ğ yumuşaması
    expect(guessCategory("Ankara uçağı", ctx.categories)?.name).toBe("Seyahat & Konaklama");
    expect(guessCategory("AWS sunucu faturası", ctx.categories)?.name).toBe("Yazılım & Abonelik");
    expect(guessCategory("trafik cezası", ctx.categories)?.name).toBe("Vergi Cezaları & Gecikme Faizleri");
    expect(guessCategory("ofis kirası", ctx.categories)?.name).toBe("Kira");
  });
  it("virman kaynak/hedef hesaplarını eklerden çıkarır", () => {
    const a = findTransferAccounts("Kasadan Garanti'ye 5.000 TL aktar", ctx.accounts);
    expect([a.source?.id, a.target?.id]).toEqual(["a1", "a2"]);
    const b = findTransferAccounts("Garanti hesabından kasaya 2000 TL virman", ctx.accounts);
    expect([b.source?.id, b.target?.id]).toEqual(["a2", "a1"]);
    const c = findTransferAccounts("İş Bankası USD hesabından Garanti TL hesabına transfer", ctx.accounts);
    expect([c.source?.id, c.target?.id]).toEqual(["a3", "a2"]);
  });
});

describe("parseIntent — CREATE_INVOICE", () => {
  it("cari + tutar + KDV + kalem adı", () => {
    const p = parseIntent("Acme'ye 15.000 TL + %20 KDV danışmanlık hizmeti faturası kes", ctx);
    expect(p).toMatchObject({
      intent: "CREATE_INVOICE",
      direction: "SATIS",
      contactName: "Acme Teknoloji A.Ş.",
      amount: "15000.00",
      currency: "TRY",
      vatRate: 20,
      vatIncluded: false,
      description: "Danışmanlık hizmeti",
    });
  });
  it("adet × birim fiyat ve döviz", () => {
    const p = parseIntent("Anadolu Gıda için 3 adet x 500 dolar lisans faturası oluştur", ctx);
    expect(p).toMatchObject({ intent: "CREATE_INVOICE", contactName: "Anadolu Gıda", quantity: "3", amount: "500.00", currency: "USD" });
  });
  it("toplam tutar adet sayısına bölünür", () => {
    const p = parseIntent("Acme için 4 saat eğitim, toplam 10.000 TL fatura kes", ctx);
    expect(p).toMatchObject({ quantity: "4", amount: "2500.00" });
  });
  it("alış faturası yönü", () => {
    expect(parseIntent("Bulut Yazılım'dan gelen fatura 1.000 TL alış faturası oluştur", ctx).direction).toBe("ALIS");
  });
});

describe("parseIntent — ADD_EXPENSE", () => {
  it("kategori, tutar, peşin ödeme", () => {
    const p = parseIntent("Müşteri toplantısında kahve için 250 TL harcadım", ctx);
    expect(p).toMatchObject({ intent: "ADD_EXPENSE", categoryName: "Yemek & İkram", amount: "250.00", paidNow: true, kkegHint: false });
    expect(parseIntent("Müşteri yemeği için 1.200 TL harcadım", ctx).description).toBe("Müşteri yemeği");
  });
  it("fatura kelimesi geçse de ödeme fiili gideri seçer", () => {
    const p = parseIntent("Elektrik faturası 1.200 TL ödedim", ctx);
    expect(p).toMatchObject({ intent: "ADD_EXPENSE", categoryName: "Elektrik, Su, Doğalgaz", amount: "1200.00" });
  });
  it("'ödenmedi' gider fiilidir (fatura kelimesine rağmen)", () => {
    expect(parseIntent("AWS sunucu faturası 120 dolar + KDV, henüz ödenmedi", ctx)).toMatchObject({
      intent: "ADD_EXPENSE",
      currency: "USD",
      paidNow: false,
      vatIncluded: false,
      categoryName: "Yazılım & Abonelik",
    });
  });
  it("KKEG olasılığı (vergi cezası) ve vadeli", () => {
    const p = parseIntent("Vergi dairesine 3.500 TL gecikme zammı gideri ekle, henüz ödenmedi", ctx);
    expect(p).toMatchObject({ intent: "ADD_EXPENSE", categoryName: "Vergi Cezaları & Gecikme Faizleri", kkegHint: true, paidNow: false });
  });
  it("tedarikçi eşleşmesi + yazılım kategorisi", () => {
    const p = parseIntent("Bulut Yazılım'a 4.800 TL yazılım aboneliği ödedim KDV dahil", ctx);
    expect(p).toMatchObject({ contactName: "Bulut Yazılım Ltd. Şti.", categoryName: "Yazılım & Abonelik", vatIncluded: true });
  });
});

describe("parseIntent — ADD_CONTACT", () => {
  it("unvan, tip, VKN", () => {
    const p = parseIntent("Yeni müşteri ekle: Deneme Teknoloji A.Ş. VKN 1234567890", ctx);
    expect(p).toMatchObject({ intent: "ADD_CONTACT", contactType: "MUSTERI", taxNumber: "1234567890" });
    expect(p.contactName).toBe("Deneme Teknoloji A.Ş");
  });
  it("tedarikçi tipi ve tırnak içindeki unvan", () => {
    const p = parseIntent("Tedarikçi olarak \"Mavi Lojistik Ltd. Şti.\" ekle", ctx);
    expect(p).toMatchObject({ intent: "ADD_CONTACT", contactType: "TEDARIKCI", contactName: "Mavi Lojistik Ltd. Şti." });
  });
});

describe("parseIntent — RECORD_TRANSFER", () => {
  it("hesaplar ve tutar", () => {
    const p = parseIntent("Kasadan Garanti hesabına 5.000 TL virman yap", ctx);
    expect(p).toMatchObject({ intent: "RECORD_TRANSFER", amount: "5000.00", sourceAccount: "Merkez Kasa", targetAccount: "Garanti TL" });
  });
});

describe("parseIntent — QUERY_FINANCIALS", () => {
  it.each([
    ["Bu ay ne kadar KDV ödeyeceğim?", "VAT"],
    ["Vadesi geçmiş tahsil edilmemiş faturaları listele.", "OVERDUE"],
    ["Önümüzdeki 30 gün için nakit akışı tahmini çıkar.", "CASHFLOW"],
    ["Kaç ay runway'imiz kaldı?", "RUNWAY"],
    ["Bu yılki KKEG toplamım ne kadar?", "KKEG"],
    ["Bankada ne kadar param var?", "CASH"],
    ["kdv ne kadar", "VAT"],
    ["KDV oranı ne kadar?", "TAX_QA"],
  ])("%s → %s", (msg, query) => {
    expect(parseIntent(msg, ctx)).toMatchObject({ intent: "QUERY_FINANCIALS", query });
  });
  it("genel mevzuat soruları TAX_QA + yanıt", () => {
    const kkeg = parseIntent("KKEG nedir?", ctx);
    expect(kkeg).toMatchObject({ query: "TAX_QA" });
    expect(kkeg.answer).toContain("Kanunen Kabul Edilmeyen");
    expect(parseIntent("Kira stopajı oranı nedir?", ctx).answer).toContain("%20");
    expect(parseIntent("KDV beyannamesi ne zaman verilir?", ctx).answer).toContain("28");
  });
  it("anlaşılmayan mesaj UNKNOWN", () => {
    expect(parseIntent("merhaba", ctx).intent).toBe("UNKNOWN");
  });
});

describe("LLM modu (sahte istemci)", () => {
  it("geçersiz oran/tutar/VKN değerlerini temizler", () => {
    const p = sanitizeLlmIntent({ ...emptyIntent("CREATE_INVOICE"), amount: "15.000,00", vatRate: 18, taxNumber: "12 345", quantity: "2" });
    expect(p).toMatchObject({ amount: null, vatRate: null, taxNumber: null, quantity: "2" });
  });
  it("structured output → ParsedIntent; istek modeli ve şemayı gönderir", async () => {
    let captured: Record<string, unknown> | undefined;
    const fake = {
      beta: {
        messages: {
          parse: async (params: Record<string, unknown>) => {
            captured = params;
            return { stop_reason: "end_turn", parsed_output: { ...emptyIntent("ADD_EXPENSE"), amount: "250.00", vatRate: 10, categoryName: "Yemek & İkram" } };
          },
        },
      },
    };
    const p = await parseWithLlm("kahve 250 TL", ctx, "2026-12-01", fake as never);
    expect(p).toMatchObject({ intent: "ADD_EXPENSE", amount: "250.00", vatRate: 10 });
    expect(captured).toMatchObject({ model: "claude-sonnet-5-5" });
    expect(captured).not.toHaveProperty("fallbacks");
    expect(JSON.stringify(captured!.messages)).toContain("Yemek & İkram");
  });
  it("canlı şirket özeti ikinci sistem bloğu; fallback yalnızca destekleyen modelde", async () => {
    let captured: Record<string, unknown> | undefined;
    const fake = { beta: { messages: { parse: async (params: Record<string, unknown>) => { captured = params; return { stop_reason: "end_turn", parsed_output: emptyIntent("UNKNOWN") }; } } } };
    await parseWithLlm("x", ctx, "2026-12-01", fake as never, { companyContext: "Şirket türü: Şahıs Şirketi", model: "claude-opus-5-5" });
    const system = captured!.system as { text: string; cache_control?: unknown }[];
    expect(system).toHaveLength(2);
    expect(system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(system[1].text).toContain("Şahıs Şirketi");
    expect(captured).toMatchObject({ model: "claude-opus-5-5", fallbacks: "default" });
    expect(supportsServerFallback("claude-sonnet-5-5")).toBe(false);
    expect(supportsServerFallback("claude-fable-5-2")).toBe(true);
  });
  it("ret veya hata durumunda null (kural moduna düşülür)", async () => {
    const refusal = { beta: { messages: { parse: async () => ({ stop_reason: "refusal", parsed_output: null }) } } };
    expect(await parseWithLlm("x", ctx, "2026-12-01", refusal as never)).toBeNull();
    const boom = { beta: { messages: { parse: async () => { throw new Error("ağ"); } } } };
    const spy = console.error;
    console.error = () => {};
    expect(await parseWithLlm("x", ctx, "2026-12-01", boom as never)).toBeNull();
    console.error = spy;
  });
});

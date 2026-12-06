// V2.1-A uçtan uca test: Pazar & Rakip Analizi (/api/v1/market-analysis, /pazar-analizi) ve
// Haftalık/Aylık Finansal Risk Raporları (/api/v1/risk-reports, /risk-raporlari, bildirim zili).
// Sunucu YERNEX_AI_OFFLINE=1 ile çalıştırılmalıdır (şablon mod; Anthropic'e istek atılmaz).
// API + gerçek veritabanı; tüm test kayıtlarını siler.
// Çalıştırma: sunucu açıkken `node tests/e2e/step9.e2e.mjs` (adres: E2E_BASE_URL, varsayılan http://localhost:3123)
import { PrismaClient } from "@prisma/client";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3123";
const prisma = new PrismaClient();

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
};
const j = (x) => JSON.stringify(x)?.slice(0, 600);

function makeVkn() {
  const d = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    const tmp = (d[i] + 9 - i) % 10;
    let v = (tmp * 2 ** (9 - i)) % 9;
    if (tmp !== 0 && v === 0) v = 9;
    sum += v;
  }
  return d.join("") + ((10 - (sum % 10)) % 10);
}

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
const addMonths = (mk, n) => { const [y, m] = mk.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const M0 = today.slice(0, 7), M1 = addMonths(M0, -1), M2 = addMonths(M0, -2), M3 = addMonths(M0, -3);

let token, companyId;
const userIds = [];
const call = async (method, path, { body, as, cid } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body && { "content-type": "application/json" }),
      authorization: `Bearer ${as ?? token}`,
      ...((cid ?? companyId) && { "x-company-id": cid ?? companyId }),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get("content-type") ?? "";
  return { status: res.status, json: ct.includes("json") ? await res.json() : null };
};
const api = (method, path, body, as) => call(method, path, { body, as });
const page = async (path, as = token) => {
  const res = await fetch(BASE + path, { redirect: "manual", headers: { cookie: `session=${as}; active_company=${companyId}` } });
  return { status: res.status, html: await res.text() };
};

const stamp = Date.now();
const email = `e2e9-${stamp}@test.invalid`;
const viewerEmail = `e2e9-viewer-${stamp}@test.invalid`;

try {
  console.log(`Hazırlık (bugün ${today})`);
  let r = await api("POST", "/api/v1/auth/register", { name: "E2E Strateji", email, password: "Test12345", passwordConfirm: "Test12345" });
  token = r.json.data.token; userIds.push(r.json.data.user.id);
  r = await api("POST", "/api/v1/companies", { name: "E2E9 Strateji Ltd. Şti.", type: "LIMITED", taxNumber: makeVkn(), taxOffice: "Maslak", mersisNo: "0" + String(stamp).padStart(15, "0").slice(-15), tradeRegistryNo: "E2E-9" });
  companyId = r.json.data?.id;
  check("şirket 201", r.status === 201, j(r.json));
  r = await api("POST", "/api/v1/auth/register", { name: "E2E İzleyici", email: viewerEmail, password: "Test12345", passwordConfirm: "Test12345" });
  const viewerToken = r.json.data.token; userIds.push(r.json.data.user.id);
  await prisma.companyMember.create({ data: { userId: r.json.data.user.id, companyId, role: "VIEWER" } });

  // ---------------------------------------------------------------------------
  console.log("Pazar Analizi — API");
  r = await api("POST", "/api/v1/market-analysis", { sectorOrService: "ab" });
  check("kısa tanım → 422 + alan hatası", r.status === 422 && !!r.json.error.fieldErrors?.sectorOrService, j(r.json));
  r = await api("POST", "/api/v1/market-analysis", { sectorOrService: "KOBİ'lere bulut ön muhasebe yazılımı" });
  const ma = r.json?.data;
  check("analiz 201", r.status === 201, j(r.json));
  check("çevrimdışı → TEMPLATE modu + uyarı metni", ma?.mode === "TEMPLATE" && /şablon/i.test(ma?.disclaimer ?? ""), j(ma));
  check("hedef pazar varsayılanı Türkiye", ma?.targetRegion === "Türkiye");
  check("1) rakip kartları: ≥3, hepsi 'Örnek' (gerçek şirket uydurulmaz)", ma?.competitors?.length >= 3 && ma.competitors.every((c) => c.isExample && c.name.startsWith("Örnek")));
  check("rakip kartı alanları (hizmet, fiyat modeli/aralığı, güçlü/zayıf)", ma?.competitors?.every((c) => c.services && c.pricingModel && c.priceRange && c.strengths && c.weaknesses));
  const p = ma?.pricing;
  check("2) fiyat bandı: min < ortalama < premium (TRY)", p?.currency === "TRY" && p.minimum.amount < p.average.amount && p.average.amount < p.premium.amount, j(p));
  check("3) strateji: tam 3 aksiyon", ma?.strategy?.length === 3 && ma.strategy.every((s) => s.title && s.detail && s.horizon));
  r = await api("GET", "/api/v1/market-analysis");
  check("liste 200 + yeni analiz ilk sırada", r.status === 200 && r.json.data[0]?.id === ma?.id && r.json.data[0].competitorCount === ma.competitors.length, j(r.json));
  r = await api("GET", `/api/v1/market-analysis/${ma?.id}`);
  check("detay 200 (aynı içerik)", r.status === 200 && r.json.data.strategy.length === 3 && r.json.data.summary === ma.summary);
  r = await api("GET", "/api/v1/market-analysis/olmayan-id");
  check("bilinmeyen id → 404", r.status === 404, String(r.status));
  r = await api("POST", "/api/v1/market-analysis", { sectorOrService: "web tasarım" }, viewerToken);
  check("İzleyici analiz başlatamaz → 403", r.status === 403, String(r.status));
  r = await api("GET", "/api/v1/market-analysis", undefined, viewerToken);
  check("İzleyici geçmişi okuyabilir → 200", r.status === 200 && r.json.data.length === 1);
  r = await call("GET", "/api/v1/market-analysis", { cid: "baska-sirket" });
  check("üye olunmayan şirket → 403", r.status === 403, String(r.status));

  // Günlük sınır: 20/şirket (AI maliyet koruması)
  await prisma.marketAnalysis.createMany({
    data: Array.from({ length: 19 }, () => ({ companyId, sectorOrService: "E2E dolgu", targetRegion: "Türkiye", competitorsJson: [], pricingSummary: {}, strategicAdvice: [], mode: "TEMPLATE" })),
  });
  r = await api("POST", "/api/v1/market-analysis", { sectorOrService: "web tasarım" });
  check("günlük sınır aşıldı → 429 RATE_LIMITED", r.status === 429 && r.json.error.code === "RATE_LIMITED", `${r.status} ${j(r.json)}`);

  console.log("Pazar Analizi — sayfa");
  let pg = await page(`/pazar-analizi?id=${ma?.id}`);
  check("/pazar-analizi 200 + 3 bölüm", pg.status === 200 && ["Rakip Şirketler", "Fiyat &amp; Konumlandırma", "YERNEX Strateji Tavsiyesi"].every((s) => pg.html.includes(s)), String(pg.status));
  check("menüde ayrı 'Strateji & Karar Destek' grubu + iki sekme", pg.html.includes("Strateji &amp; Karar Destek") && pg.html.includes('href="/pazar-analizi"') && pg.html.includes('href="/risk-raporlari"'));
  check("geçmiş analizler listesi", pg.html.includes('data-testid="market-history"') && pg.html.includes("KOBİ&#x27;lere bulut ön muhasebe yazılımı"));
  pg = await page("/pazar-analizi?id=olmayan-id");
  check("bilinmeyen analiz sayfası → 404", pg.status === 404 || pg.html.includes("NEXT_HTTP_ERROR_FALLBACK;404"), String(pg.status));

  // ---------------------------------------------------------------------------
  console.log("Risk Raporları — boş şirket");
  r = await api("POST", "/api/v1/risk-reports", { periodType: "YILLIK" });
  check("geçersiz dönem → 422", r.status === 422, String(r.status));
  r = await api("POST", "/api/v1/risk-reports", { periodType: "WEEKLY" });
  const w1 = r.json?.data;
  check("haftalık rapor 201", r.status === 201, j(r.json));
  check("dönem etiketi ISO hafta (YYYY-Www)", /^\d{4}-W\d{2}$/.test(w1?.periodLabel ?? ""), w1?.periodLabel);
  check("skor 0–100 tam sayı, 4 bileşen", Number.isInteger(w1?.riskScore) && w1.riskScore >= 0 && w1.riskScore <= 100 && w1.components.length === 4);
  check("boş şirket kritik değil", w1?.riskLevel !== "CRITICAL", w1?.riskLevel);
  check("nakit bileşeni: hareket yok → sürdürülebilir (0)", w1?.components.find((c) => c.key === "CASH")?.score === 0);
  check("en az bir tavsiye (reçete boş kalmaz)", w1?.recommendations?.length >= 1 && w1.recommendations[0].priority === 1);

  console.log("Risk Raporları — sıkıntılı senaryo");
  const cats = (await api("GET", "/api/v1/expense-categories")).json.data;
  const office = cats.find((c) => !c.isKkegDefault && c.name !== "Banka Masrafları");
  const kkegCat = cats.find((c) => c.isKkegDefault);
  const customer = (await api("POST", "/api/v1/contacts", { type: "MUSTERI", name: "E2E9 Müşteri", taxNumber: makeVkn(), taxOffice: "Maslak" })).json.data;
  // Son 3 ayda ödenmemiş giderler (nakit 0 → runway 0), vadesi geçmiş tahsil edilmemiş satış, KKEG gideri
  for (const m of [M3, M2, M1]) {
    r = await api("POST", "/api/v1/expenses", { categoryId: office.id, expenseDate: `${m}-10`, netAmount: "30000", vatRate: 20, stopajRate: "0" });
    if (r.status !== 201) throw new Error(`gider: ${j(r.json)}`);
  }
  r = await api("POST", "/api/v1/expenses", { categoryId: kkegCat.id, expenseDate: today, netAmount: "25000", vatRate: 0, stopajRate: "0", description: "Vergi cezası" });
  if (r.status !== 201) throw new Error(`KKEG gideri: ${j(r.json)}`);
  r = await api("POST", "/api/v1/invoices", { direction: "SATIS", type: "E_ARSIV", contactId: customer.id, issueDate: `${M1}-05`, dueDate: `${M1}-15`, items: [{ name: "Danışmanlık", quantity: "1", unitPrice: "10000", vatRate: 20 }] });
  if (r.status !== 201) throw new Error(`satış: ${j(r.json)}`);
  await api("PATCH", `/api/v1/invoices/${r.json.data.id}`, { status: "ONAYLANDI" });

  r = await api("POST", "/api/v1/risk-reports", { periodType: "WEEKLY" });
  const w2 = r.json?.data;
  const comp = (k) => w2?.components.find((c) => c.key === k);
  check("aynı dönem yeniden üretim → aynı kayıt güncellenir", r.status === 201 && w2?.id === w1?.id && w2.periodLabel === w1.periodLabel, j({ a: w1?.id, b: w2?.id }));
  check("nakit 0 + yakım → nakit bileşeni 100 (runway 0)", comp("CASH")?.score === 100 && w2.inputs.runwayMonths === "0.0", j(comp("CASH")));
  check("alacağın tamamı gecikmiş → tahsilat bileşeni 100", comp("COLLECTION")?.score === 100, j(comp("COLLECTION")));
  check("KKEG oranı yansıyor (gider bileşeni > 0)", comp("EXPENSE")?.score > 0 && Number(w2.inputs.kkegTry) >= 25000, j(comp("EXPENSE")));
  check("genel seviye CRITICAL (skor ≥ 75)", w2?.riskLevel === "CRITICAL" && w2.riskScore >= 75, `${w2?.riskScore} ${w2?.riskLevel}`);
  check("bulgular: nakit 3 ayın altında + gecikme oranı", w2?.findings.some((f) => f.key === "CASH") && w2.findings.some((f) => f.key === "COLLECTION" && /%100/.test(f.title)), j(w2?.findings));
  check("reçete önceliklendirilmiş: 1. sırada acil tavsiye, hepsinde ekran bağlantısı", w2?.recommendations[0].severity === "critical" && w2.recommendations.every((x, i) => x.priority === i + 1 && x.href.startsWith("/")), j(w2?.recommendations));
  check("tahsilat tavsiyesi gecikmiş faturalara yönlendirir", w2?.recommendations.some((x) => x.key === "COLLECTION" && x.href === "/satislar?durum=gecikmis"));
  r = await api("GET", "/api/v1/risk-reports?periodType=WEEKLY");
  check("haftalık geçmiş: dönem başına tek kayıt", r.status === 200 && r.json.data.length === 1, j(r.json));

  r = await api("GET", "/api/v1/notifications");
  const riskNote = r.json?.data?.items?.find((n) => n.kind === "RISK");
  check("bildirim zili: kritik risk uyarısı", r.status === 200 && riskNote?.severity === "critical" && riskNote.href.startsWith("/risk-raporlari"), j(r.json?.data?.items?.slice(0, 3)));

  r = await api("POST", "/api/v1/risk-reports", { periodType: "MONTHLY" });
  check("aylık rapor 201, etiket YYYY-MM", r.status === 201 && r.json.data.periodLabel === M0, j(r.json));
  r = await api("POST", "/api/v1/risk-reports", { periodType: "WEEKLY" }, viewerToken);
  check("İzleyici rapor üretemez → 403", r.status === 403, String(r.status));
  r = await api("GET", "/api/v1/risk-reports", undefined, viewerToken);
  check("İzleyici raporları okuyabilir (2 kayıt)", r.status === 200 && r.json.data.length === 2, j(r.json));

  console.log("Risk Raporları — sayfa");
  pg = await page("/risk-raporlari?donem=haftalik");
  check("/risk-raporlari 200: gösterge, kırılım, reçete", pg.status === 200 && pg.html.includes('data-testid="risk-gauge"') && pg.html.includes("Risk kırılımı") && pg.html.includes("Finansal Tavsiye Reçetesi"), String(pg.status));
  check("kritik seviye metinle gösteriliyor (yalnız renk değil)", pg.html.includes("Kritik Risk") && pg.html.includes('aria-valuenow="'));
  check("'Yeni Rapor Oluştur' butonu (yazma yetkisi)", pg.html.includes("Yeni Rapor Oluştur"));
  const vpg = await page("/risk-raporlari?donem=haftalik", viewerToken);
  check("İzleyici sayfayı görür ama buton yok", vpg.status === 200 && vpg.html.includes("Finansal Tavsiye Reçetesi") && !vpg.html.includes("Yeni Rapor Oluştur"));
  // Otomatik üretim: bu ayın raporu silinirse sayfa açılışında yeniden oluşur
  await prisma.riskReport.deleteMany({ where: { companyId, periodType: "MONTHLY" } });
  pg = await page("/risk-raporlari?donem=aylik");
  const regenerated = await prisma.riskReport.count({ where: { companyId, periodType: "MONTHLY", periodLabel: M0 } });
  check("aylık sekme açılınca dönemin raporu otomatik üretilir", pg.status === 200 && regenerated === 1 && pg.html.includes("Genel Finansal Risk Skoru"), `${pg.status} ${regenerated}`);
} catch (e) {
  fail++;
  console.error("HATA:", e);
} finally {
  if (process.env.E2E_KEEP === "1" && companyId) {
    // Görsel kontrol için veriyi bırak; sonra e2e9-…@test.invalid kullanıcısı ve şirketi elle silinmeli.
    console.log(`\nE2E_KEEP: veriler silinmedi.\n  session=${token}\n  active_company=${companyId}\n  users=${userIds.join(",")}`);
    await prisma.$disconnect();
    process.exit(fail ? 1 : 0);
  }
  console.log("Temizlik");
  if (companyId) {
    await prisma.transactionAllocation.deleteMany({ where: { transaction: { companyId } } });
    await prisma.company.delete({ where: { id: companyId } }).then(
      () => console.log("  şirket silindi (analiz + risk raporları cascade)"),
      (e) => console.log("  şirket silinemedi:", e.message),
    );
    console.log(`  kalan analiz/rapor: ${await prisma.marketAnalysis.count({ where: { companyId } })}/${await prisma.riskReport.count({ where: { companyId } })}`);
  }
  if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  console.log(`  kalan test kullanıcısı: ${await prisma.user.count({ where: { email: { in: [email, viewerEmail] } } })}`);
  await prisma.$disconnect();
  console.log(`\nSONUÇ: ${pass} başarılı, ${fail} başarısız`);
  process.exit(fail ? 1 : 0);
}

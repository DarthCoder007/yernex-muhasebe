// Adım 6 uçtan uca test: YERNEX AI asistanı — niyet ayrıştırma (fatura, gider, cari, virman), form ön doldurma
// aksiyonları, canlı finansal sorguların report.service ile birebir tutarlılığı, VIEWER kısıtı, doğrulama ve
// YERNEX marka render'ı. API + gerçek veritabanı; tüm kayıtları siler.
// Çalıştırma: sunucu açıkken `node tests/e2e/step6.e2e.mjs` (adres: E2E_BASE_URL, varsayılan http://localhost:3123)
import { PrismaClient } from "@prisma/client";
import Decimal from "decimal.js";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3123";
const prisma = new PrismaClient();
Decimal.set({ rounding: Decimal.ROUND_HALF_UP });

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
};
const j = (x) => JSON.stringify(x);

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
function makeIban() {
  const bban = "00062" + "0" + Array.from({ length: 16 }, () => Math.floor(Math.random() * 10)).join("");
  let rem = 0; for (const ch of bban + "292700") rem = (rem * 10 + Number(ch)) % 97;
  return "TR" + String(98 - rem).padStart(2, "0") + bban;
}

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

let token, companyId;
const userIds = [];
const call = async (method, path, { body, as, cid } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body !== undefined && { "content-type": "application/json" }),
      ...(as !== null && { authorization: `Bearer ${as ?? token}` }),
      ...((cid ?? companyId) && { "x-company-id": cid ?? companyId }),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get("content-type") ?? "";
  return { status: res.status, json: ct.includes("json") ? await res.json() : null };
};
const api = (method, path, body, as) => call(method, path, { body, as });
const ask = (message, command, as) => call("POST", "/api/v1/ai-assistant", { body: { message, ...(command && { command }) }, as });

const stamp = Date.now();
const email = `e2e6-${stamp}@test.invalid`;
const viewerEmail = `e2e6-viewer-${stamp}@test.invalid`;

try {
  console.log(`Hazırlık (bugün ${today})`);
  let r = await api("POST", "/api/v1/auth/register", { name: "E2E Adım6", email, password: "Test12345", passwordConfirm: "Test12345" });
  token = r.json.data.token; userIds.push(r.json.data.user.id);
  r = await api("POST", "/api/v1/companies", { name: "E2E YERNEX A.Ş.", type: "AS", taxNumber: makeVkn(), taxOffice: "Kadıköy", mersisNo: "0" + String(Date.now()).padStart(15, "0").slice(-15), tradeRegistryNo: "E2E-1" });
  companyId = r.json.data.id;
  check("şirket 201", r.status === 201, j(r.json));

  const acme = (await api("POST", "/api/v1/contacts", { type: "MUSTERI", name: "Acme Teknoloji A.Ş.", taxNumber: makeVkn(), taxOffice: "Maslak", isEInvoiceUser: true })).json.data;
  const bulut = (await api("POST", "/api/v1/contacts", { type: "TEDARIKCI", name: "Bulut Yazılım Ltd. Şti.", taxNumber: makeVkn(), taxOffice: "Şişli" })).json.data;
  const garanti = (await api("POST", "/api/v1/accounts", { name: "Garanti TL", type: "BANKA", currency: "TRY", bankName: "Garanti", iban: makeIban(), openingBalance: "50000" })).json.data;
  const accounts = (await api("GET", "/api/v1/accounts")).json.data.accounts;
  const kasa = accounts.find((a) => a.type === "KASA");
  const cats = (await api("GET", "/api/v1/expense-categories")).json.data;
  const catYemek = cats.find((c) => c.name === "Yemek & İkram");
  const catCeza = cats.find((c) => c.isKkegDefault);
  check("cari, hesap ve 15 kategori (A.Ş.: + Huzur Hakkı) hazır", !!(acme?.id && bulut?.id && garanti?.id && kasa?.id) && cats.length === 15);

  const line = (o = {}) => ({ name: "Yazılım hizmeti", quantity: "1", unitPrice: "1000", vatRate: 20, ...o });
  const approve = (id) => api("PATCH", `/api/v1/invoices/${id}`, { status: "ONAYLANDI" });
  // Bu ay onaylı satış (vade +15 gün) → KDV + 30 gün tahsilatı
  const s1 = (await api("POST", "/api/v1/invoices", { direction: "SATIS", type: "E_FATURA", contactId: acme.id, issueDate: today, dueDate: addDays(today, 15), items: [line({ unitPrice: "10000" })] })).json.data.id;
  await approve(s1);
  // Vadesi 10 gün geçmiş satış
  const s2 = (await api("POST", "/api/v1/invoices", { direction: "SATIS", type: "E_FATURA", contactId: acme.id, issueDate: addDays(today, -40), dueDate: addDays(today, -10), items: [line({ unitPrice: "4000" })] })).json.data.id;
  await approve(s2);
  // Onaylı alış (vadesiz → ödeme bugün sayılır)
  const p1 = (await api("POST", "/api/v1/invoices", { direction: "ALIS", type: "E_FATURA", contactId: bulut.id, invoiceNumber: `BLT${today.slice(0, 4)}000000001`, issueDate: today, items: [line({ unitPrice: "2000" })] })).json.data.id;
  await approve(p1);
  // KKEG gider (ödenmemiş) + vadeli gider
  const e1 = (await api("POST", "/api/v1/expenses", { categoryId: catCeza.id, expenseDate: today, netAmount: "750", vatRate: 0, stopajRate: "0", isKkeg: true })).json.data;
  const e2 = (await api("POST", "/api/v1/expenses", { categoryId: catYemek.id, expenseDate: today, dueDate: addDays(today, 10), netAmount: "500", vatRate: 10, stopajRate: "0" })).json.data;
  check("örnek belgeler oluştu", !!(s1 && s2 && p1 && e1?.id && e2?.id), j({ e1, e2 }));

  const counts = async () => ({
    invoices: await prisma.invoice.count({ where: { companyId } }),
    expenses: await prisma.expense.count({ where: { companyId } }),
    contacts: await prisma.contact.count({ where: { companyId } }),
    transactions: await prisma.transaction.count({ where: { companyId } }),
  });
  const before = await counts();

  // ---------------------------------------------------------------------------
  console.log("Niyet: CREATE_INVOICE");
  r = await ask("Acme'ye 15.000 TL + %20 KDV danışmanlık hizmeti faturası kes");
  let d = r.json?.data;
  const rules = d?.source === "rules";
  check("200 + CREATE_INVOICE", r.status === 200 && d.intent === "CREATE_INVOICE", j(r.json));
  check("aksiyon: /satislar/yeni, otomatik", d.action?.kind === "invoice" && d.action.auto === true && d.action.route === "/satislar/yeni");
  check("cari eşleşti (Acme id)", d.action?.prefill.contactId === acme.id, j(d.action));
  if (rules) {
    check("prefill: kalem, birim fiyat (TR), KDV, TRY", j(d.action.prefill) === j({ direction: "SATIS", contactId: acme.id, itemName: "Danışmanlık hizmeti", quantity: "1", unitPrice: "15000,00", currency: "TRY", vatRate: "20" }), j(d.action.prefill));
  }
  check("en fazla 3 madde, e-Fatura önerisi", d.steps.length <= 3 && d.steps[0].includes("e-Fatura"), j(d.steps));
  check("tahmini toplam 18.000", d.steps.some((s) => s.includes("18.000,00")), j(d.steps));

  r = await ask("Bulut Yazılım'dan gelen 3.000 TL alış faturası oluştur");
  d = r.json.data;
  check("alış faturası → /satislar/yeni?yon=alis + tedarikçi", d.action?.route === "/satislar/yeni?yon=alis" && d.action.prefill.direction === "ALIS" && d.action.prefill.contactId === bulut.id, j(d.action));

  r = await ask("Bilinmeyen Holding'e 5.000 TL fatura kes");
  d = r.json.data;
  check("eşleşmeyen cari: contactId yok, uyarı maddesi", d.intent === "CREATE_INVOICE" && !d.action.prefill.contactId, j(d));

  console.log("Niyet: ADD_EXPENSE");
  r = await ask("Müşteri yemeği için 1.200 TL harcadım");
  d = r.json.data;
  check("ADD_EXPENSE → /giderler", d.intent === "ADD_EXPENSE" && d.action?.kind === "expense" && d.action.route === "/giderler", j(d));
  check("kategori Yemek & İkram", d.action.prefill.categoryId === catYemek.id, j(d.action.prefill));
  if (rules) check("KDV dahil 1.200 → net 1.000,00, peşin, KKEG değil", d.action.prefill.netAmount === "1000,00" && d.action.prefill.paidNow === true && d.action.prefill.isKkeg === false, j(d.action.prefill));
  check("maddelerde KDV ayrıştırması", d.steps.some((s) => s.includes("KDV dahil") && s.includes("1.000,00")), j(d.steps));

  r = await ask("Vergi dairesine 500 TL gecikme zammı ödedim");
  d = r.json.data;
  check("KKEG olasılığı: kategori + isKkeg=true", d.action?.prefill.categoryId === catCeza.id && d.action.prefill.isKkeg === true, j(d.action));
  check("KKEG uyarısı maddede", d.steps.some((s) => s.includes("KKEG olabilir")), j(d.steps));

  r = await ask("AWS sunucu faturası 120 dolar + KDV, henüz ödenmedi");
  d = r.json.data;
  if (rules) {
    const yazilim = cats.find((c) => c.name === "Yazılım & Abonelik");
    check("döviz gider: USD, net 120,00, vadeli, Yazılım kategorisi", d.intent === "ADD_EXPENSE" && d.action.prefill.currency === "USD" && d.action.prefill.netAmount === "120,00" && d.action.prefill.paidNow === false && d.action.prefill.categoryId === yazilim.id, j(d));
  }

  console.log("Niyet: ADD_CONTACT");
  const newVkn = makeVkn();
  r = await ask(`Yeni tedarikçi ekle: Mavi Lojistik Ltd. Şti. VKN ${newVkn}`);
  d = r.json.data;
  check("ADD_CONTACT → /cariler, tedarikçi", d.intent === "ADD_CONTACT" && d.action?.route === "/cariler" && d.action.prefill.type === "TEDARIKCI", j(d));
  check("unvan + VKN + geçerlilik maddesi", d.action.prefill.name?.startsWith("Mavi Lojistik") && d.action.prefill.taxNumber === newVkn && d.steps.some((s) => s.includes("Geçerli VKN")), j(d));
  const badVkn = newVkn.slice(0, 9) + ((Number(newVkn[9]) + 1) % 10); // kontrol hanesi bozuk
  r = await ask(`Yeni müşteri ekle Deneme Ticaret VKN ${badVkn}`);
  check("hatalı VKN uyarısı", r.json.data.steps.some((s) => s.includes("Geçersiz VKN")), j(r.json.data.steps));

  console.log("Niyet: RECORD_TRANSFER");
  r = await ask("Garanti hesabından kasaya 2.500 TL virman yap");
  d = r.json.data;
  check("RECORD_TRANSFER → /kasa-banka", d.intent === "RECORD_TRANSFER" && d.action?.route === "/kasa-banka", j(d));
  check("kaynak Garanti, hedef Kasa, 2500,00", d.action.prefill.sourceAccountId === garanti.id && d.action.prefill.targetAccountId === kasa.id && d.action.prefill.amount === "2500,00", j(d.action.prefill));

  const after = await counts();
  check("AI hiçbir kaydı kendisi oluşturmadı", j(before) === j(after), j({ before, after }));

  // ---------------------------------------------------------------------------
  console.log("QUERY_FINANCIALS — canlı veri tutarlılığı");
  const dash = (await api("GET", "/api/v1/reports/dashboard")).json.data;

  r = await ask("Bu ay ödeyeceğim KDV tutarını hesapla ve özetle.", "VAT");
  d = r.json.data;
  check("VAT komutu = dashboard KDV", d.query === "VAT" && d.data.amount === dash.vat.amount && d.data.kind === dash.vat.kind && d.data.outputVat === dash.vat.outputVat, j({ d: d.data, dash: dash.vat }));
  // Beklenen: hesaplanan 2.000 (s1) ; indirilecek 400 (p1) + 50 (e2, %10) ; e1 KKEG → hariç  → ödenecek 1.550
  check("KDV değeri elle hesapla tutarlı (2000 − 450 = 1550)", d.data.outputVat === "2000.00" && d.data.inputVat === "450.00" && d.data.amount === "1550.00", j(d.data));
  check("yanıtta ₺1.550,00 + rapor bağlantısı", d.reply.includes("1.550,00") && d.action?.kind === "navigate" && d.action.route === "/raporlar" && d.action.auto === false, j(d));

  r = await ask("Bu ay ne kadar KDV ödeyeceğim?");
  check("serbest metin KDV sorusu aynı rakam", r.json.data.query === "VAT" && r.json.data.data.amount === dash.vat.amount, j(r.json.data));

  r = await ask("Vadesi geçmiş tahsil edilmemiş faturaları listele.", "OVERDUE");
  d = r.json.data;
  check("OVERDUE = dashboard gecikmiş alacak", d.data.count === dash.overdue.count && d.data.amountTry === dash.overdue.amountTry && d.data.count === 1, j({ d: d.data, dash: dash.overdue }));
  check("madde: Acme · 10 gün gecikme", d.steps.length === 1 && d.steps[0].includes("Acme") && d.steps[0].includes("10 gün"), j(d.steps));

  r = await ask("Önümüzdeki 30 gün için nakit akışı tahmini çıkar.", "CASHFLOW");
  d = r.json.data;
  const inv = async (id) => (await api("GET", `/api/v1/invoices/${id}`)).json.data;
  const [i1, i2, i3] = await Promise.all([inv(s1), inv(s2), inv(p1)]);
  const expIn = new Decimal(i1.payableTotal).plus(i2.payableTotal);
  const expOut = new Decimal(i3.payableTotal).plus(e1.payableAmount).plus(e2.payableAmount);
  check("CASHFLOW: net nakit = dashboard", d.data.netCashTry === dash.cash.netCashTry, j({ d: d.data, cash: dash.cash }));
  check("CASHFLOW: tahsilat / ödeme toplamları", d.data.inflowTry === expIn.toFixed(2) && d.data.outflowTry === expOut.toFixed(2), j({ d: d.data, expIn, expOut }));
  check("CASHFLOW: tahmin = nakit + giriş − çıkış", d.data.projectedTry === new Decimal(dash.cash.netCashTry).plus(expIn).minus(expOut).toFixed(2) && d.data.to === addDays(today, 30));

  r = await ask("Bu yılki Kanunen Kabul Edilmeyen Giderlerimi özetle.", "KKEG");
  d = r.json.data;
  const acc = (await api("GET", `/api/v1/reports/accountant?from=${today.slice(0, 4)}-01-01&to=${today}`)).json.data;
  check("KKEG = mali müşavir raporu KKEG toplamı", d.data.totalTry === acc.summary.kkeg.totalTry && d.data.count === 1 && d.data.totalTry === "750.00", j({ d: d.data, acc: acc.summary.kkeg }));
  check("KKEG maddesi kategori adını içerir", d.steps[0]?.includes(catCeza.name), j(d.steps));

  r = await ask("Kaç ay runway'imiz kaldı?");
  d = r.json.data;
  check("RUNWAY serbest metin → burn verisi", d.query === "RUNWAY" && d.data.netCashTry === dash.cash.netCashTry && d.data.monthlyNetBurn === dash.burn.monthlyNetBurn, j(d));

  r = await ask("Bankada ne kadar param var?");
  check("CASH → net nakit", r.json.data.query === "CASH" && r.json.data.data.netCashTry === dash.cash.netCashTry, j(r.json.data));

  r = await ask("KKEG nedir?");
  d = r.json.data;
  check("vergi mevzuatı sorusu (TAX_QA) + uyarı", d.query === "TAX_QA" && /Kanunen Kabul Edilmeyen/i.test(d.reply) && d.steps[0].includes("mali müşavir"), j(d));
  r = await ask("Kira stopajı oranı nedir?");
  check("kira stopajı %20", r.json.data.reply.includes("%20"), j(r.json.data));

  r = await ask("merhaba nasılsın");
  check("anlaşılmayan → UNKNOWN + 3 örnek", r.json.data.intent === "UNKNOWN" && r.json.data.steps.length === 3, j(r.json.data));

  // ---------------------------------------------------------------------------
  console.log("Doğrulama & yetki");
  r = await ask("   ");
  check("boş mesaj → 422", r.status === 422, j(r.json));
  r = await ask("x".repeat(1001));
  check("1000+ karakter → 422", r.status === 422);
  r = await ask("kdv", "SILME");
  check("geçersiz komut → 422", r.status === 422);
  r = await call("POST", "/api/v1/ai-assistant", { body: { message: "kdv" }, as: null, cid: null });
  check("oturumsuz → 401", r.status === 401, String(r.status));
  r = await call("POST", "/api/v1/ai-assistant", { body: { message: "kdv" }, cid: "baska-sirket" });
  check("üye olunmayan şirket → 403", r.status === 403, String(r.status));

  r = await api("POST", "/api/v1/auth/register", { name: "E2E İzleyici", email: viewerEmail, password: "Test12345", passwordConfirm: "Test12345" });
  const viewerToken = r.json.data.token; userIds.push(r.json.data.user.id);
  await prisma.companyMember.create({ data: { userId: r.json.data.user.id, companyId, role: "VIEWER" } });

  for (const [msg, route] of [
    ["Acme'ye 15.000 TL fatura kes", "/satislar"],
    ["Ofis kirası 25.000 TL ödedim", "/giderler"],
    ["Yeni müşteri ekle Deneme Ltd.", "/cariler"],
    ["Kasadan Garanti'ye 1.000 TL virman", "/kasa-banka"],
  ]) {
    r = await ask(msg, undefined, viewerToken);
    d = r.json.data;
    check(`VIEWER yazma reddi → ${route} (salt okunur bağlantı)`, r.status === 200 && d.denied === true && d.action?.kind === "navigate" && d.action.auto === false && d.action.route === route, j(d));
  }
  r = await ask("Bu ay ödeyeceğim KDV", "VAT", viewerToken);
  check("VIEWER sorgu yapabilir (KDV aynı rakam)", r.status === 200 && r.json.data.data.amount === dash.vat.amount && !r.json.data.denied);
  check("VIEWER isteklerinden de kayıt oluşmadı", j(await counts()) === j(before));

  // ---------------------------------------------------------------------------
  console.log("YERNEX marka & arayüz (SSR)");
  const cookie = `session=${token}; active_company=${companyId}`;
  const page = async (path, c = cookie) => {
    const res = await fetch(BASE + path, { headers: { cookie: c } });
    return { status: res.status, html: await res.text() };
  };
  let p = await page("/");
  check("dashboard <title> 'Genel Bakış · YERNEX'", p.html.includes("<title>Genel Bakış · YERNEX</title>"), p.html.match(/<title>[^<]*<\/title>/)?.[0]);
  check("dock: Yeni Fatura, Gider Ekle, Virman, YERNEX AI", ["Hızlı aksiyonlar", "Yeni Fatura", "Gider Ekle", "Virman", "YERNEX AI"].every((s) => p.html.includes(s)));
  check("sidebar logosu: by Shevodesign", p.html.includes("by Shevodesign"));
  p = await page("/", `session=${viewerToken}; active_company=${companyId}`);
  check("VIEWER dock'unda yazma butonları yok, AI var", p.html.includes("Hızlı aksiyonlar") && !p.html.includes("Gider Ekle") && p.html.includes("YERNEX AI"));
  p = await page("/giris", "");
  check("giriş ekranı YERNEX markalı", p.status === 200 && p.html.includes("YERNEX") && p.html.includes("by Shevodesign") && p.html.includes("<title>Giriş Yap · YERNEX</title>"));
  p = await page("/kayit", "");
  check("kayıt ekranı YERNEX markalı", p.html.includes("YERNEX hesabınızı oluşturun"));
  p = await page(`/satislar/${s1}`);
  check("yazdırılabilir fatura şablonunda YERNEX imzası", p.status === 200 && p.html.includes("Hazırlayan") && p.html.includes("by Shevodesign"));
} catch (e) {
  fail++;
  console.error("HATA:", e);
} finally {
  if (process.env.E2E_KEEP === "1" && companyId) {
    // Görsel kontrol için veriyi bırak (tarayıcıda bu çerezlerle açılır); sonra elle silinmeli.
    console.log(`\nE2E_KEEP: veriler silinmedi.\n  session=${token}\n  active_company=${companyId}\n  users=${userIds.join(",")}`);
    await prisma.$disconnect();
    process.exit(fail ? 1 : 0);
  }
  console.log("Temizlik");
  if (companyId) {
    await prisma.transactionAllocation.deleteMany({ where: { transaction: { companyId } } });
    await prisma.company.delete({ where: { id: companyId } }).then(
      () => console.log("  şirket silindi"),
      (e) => console.log("  şirket silinemedi:", e.message),
    );
  }
  if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  console.log(`  kalan test kullanıcısı: ${await prisma.user.count({ where: { email: { in: [email, viewerEmail] } } })}`);
  await prisma.$disconnect();
  console.log(`\nSONUÇ: ${pass} başarılı, ${fail} başarısız`);
  process.exit(fail ? 1 : 0);
}

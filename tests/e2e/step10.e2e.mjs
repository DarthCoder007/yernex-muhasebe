// V2.1-B uçtan uca test: AI Vision fiş tarama (/api/v1/expenses/scan-receipt), banka ekstresi içe aktarma
// (/api/v1/accounts/:id/import-statement) ve tekrarlayan faturalar (/api/v1/recurring-invoices, /satislar?yon=tekrarlayan).
// Sunucu YERNEX_AI_OFFLINE=1 ile çalıştırılmalıdır (fiş tarama "UNAVAILABLE" döner; Anthropic'e istek atılmaz).
// API + gerçek veritabanı; tüm test kayıtlarını siler (E2E_KEEP=1 hariç).
// Çalıştırma: sunucu açıkken `node tests/e2e/step10.e2e.mjs` (adres: E2E_BASE_URL, varsayılan http://localhost:3123)
import ExcelJS from "exceljs";
import { PrismaClient } from "@prisma/client";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3123";
const prisma = new PrismaClient();

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
};
const j = (x) => JSON.stringify(x)?.slice(0, 700);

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
/** Geçerli TR IBAN (mod 97): banka kodu 5 hane + rezerv 0 + 16 hane hesap. */
function makeIban() {
  const bban = "00062" + "0" + String(Math.floor(Math.random() * 1e15)).padStart(16, "0");
  const num = bban + "2927" + "00"; // T=29, R=27
  let rem = 0;
  for (const ch of num) rem = (rem * 10 + Number(ch)) % 97;
  return `TR${String(98 - rem).padStart(2, "0")}${bban}`;
}

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
const addMonths = (d, n) => {
  const [y, m, day] = d.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  return `${dt.toISOString().slice(0, 7)}-${String(Math.min(day, last)).padStart(2, "0")}`;
};
const addDays = (d, n) => { const [y, m, day] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10); };
const tr = (iso) => iso.split("-").reverse().join(".");

let token, companyId;
const userIds = [];
const call = async (method, path, { body, form, as, cid } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body && { "content-type": "application/json" }),
      authorization: `Bearer ${as ?? token}`,
      ...((cid ?? companyId) && { "x-company-id": cid ?? companyId }),
    },
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const ct = res.headers.get("content-type") ?? "";
  return { status: res.status, json: ct.includes("json") ? await res.json() : null };
};
const api = (method, path, body, as) => call(method, path, { body, as });
const upload = (path, file, name, extra = {}, as) => {
  const fd = new FormData();
  fd.set("file", new Blob([file]), name);
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  return call("POST", path, { form: fd, as });
};
const page = async (path, as = token) => {
  const res = await fetch(BASE + path, { redirect: "manual", headers: { cookie: `session=${as}; active_company=${companyId}` } });
  return { status: res.status, html: await res.text() };
};

// Küçük ama imzası geçerli PNG (1×1)
const PNG = Buffer.from("89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D4944415478DA63F8CFC0F01F0005000201E2E0F5A70000000049454E44AE426082", "hex");

const stamp = Date.now();
const email = `e2e10-${stamp}@test.invalid`;
const viewerEmail = `e2e10-viewer-${stamp}@test.invalid`;

try {
  console.log(`Hazırlık (bugün ${today})`);
  let r = await api("POST", "/api/v1/auth/register", { name: "E2E Operasyon", email, password: "Test12345", passwordConfirm: "Test12345" });
  token = r.json.data.token; userIds.push(r.json.data.user.id);
  r = await api("POST", "/api/v1/companies", { name: "E2E10 Operasyon Ltd. Şti.", type: "LIMITED", taxNumber: makeVkn(), taxOffice: "Maslak", mersisNo: "0" + String(stamp).padStart(15, "0").slice(-15), tradeRegistryNo: "E2E-10" });
  companyId = r.json.data?.id;
  check("şirket 201", r.status === 201, j(r.json));
  r = await api("POST", "/api/v1/auth/register", { name: "E2E İzleyici", email: viewerEmail, password: "Test12345", passwordConfirm: "Test12345" });
  const viewerToken = r.json.data.token; userIds.push(r.json.data.user.id);
  await prisma.companyMember.create({ data: { userId: r.json.data.user.id, companyId, role: "VIEWER" } });

  const cats = (await api("GET", "/api/v1/expense-categories")).json.data;
  const feeCat = cats.find((c) => c.name === "Banka Masrafları");
  const officeCat = cats.find((c) => c.name === "Kırtasiye & Ofis");

  // ===========================================================================
  console.log("B1 · Fiş / fatura tarama (AI kapalı)");
  r = await call("POST", "/api/v1/expenses/scan-receipt", { form: new FormData() });
  check("dosya yok → 422", r.status === 422 && !!r.json.error.fieldErrors?.file, j(r.json));
  r = await upload("/api/v1/expenses/scan-receipt", Buffer.from("merhaba dünya"), "fis.png");
  check("uzantı .png ama içerik değil → 422 (imza kontrolü)", r.status === 422 && /JPG, PNG, WEBP veya PDF/.test(r.json.error.message), j(r.json));
  r = await upload("/api/v1/expenses/scan-receipt", Buffer.alloc(5 * 1024 * 1024 + 10, 0xff), "buyuk.jpg");
  check("5 MB üstü → 422", r.status === 422, String(r.status));
  r = await upload("/api/v1/expenses/scan-receipt", PNG, "fis.png");
  check("geçerli görsel + çevrimdışı → 200 UNAVAILABLE + düzenli mesaj (arayüz bozulmaz)", r.status === 200 && r.json.data.status === "UNAVAILABLE" && r.json.data.result === null && /elle doldurabilirsiniz/.test(r.json.data.message), j(r.json));
  r = await upload("/api/v1/expenses/scan-receipt", Buffer.from("%PDF-1.4\n%\n"), "fatura.pdf");
  check("PDF kabul edilir → 200", r.status === 200 && r.json.data.status === "UNAVAILABLE", j(r.json));
  r = await upload("/api/v1/expenses/scan-receipt", PNG, "fis.png", {}, viewerToken);
  check("İzleyici tarayamaz → 403", r.status === 403, String(r.status));
  // Formdaki akış: taranan görsel fiş eki olarak gidere bağlanır
  const fd = new FormData();
  for (const [k, v] of Object.entries({ categoryId: officeCat.id, expenseDate: today, netAmount: "250", vatRate: "20", stopajRate: "0", description: "E2E10 taranan fiş" })) fd.set(k, v);
  fd.set("receipt", new Blob([PNG], { type: "image/png" }), "fis.png");
  r = await call("POST", "/api/v1/expenses", { form: fd });
  check("taranan fiş ekiyle gider 201 + ek bağlantısı", r.status === 201 && /\/api\/v1\/expenses\/.+\/receipt/.test(r.json.data.receiptUrl ?? ""), j(r.json));
  let pg = await page("/giderler");
  check("/giderler 200 + 'Yeni Gider' (yazma yetkisi)", pg.status === 200 && pg.html.includes("Yeni Gider"));
  pg = await page("/giderler", viewerToken);
  check("İzleyici: gider/tarama modalı yok", pg.status === 200 && !pg.html.includes("Yeni Gider"));

  // ===========================================================================
  console.log("B2 · Banka ekstresi içe aktarma");
  r = await api("POST", "/api/v1/accounts", { name: "E2E10 Banka", type: "BANKA", currency: "TRY", bankName: "Garanti BBVA", iban: makeIban(), openingBalance: "50000" });
  const bank = r.json.data;
  check("banka hesabı 201", r.status === 201, j(r.json));
  const cash = (await api("POST", "/api/v1/accounts", { name: "E2E10 Kasa", type: "KASA", currency: "TRY" })).json.data;

  const customer = (await api("POST", "/api/v1/contacts", { type: "MUSTERI", name: "Acme Teknoloji A.Ş.", taxNumber: makeVkn(), taxOffice: "Maslak" })).json.data;
  const supplier = (await api("POST", "/api/v1/contacts", { type: "TEDARIKCI", name: "Kağıtçı Kırtasiye Ltd. Şti.", taxNumber: makeVkn(), taxOffice: "Kadıköy" })).json.data;
  r = await api("POST", "/api/v1/invoices", { direction: "SATIS", type: "E_ARSIV", contactId: customer.id, issueDate: addDays(today, -20), dueDate: addDays(today, -5), items: [{ name: "Danışmanlık", quantity: "1", unitPrice: "10000", vatRate: 20 }] });
  const saleId = r.json.data.id;
  r = await api("PATCH", `/api/v1/invoices/${saleId}`, { status: "ONAYLANDI" });
  const saleNo = r.json.data.invoiceNumber;
  check("satış faturası onaylı (12.000 TL)", r.status === 200 && !!saleNo, j(r.json));
  r = await api("POST", "/api/v1/expenses", { categoryId: officeCat.id, contactId: supplier.id, expenseDate: addDays(today, -10), netAmount: "1250", vatRate: 20, stopajRate: "0", description: "Toner alımı" });
  const unpaidExpenseId = r.json.data.id;
  check("ödenmemiş gider (1.500 TL)", r.status === 201 && r.json.data.status === "ODENMEDI", j(r.json));

  const d1 = addDays(today, -3), d2 = addDays(today, -2), d3 = addDays(today, -1);
  const csv = [
    "T. GARANTİ BANKASI A.Ş.;Hesap Hareketleri",
    "Müşteri;E2E10 OPERASYON",
    "",
    "Tarih;Açıklama;Etiket;Tutar;Bakiye;Dekont No",
    `${tr(d1)};Devreden Bakiye;;;50.000,00;`,
    `${tr(d1)};GELEN EFT ACME TEKNOLOJI AS ${saleNo};;12.000,00;62.000,00;R-1`,
    `${tr(d2)} 10:15;EFT ÜCRETİ;;-8,50;61.991,50;R-2`,
    `${tr(d2)};KAĞITÇI KIRTASİYE ÖDEME;;-1.500,00;60.491,50;R-3`,
    `${tr(d3)};"MARKET ALIŞVERİŞİ; ŞUBE 12";;-45,00;60.446,50;`,
    `${tr(d3)};"MARKET ALIŞVERİŞİ; ŞUBE 12";;-45,00;60.401,50;`,
    ";Toplam;;10.401,50;;",
  ].join("\r\n");
  // Türkçe Windows kod sayfasıyla kaydedilmiş gibi: UTF-8 değil (İ, Ş, Ğ … 1254'te tek bayt)
  const win1254 = Buffer.from(
    [...csv].map((ch) => ({ "İ": 0xdd, "ı": 0xfd, "Ş": 0xde, "ş": 0xfe, "Ğ": 0xd0, "ğ": 0xf0, "Ü": 0xdc, "ü": 0xfc, "Ö": 0xd6, "ö": 0xf6, "Ç": 0xc7, "ç": 0xe7 })[ch] ?? ch.charCodeAt(0)),
  );
  const importPath = `/api/v1/accounts/${bank.id}/import-statement`;

  r = await upload(importPath, win1254, "garanti.csv");
  const pv = r.json?.data;
  check("önizleme 200 (CSV, Windows-1254, ; ayırıcı)", r.status === 200 && pv.format === "CSV", j(r.json));
  check("banka tanındı + başlık 4. satır", pv?.bank === "Garanti BBVA" && pv.headerRow === 3, j({ bank: pv?.bank, h: pv?.headerRow }));
  check("5 hareket; devreden/toplam satırları atlandı", pv?.rows.length === 5 && pv.skipped.length === 2, j(pv?.skipped));
  check("Türkçe karakterler doğru çözüldü", pv?.rows[1].description === "EFT ÜCRETİ" && pv.rows[3].description === "MARKET ALIŞVERİŞİ; ŞUBE 12", j(pv?.rows.map((x) => x.description)));
  check("tutarlar ve tarihler", j(pv?.rows.map((x) => [x.date, x.amount])) === j([[d1, "12000.00"], [d2, "-8.50"], [d2, "-1500.00"], [d3, "-45.00"], [d3, "-45.00"]]));
  check("toplamlar: giriş 12.000 · çıkış 1.598,50", pv?.counts.incoming === "12000.00" && pv.counts.outgoing === "1598.50" && pv.counts.new === 5);
  check("öneri: gelen EFT → satış faturası (tutar + unvan + no)", pv?.rows[0].suggestions[0]?.id === saleId && pv.rows[0].suggestions[0].score === 100, j(pv?.rows[0].suggestions));
  check("öneri: 1.500 TL çıkış → ödenmemiş gider", pv?.rows[2].suggestions[0]?.id === unpaidExpenseId && pv.rows[2].suggestions[0].kind === "EXPENSE", j(pv?.rows[2].suggestions));
  check("öneri: EFT ücreti → Banka Masrafları kategorisi", pv?.rows[1].suggestedCategory?.id === feeCat.id, j(pv?.rows[1].suggestedCategory));
  check("aynı gün/tutar/açıklamalı iki satır farklı hash", pv?.rows[3].hash !== pv?.rows[4].hash);
  check("önizleme veritabanına yazmaz", (await prisma.transaction.count({ where: { accountId: bank.id } })) === 0);

  const base = (x) => ({ line: x.line, date: x.date, description: x.description, amount: x.amount, reference: x.reference });
  const commitRows = [
    { ...base(pv.rows[0]), action: "INVOICE", targetId: saleId },
    { ...base(pv.rows[1]), action: "NEW_EXPENSE", categoryId: feeCat.id, vatRate: 0 },
    { ...base(pv.rows[2]), action: "EXPENSE", targetId: unpaidExpenseId },
    { ...base(pv.rows[3]), action: "NEW_EXPENSE", categoryId: officeCat.id, vatRate: 20 },
    { ...base(pv.rows[4]), action: "SKIP" },
  ];
  r = await api("POST", importPath, { rows: commitRows }, viewerToken);
  check("İzleyici içe aktaramaz → 403", r.status === 403, String(r.status));
  r = await api("POST", importPath, { rows: commitRows });
  check("onay: 4 içe aktarıldı, 1 atlandı", r.status === 200 && r.json.data.imported === 4 && r.json.data.skipped === 1 && r.json.data.errors === 0, j(r.json));

  const sale = (await api("GET", `/api/v1/invoices/${saleId}`)).json.data;
  check("satış faturası ODENDI (tahsilat bağlandı)", sale.status === "ODENDI", sale.status);
  const exp = (await api("GET", `/api/v1/expenses/${unpaidExpenseId}`)).json.data;
  check("gider ODENDI", exp.status === "ODENDI", exp.status);
  const acc = await prisma.account.findUnique({ where: { id: bank.id } });
  check("hesap bakiyesi: 50.000 + 12.000 − 8,50 − 1.500 − 45 = 60.446,50", acc.currentBalance.toFixed(2) === "60446.50", acc.currentBalance.toFixed(2));
  const feeExp = await prisma.expense.findFirst({ where: { companyId, description: "EFT ÜCRETİ" } });
  check("EFT ücreti peşin ödenmiş gider (KDV %0, tutar birebir)", feeExp?.status === "ODENDI" && feeExp.totalAmount.toFixed(2) === "8.50" && feeExp.vatAmount.toFixed(2) === "0.00");
  const mkt = await prisma.expense.findFirst({ where: { companyId, description: "MARKET ALIŞVERİŞİ; ŞUBE 12" } });
  check("KDV %20'li yeni gider: net + KDV = ekstre tutarı (kuruş farkı yok)", mkt?.netAmount.toFixed(2) === "37.50" && mkt.vatAmount.toFixed(2) === "7.50" && mkt.totalAmount.toFixed(2) === "45.00", j(mkt));
  check("4 hareket importHash ile kayıtlı", (await prisma.transaction.count({ where: { accountId: bank.id, importHash: { not: null } } })) === 4);

  r = await upload(importPath, win1254, "garanti.csv");
  check("aynı dosya tekrar: 4 'Zaten içe aktarılmış' + atlanan satır yeni", r.json.data.counts.duplicate === 4 && r.json.data.counts.new === 1 && r.json.data.rows[4].status === "NEW", j(r.json.data.counts));
  r = await api("POST", importPath, { rows: commitRows });
  check("aynı onay tekrar gönderilse: 4 DUPLICATE, çift kayıt yok", r.json.data.imported === 0 && r.json.data.duplicates === 4, j(r.json.data));
  const acc2 = await prisma.account.findUnique({ where: { id: bank.id } });
  check("bakiye değişmedi", acc2.currentBalance.toFixed(2) === "60446.50", acc2.currentBalance.toFixed(2));
  r = await api("POST", importPath, { rows: commitRows.map((x, i) => (i === 4 ? { ...x, action: "INVOICE", targetId: saleId } : x)) });
  check("çıkış hareketi satış faturasına bağlanamaz → satır hatası (diğerleri etkilenmez)", r.status === 200 && r.json.data.errors === 1 && /alış faturasına/.test(r.json.data.results[4].message), j(r.json.data.results[4]));

  // XLSX: Akbank benzeri, borç/alacak ayrı, tarih hücreleri Date
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Hareketler");
  ws.addRow(["AKBANK T.A.Ş. Hesap Ekstresi"]);
  ws.addRow([]);
  ws.addRow(["İşlem Tarihi", "Valör", "Açıklama", "Borç", "Alacak", "Bakiye", "Fiş No"]);
  ws.addRow([new Date(`${d1}T00:00:00Z`), new Date(`${d1}T00:00:00Z`), "HESAP İŞLETİM ÜCRETİ", 25, null, 100, "X1"]);
  ws.addRow([new Date(`${d2}T00:00:00Z`), new Date(`${d2}T00:00:00Z`), "GELEN HAVALE", null, 3000, 3100, "X2"]);
  const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
  r = await upload(importPath, xlsx, "akbank.xlsx");
  check("XLSX önizleme: banka, borç/alacak → işaretli tutar, Date hücreleri", r.status === 200 && r.json.data.format === "XLSX" && r.json.data.bank === "Akbank" && j(r.json.data.rows.map((x) => [x.date, x.amount, x.reference])) === j([[d1, "-25.00", "X1"], [d2, "3000.00", "X2"]]), j(r.json));

  const noHeader = `${tr(d1)};Kira;-15.000,00\r\n${tr(d2)};Tahsilat;2.000,00`;
  r = await upload(importPath, Buffer.from(noHeader), "basliksiz.csv");
  check("başlıksız dosya: satır yok, eşleme istenir (headerRow null + örnek satırlar)", r.status === 200 && r.json.data.headerRow === null && r.json.data.rows.length === 0 && r.json.data.sampleRows.length === 2, j(r.json));
  r = await upload(importPath, Buffer.from(noHeader), "basliksiz.csv", { mapping: JSON.stringify({ headerRow: 0, date: 0, description: 1, amount: 2 }) });
  check("elle sütun eşleme ile okunur (başlık satırı atlanır)", r.status === 200 && r.json.data.rows.length === 1 && r.json.data.rows[0].amount === "2000.00", j(r.json?.data?.rows));
  r = await upload(importPath, Buffer.from(noHeader), "basliksiz.csv", { mapping: JSON.stringify({ headerRow: 0, date: 0 }) });
  check("eksik eşleme → 422", r.status === 422, String(r.status));
  r = await upload(importPath, Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), "eski.xls");
  check("eski .xls → 422 + yönlendirme", r.status === 422 && /\.xlsx veya \.csv/.test(r.json.error.message), j(r.json));
  r = await upload(importPath, Buffer.from("%PDF-1.4"), "ekstre.pdf");
  check("PDF ekstre → 422", r.status === 422, String(r.status));
  r = await upload(`/api/v1/accounts/${cash.id}/import-statement`, win1254, "garanti.csv");
  check("kasa hesabına içe aktarma → 422", r.status === 422, String(r.status));
  r = await upload("/api/v1/accounts/olmayan/import-statement", win1254, "garanti.csv");
  check("bilinmeyen hesap → 404", r.status === 404, String(r.status));

  pg = await page("/kasa-banka");
  check("/kasa-banka: banka kartında 'Ekstre İçe Aktar'", pg.status === 200 && pg.html.includes("Ekstre İçe Aktar"));
  pg = await page("/kasa-banka", viewerToken);
  check("İzleyici: içe aktarma butonu yok", pg.status === 200 && !pg.html.includes("Ekstre İçe Aktar"));

  // ===========================================================================
  console.log("B3 · Tekrarlayan faturalar");
  const day = Math.min(Number(today.slice(8, 10)), 28);
  const anchor = `${today.slice(0, 8)}${String(day).padStart(2, "0")}`; // bu ayın kesim günü (≤ bugün)
  const start = addMonths(anchor, -2);
  const tpl = (over = {}) => ({
    name: "E2E10 Aylık bakım",
    contactId: customer.id,
    direction: "SALE",
    invoiceType: "E_ARSIV",
    frequency: "MONTHLY",
    startDate: start,
    dueDays: 15,
    autoApprove: true,
    items: [{ name: "Bakım hizmeti", quantity: "1", unitPrice: "5000", vatRate: "20" }],
    ...over,
  });
  r = await api("POST", "/api/v1/recurring-invoices", tpl({ endDate: addDays(start, -1) }));
  check("bitiş < başlangıç → 422 endDate", r.status === 422 && !!r.json.error.fieldErrors?.endDate, j(r.json));
  r = await api("POST", "/api/v1/recurring-invoices", tpl({ invoiceType: "E_FATURA" }));
  check("e-Fatura mükellefi olmayan alıcıya e-Fatura → 422", r.status === 422 && !!r.json.error.fieldErrors?.invoiceType, j(r.json));
  r = await api("POST", "/api/v1/recurring-invoices", tpl({ contactId: supplier.id }));
  check("satış şablonunda tedarikçi → 422", r.status === 422 && !!r.json.error.fieldErrors?.contactId, j(r.json));
  r = await api("POST", "/api/v1/recurring-invoices", tpl(), viewerToken);
  check("İzleyici şablon oluşturamaz → 403", r.status === 403, String(r.status));
  r = await api("POST", "/api/v1/recurring-invoices", tpl());
  const t1 = r.json?.data;
  check("şablon 201 (SALE → SATIS, kesim günü, tutar)", r.status === 201 && t1.direction === "SATIS" && t1.nextRunDate === start && t1.anchorDay === day && t1.payableTotal === "6000.00", j(r.json));

  const countGen = () => prisma.invoice.count({ where: { companyId, notes: { contains: "E2E10 Aylık bakım" } } });
  check("oluşturunca fatura üretilmez", (await countGen()) === 0);
  pg = await page("/satislar?yon=tekrarlayan", viewerToken);
  check("İzleyici sayfayı görür (liste), üretim olmaz", pg.status === 200 && (await countGen()) === 0 && pg.html.includes("E2E10 Aylık bakım") && !pg.html.includes("Şimdi Üret"));
  r = await api("POST", "/api/v1/recurring-invoices/run", undefined, viewerToken);
  check("İzleyici için açılış çalıştırması no-op", r.status === 200 && r.json.data.generated.length === 0 && (await countGen()) === 0, j(r.json));
  pg = await page("/satislar?yon=tekrarlayan");
  check("sayfa render'ı veri yazmaz (üretim açılıştaki API çağrısında)", pg.status === 200 && (await countGen()) === 0 && pg.html.includes("Şimdi Üret"));

  // Sayfa / panel açılışında istemcinin yaptığı çağrı — iki sekme + panel aynı anda açılmış gibi 3 eşzamanlı istek
  const runs = await Promise.all([1, 2, 3].map(() => api("POST", "/api/v1/recurring-invoices/run")));
  const generatedAll = runs.flatMap((x) => x.json?.data?.generated ?? []);
  check("açılış çalıştırması (3 eşzamanlı): kaçırılan 3 dönem tam bir kez üretildi", runs.every((x) => x.status === 200) && generatedAll.length === 3 && new Set(generatedAll.map((g) => g.runDate)).size === 3 && generatedAll.every((g) => g.approved) && (await countGen()) === 3, j(runs.map((x) => x.json)));
  const gen = await prisma.invoice.findMany({ where: { companyId, notes: { contains: "E2E10 Aylık bakım" } }, orderBy: { issueDate: "asc" } });
  check("dönem tarihleri start, +1 ay, +2 ay", j(gen.map((g) => g.issueDate.toISOString().slice(0, 10))) === j([start, addMonths(start, 1), addMonths(start, 2)]), j(gen.map((g) => g.issueDate)));
  check("otomatik onay: numaralı ONAYLANDI, vade +15 gün, 6.000 TL", gen.length === 3 && gen.every((g) => g.status === "ONAYLANDI" && g.invoiceNumber && g.payableTotal.toFixed(2) === "6000.00" && g.dueDate?.toISOString().slice(0, 10) === addDays(g.issueDate.toISOString().slice(0, 10), 15)));
  check("fatura notunda dönem etiketi", gen.every((g) => /Tekrarlayan fatura: E2E10 Aylık bakım · \S+ \d{4}/.test(g.notes ?? "")), j(gen.map((g) => g.notes)));
  pg = await page("/satislar?yon=tekrarlayan");
  check("şablon satırı: üretim sayısı ve son faturaya bağlantı", pg.html.includes('data-testid="recurring-row"') && /3(<!-- -->)? fatura üretildi/.test(pg.html) && pg.html.includes(`href="/satislar/${gen[2].id}"`));
  let t = (await api("GET", `/api/v1/recurring-invoices/${t1.id}`)).json.data;
  check("nextRunDate bir sonraki döneme ilerledi; sayaç 3", t.nextRunDate === addMonths(start, 3) && t.generatedCount === 3 && t.lastInvoiceId === gen[2].id, j(t));

  await Promise.all([page("/satislar?yon=tekrarlayan"), page("/"), api("POST", "/api/v1/recurring-invoices/run"), api("POST", "/api/v1/recurring-invoices/run")]);
  check("idempotent: tekrar açılış/çalıştırma yeni fatura üretmez", (await countGen()) === 3, String(await countGen()));

  r = await api("POST", `/api/v1/recurring-invoices/${t1.id}/generate`);
  check("'Şimdi Üret' → 201, bugünün tarihli 4. fatura", r.status === 201 && r.json.data.generated.length === 1 && (await countGen()) === 4, j(r.json));
  const early = await prisma.invoice.findUnique({ where: { id: r.json.data.generated[0].invoiceId } });
  check("erken üretilen faturanın tarihi bugün", early.issueDate.toISOString().slice(0, 10) === today);
  t = (await api("GET", `/api/v1/recurring-invoices/${t1.id}`)).json.data;
  check("takvim bir dönem daha ilerledi", t.nextRunDate === addMonths(start, 4), t.nextRunDate);

  r = await api("PATCH", `/api/v1/recurring-invoices/${t1.id}`, { isActive: false });
  check("duraklat → PAUSED", r.status === 200 && r.json.data.status === "PAUSED", j(r.json));
  r = await api("POST", `/api/v1/recurring-invoices/${t1.id}/generate`);
  check("duraklatılmış şablondan üretim → 409", r.status === 409, String(r.status));
  await prisma.recurringInvoice.update({ where: { id: t1.id }, data: { nextRunDate: new Date(`${addMonths(anchor, -5)}T00:00:00Z`) } });
  await api("POST", "/api/v1/recurring-invoices/run");
  check("duraklatılmışken günü gelse de üretilmez", (await countGen()) === 4);
  r = await api("PATCH", `/api/v1/recurring-invoices/${t1.id}`, { isActive: true });
  check("devam ettir → geçmiş dönemler atlanır (sonraki kesim ≥ bugün)", r.status === 200 && r.json.data.status === "ACTIVE" && r.json.data.nextRunDate >= today && (await countGen()) === 4, j(r.json));

  // Alış, taslak, 3 aylık, bugün başlar
  r = await api("POST", "/api/v1/recurring-invoices", { name: "E2E10 Kira (alış)", contactId: supplier.id, direction: "PURCHASE", invoiceType: "E_FATURA", frequency: "QUARTERLY", startDate: today, items: [{ name: "Ofis kirası", quantity: "1", unitPrice: "20000", vatRate: "20" }] });
  const t2 = r.json?.data;
  check("alış şablonu 201 (PURCHASE → ALIS, taslak)", r.status === 201 && t2.direction === "ALIS" && !t2.autoApprove, j(r.json));
  await api("POST", "/api/v1/recurring-invoices/run");
  const purchase = await prisma.invoice.findFirst({ where: { companyId, notes: { contains: "E2E10 Kira" } } });
  check("alış faturası TASLAK + deterministik belge no (16 karakter)", purchase?.direction === "ALIS" && purchase.status === "TASLAK" && /^TK\d{8}[A-Z0-9]{6}$/.test(purchase.invoiceNumber ?? ""), j(purchase));
  t = (await api("GET", `/api/v1/recurring-invoices/${t2.id}`)).json.data;
  check("3 aylık: sonraki kesim +3 ay", t.nextRunDate === addMonths(today, 3), t.nextRunDate);

  // Bitiş tarihi: 2 dönem sonra tamamlanır
  r = await api("POST", "/api/v1/recurring-invoices", tpl({ name: "E2E10 Sınırlı", startDate: addMonths(anchor, -2), endDate: addMonths(anchor, -1) }));
  const t3 = r.json.data;
  await api("POST", "/api/v1/recurring-invoices/run");
  t = (await api("GET", `/api/v1/recurring-invoices/${t3.id}`)).json.data;
  check("bitiş tarihli şablon: 2 fatura, sonra 'Tamamlandı'", t.generatedCount === 2 && t.status === "ENDED" && !t.isActive, j(t));
  r = await api("PATCH", `/api/v1/recurring-invoices/${t3.id}`, { isActive: true });
  check("tamamlanan şablon yeniden açılamaz → 409", r.status === 409, String(r.status));

  r = await api("GET", "/api/v1/recurring-invoices", undefined, viewerToken);
  check("İzleyici listeyi okur (3 şablon)", r.status === 200 && r.json.data.length === 3, j(r.json));
  r = await api("PATCH", `/api/v1/recurring-invoices/${t1.id}`, { isActive: false }, viewerToken);
  check("İzleyici duraklatamaz → 403", r.status === 403, String(r.status));
  r = await api("DELETE", `/api/v1/recurring-invoices/${t3.id}`);
  check("şablon silinir; üretilmiş faturalar kalır", r.status === 200 && (await prisma.invoice.count({ where: { companyId, notes: { contains: "E2E10 Sınırlı" } } })) === 2);
  pg = await page("/satislar");
  check("/satislar: 'Tekrarlayan Faturalar' sekmesi", pg.status === 200 && pg.html.includes("Tekrarlayan Faturalar"));
} catch (e) {
  fail++;
  console.error("HATA:", e);
} finally {
  if (process.env.E2E_KEEP === "1" && companyId) {
    console.log(`\nE2E_KEEP: veriler silinmedi.\n  session=${token}\n  active_company=${companyId}\n  users=${userIds.join(",")}`);
    await prisma.$disconnect();
    process.exit(fail ? 1 : 0);
  }
  console.log("Temizlik");
  if (companyId) {
    await prisma.transactionAllocation.deleteMany({ where: { transaction: { companyId } } });
    await prisma.company.delete({ where: { id: companyId } }).then(
      () => console.log("  şirket silindi (şablon, fatura, hareket, gider cascade)"),
      (e) => console.log("  şirket silinemedi:", e.message),
    );
    console.log(`  kalan şablon/fatura/hareket: ${await prisma.recurringInvoice.count({ where: { companyId } })}/${await prisma.invoice.count({ where: { companyId } })}/${await prisma.transaction.count({ where: { companyId } })}`);
  }
  if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  console.log(`  kalan test kullanıcısı: ${await prisma.user.count({ where: { email: { in: [email, viewerEmail] } } })}`);
  await prisma.$disconnect();
  console.log(`\nSONUÇ: ${pass} başarılı, ${fail} başarısız`);
  process.exit(fail ? 1 : 0);
}

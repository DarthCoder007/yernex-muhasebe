// Adım 5 uçtan uca test: startup dashboard metrikleri (nakit, burn/runway, KDV, gecikmiş alacak, 6 aylık seri),
// mali müşavir dönem raporu, Excel/CSV dışa aktarım ve VIEWER erişimi. API + gerçek veritabanı; tüm kayıtları siler.
// Çalıştırma: sunucu açıkken `npm run test:e2e` (adres: E2E_BASE_URL, varsayılan http://localhost:3123)
import { PrismaClient } from "@prisma/client";
import Decimal from "decimal.js";
import ExcelJS from "exceljs";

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

// --- tarih yardımcıları (İstanbul takvim günü) ---
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
const addMonths = (mk, n) => { const [y, m] = mk.split("-").map(Number); const i = y * 12 + m - 1 + n; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`; };
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monthEnd = (mk) => { const [y, m] = mk.split("-").map(Number); return `${mk}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`; };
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
  return { status: res.status, ct, headers: res.headers, json: ct.includes("json") ? await res.json() : null, res };
};
const api = (method, path, body, as) => call(method, path, { body, as });

const stamp = Date.now();
const email = `e2e5-${stamp}@test.invalid`;
const viewerEmail = `e2e5-viewer-${stamp}@test.invalid`;

try {
  console.log(`Hazırlık (bugün ${today}; burn ayları ${M3}, ${M2}, ${M1})`);
  let r = await api("POST", "/api/v1/auth/register", { name: "E2E Adım5", email, password: "Test12345", passwordConfirm: "Test12345" });
  token = r.json.data.token; userIds.push(r.json.data.user.id);
  r = await api("POST", "/api/v1/companies", { name: "E2E Rapor Ltd. Şti.", type: "LTD", taxNumber: makeVkn(), taxOffice: "Beşiktaş", mersisNo: "0" + String(Date.now()).padStart(15, "0").slice(-15), tradeRegistryNo: "E2E-1" });
  companyId = r.json.data.id;
  check("şirket 201", r.status === 201);

  r = await api("GET", "/api/v1/reports/dashboard");
  check("boş şirkette dashboard 200, her şey sıfır", r.status === 200 && r.json.data.cash.netCashTry === "0.00" && r.json.data.burn.sustainable === true && r.json.data.monthly.length === 6, j(r.json));

  const customer = (await api("POST", "/api/v1/contacts", { type: "MUSTERI", name: "Beta Teknoloji", taxNumber: makeVkn(), taxOffice: "Maslak" })).json.data;
  const supplier = (await api("POST", "/api/v1/contacts", { type: "TEDARIKCI", name: "Gama Bulut Hizmetleri", taxNumber: makeVkn(), taxOffice: "Şişli" })).json.data;
  const tryBank = (await api("POST", "/api/v1/accounts", { name: "Banka TL", type: "BANKA", currency: "TRY", bankName: "Banka", iban: makeIban(), openingBalance: "100000" })).json.data;
  const usdBank = (await api("POST", "/api/v1/accounts", { name: "Banka USD", type: "BANKA", currency: "USD", bankName: "Banka", iban: makeIban(), openingBalance: "1000" })).json.data;
  const card = (await api("POST", "/api/v1/accounts", { name: "Şirket Kartı", type: "KREDI_KARTI", currency: "TRY", openingBalance: "-5000" })).json.data;
  check("hesaplar oluştu", !!(tryBank?.id && usdBank?.id && card?.id));
  const cats = (await api("GET", "/api/v1/expense-categories")).json.data;
  const office = cats.find((c) => !c.isKkegDefault && c.name !== "Banka Masrafları");
  const kkegCat = cats.find((c) => c.isKkegDefault);

  const line = (o = {}) => ({ name: "Yazılım hizmeti", quantity: "1", unitPrice: "1000", vatRate: 20, ...o });
  const sale = async (issueDate, dueDate, items, extra = {}, approve = true) => {
    const res = await api("POST", "/api/v1/invoices", { direction: "SATIS", type: "E_ARSIV", contactId: customer.id, issueDate, dueDate, items, ...extra });
    if (res.status !== 201) throw new Error(`satış faturası: ${j(res.json)}`);
    if (approve) await api("PATCH", `/api/v1/invoices/${res.json.data.id}`, { status: "ONAYLANDI" });
    return res.json.data.id;
  };
  let purchaseNo = 0;
  const purchase = async (issueDate, net) => {
    const res = await api("POST", "/api/v1/invoices", { direction: "ALIS", type: "E_FATURA", contactId: supplier.id, invoiceNumber: `GMA2026${String(++purchaseNo).padStart(9, "0")}`, issueDate, items: [line({ unitPrice: net })] });
    if (res.status !== 201) throw new Error(`alış faturası: ${j(res.json)}`);
    await api("PATCH", `/api/v1/invoices/${res.json.data.id}`, { status: "ONAYLANDI" });
    return res.json.data.id;
  };
  const expense = async (expenseDate, net, o = {}) => {
    const res = await api("POST", "/api/v1/expenses", { categoryId: office.id, expenseDate, netAmount: net, vatRate: 20, stopajRate: "0", ...o });
    if (res.status !== 201) throw new Error(`gider: ${j(res.json)}`);
    return res.json.data.id;
  };

  // --- Burn ayları ---
  const overdueSaleId = await sale(`${M3}-05`, `${M3}-15`, [line({ unitPrice: "10000" })]);            // gelir 10.000 (vadesi geçmiş)
  await expense(`${M3}-10`, "30000");                                                                  // gider 30.000
  await sale(`${M2}-10`, `${M2}-20`, [line({ unitPrice: "1000", vatRate: 0, vatExemptionCode: "301" })], { type: "IHRACAT", currency: "USD", exchangeRate: "40" }); // 40.000 TL
  const exportSaleId = (await prisma.invoice.findFirst({ where: { companyId, type: "IHRACAT" } })).id;
  await api("POST", `/api/v1/invoices/${exportSaleId}/payments`, { accountId: usdBank.id, amount: "1000" }); // USD hesaba tahsil → bakiye 2000 USD
  await expense(`${M2}-12`, "30000");
  const upcomingSaleId = await sale(`${M1}-05`, addDays(today, 3), [line({ unitPrice: "20000" })]);  // gelir 20.000, 3 gün içinde vade
  await purchase(`${M1}-08`, "15000");                                                                 // gider 15.000
  await sale(`${M1}-09`, `${M1}-20`, [line({ unitPrice: "99999" })], {}, false);                      // taslak → hariç
  await sale(`${M1}-09`, `${M1}-20`, [line({ unitPrice: "88888" })], { type: "PROFORMA" });           // proforma → hariç
  const cancelledId = await sale(`${M1}-11`, `${M1}-20`, [line({ unitPrice: "77777" })]);
  await api("PATCH", `/api/v1/invoices/${cancelledId}`, { status: "IPTAL" });                         // iptal → hariç

  // --- İçinde bulunulan ay (KDV) ---
  await sale(today, addDays(today, 60), [line({ unitPrice: "1000", tevkifatCode: "602" })]);          // KDV 200, tevkifat 180 → satıcıya 20
  await sale(today, addDays(today, 60), [line({ unitPrice: "5000" })]);                               // KDV 1000
  await purchase(today, "2000");                                                                       // indirilecek 400
  await expense(today, "1000");                                                                        // indirilecek 200
  await expense(today, "500", { categoryId: kkegCat.id, description: "Trafik cezası" });               // KKEG → KDV 100 indirilemez
  check("test verisi oluştu", true);

  // ---------------------------------------------------------------------------
  console.log("Dashboard metrikleri");
  const fx = (await api("GET", "/api/v1/exchange-rates")).json.data;
  r = await api("GET", "/api/v1/reports/dashboard");
  const d = r.json.data;
  check("dashboard 200", r.status === 200, j(r.json));
  const usdTry = new Decimal(2000).mul(fx.rates.USD.buying).toDecimalPlaces(2);
  const liquid = new Decimal(100000).plus(usdTry);
  const netCash = liquid.minus(5000);
  check(`likidite = 100.000 + 2.000 USD × ${fx.rates.USD.buying} (alış)`, d.cash.liquidTry === liquid.toFixed(2), `${d.cash.liquidTry} ≠ ${liquid.toFixed(2)}`);
  check("kredi kartı borcu düşülür (−5.000)", d.cash.cardTry === "-5000.00" && d.cash.netCashTry === netCash.toFixed(2), j(d.cash));

  const avgIncome = new Decimal(10000 + 40000 + 20000).div(3).toDecimalPlaces(2);
  const avgExpense = new Decimal(30000 + 30000 + 15000).div(3).toDecimalPlaces(2);
  const burn = avgExpense.minus(avgIncome);
  check(`ort. gelir ${avgIncome} (taslak/proforma/iptal hariç, USD belge kuruyla)`, d.burn.avgIncome === avgIncome.toFixed(2), d.burn.avgIncome);
  check(`ort. gider ${avgExpense}`, d.burn.avgExpense === avgExpense.toFixed(2), d.burn.avgExpense);
  check(`aylık net yakım ${burn}`, d.burn.monthlyNetBurn === burn.toFixed(2) && d.burn.sustainable === false, j(d.burn));
  const runway = netCash.div(burn).toDecimalPlaces(1, Decimal.ROUND_DOWN).toFixed(1);
  check(`runway = net nakit / yakım = ${runway} ay`, d.burn.runwayMonths === runway, d.burn.runwayMonths);
  check("burn ayları son 3 tam ay", j(d.burn.months) === j([M3, M2, M1]), j(d.burn.months));

  check("bu ay KDV: hesaplanan 1.200 − tevkifat 180 = 1.020", d.vat.outputVat === "1020.00", d.vat.outputVat);
  check("indirilecek 400 + 200 = 600 (KKEG hariç)", d.vat.inputVat === "600.00", d.vat.inputVat);
  check("ödenecek KDV 420", d.vat.kind === "ODENECEK" && d.vat.amount === "420.00", j(d.vat));
  check("vadesi geçmiş alacak 12.000 (1 fatura)", d.overdue.amountTry === "12000.00" && d.overdue.count === 1, j(d.overdue));

  const byMonth = Object.fromEntries(d.monthly.map((m) => [m.month, m]));
  check("6 aylık seri: son ay bu ay", d.monthly.length === 6 && d.monthly[5].month === M0);
  check(`${M2}: gelir 40.000 / gider 30.000`, byMonth[M2]?.income === "40000.00" && byMonth[M2]?.expense === "30000.00", j(byMonth[M2]));
  check(`${M0}: gelir 6.000 / gider 2.000 + 1.000 + 500 = 3.500`, byMonth[M0]?.income === "6000.00" && byMonth[M0]?.expense === "3500.00", j(byMonth[M0]));

  check("aksiyon listesi: gecikmiş + 3 gün kalan, vadeye göre sıralı", j(d.actionInvoices.map((i) => i.id)) === j([overdueSaleId, upcomingSaleId]), j(d.actionInvoices.map((i) => [i.invoiceNumber, i.dueInDays])));
  check("dueInDays: gecikmiş > 0, yaklaşan = −3", d.actionInvoices[0]?.dueInDays > 0 && d.actionInvoices[1]?.dueInDays === -3);
  check("son giderler (en yeni önce, en fazla 6)", d.recentExpenses.length === 4 && d.recentExpenses[0].expenseDate === today);

  console.log("Devreden KDV");
  await purchase(today, "5000"); // +1000 indirilecek
  r = await api("GET", "/api/v1/reports/dashboard");
  check("indirilecek 1.600 > hesaplanan 1.020 → devreden 580", r.json.data.vat.kind === "DEVREDEN" && r.json.data.vat.amount === "580.00", j(r.json.data.vat));

  console.log("Kârlı senaryo → Sürdürülebilir");
  const bigSale = await sale(`${M1}-15`, `${M1}-25`, [line({ unitPrice: "100000" })]);
  r = await api("GET", "/api/v1/reports/dashboard");
  check("yakım ≤ 0 → sürdürülebilir, runway null", r.json.data.burn.sustainable === true && r.json.data.burn.runwayMonths === null, j(r.json.data.burn));
  await api("PATCH", `/api/v1/invoices/${bigSale}`, { status: "IPTAL" });

  // ---------------------------------------------------------------------------
  console.log("Mali müşavir raporu");
  const period = `from=${M0}-01&to=${monthEnd(M0)}`;
  r = await api("GET", `/api/v1/reports/accountant?${period}`);
  const rep = r.json.data;
  check("rapor 200", r.status === 200, j(r.json));
  check("satışlar: bu ay 2 onaylı fatura", rep.sales.length === 2, String(rep.sales.length));
  const s1 = rep.sales.find((x) => x.tevkifat !== "0.00");
  check("satış satırı: fatura no, VKN, matrah, oran, tevkifat, TL", /^ARS\d{13}$/.test(s1?.invoiceNumber ?? "") && s1.taxNumber === customer.taxNumber && s1.net === "1000.00" && s1.vatRates === "%20" && s1.tevkifatTry === "180.00" && s1.grandTotalTry === "1200.00", j(s1));
  check("ETTN dolu (onaylı e-Arşiv)", /^[0-9a-f-]{36}$/.test(s1?.ettn ?? ""));
  check("alış & giderler: 2 fatura + 2 gider", rep.purchases.length === 4 && rep.purchases.filter((x) => x.kind === "GIDER").length === 2);
  const kk = rep.purchases.find((x) => x.isKkeg);
  check("KKEG satırı: indirilecek KDV 0, KDV 100", kk?.deductibleVatTry === "0.00" && kk.vatTry === "100.00" && kk.category === kkegCat.name, j(kk));
  const sm = rep.summary;
  check("icmal: hesaplanan 1.200, tevkifat 180, satıcı payı 1.020", sm.sales.outputVatTry === "1200.00" && sm.sales.tevkifatTry === "180.00" && sm.sales.sellerVatTry === "1020.00", j(sm.sales));
  check("icmal: indirilecek 1.600 (alış 1.400 + gider 200), KKEG KDV 100", sm.purchases.deductibleVatTry === "1600.00" && sm.purchases.inputVatInvoicesTry === "1400.00" && sm.purchases.nonDeductibleVatTry === "100.00", j(sm.purchases));
  check("icmal: devreden 580", sm.vat.kind === "DEVREDEN" && sm.vat.amount === "580.00");
  check("icmal: KKEG toplamı 600 (KDV dahil)", sm.kkeg.totalTry === "600.00" && sm.kkeg.byCategory.length === 1, j(sm.kkeg));

  r = await api("GET", `/api/v1/reports/accountant?from=${M2}-01&to=${monthEnd(M2)}`);
  const usdRow = r.json.data.sales[0];
  check("ihracat (USD) satırı: 1.000 USD × 40 = 40.000 TL, KDV %0", r.json.data.sales.length === 1 && usdRow.currency === "USD" && usdRow.net === "1000.00" && usdRow.netTry === "40000.00" && usdRow.vatRates === "%0", j(usdRow));
  r = await api("GET", `/api/v1/reports/accountant?from=${M1}-01&to=${monthEnd(M1)}`);
  check("geçen ay: taslak, proforma ve iptaller hariç (1 satış)", r.json.data.sales.length === 1 && r.json.data.sales[0].net === "20000.00", j(r.json.data.sales.map((x) => x.net)));
  r = await api("GET", "/api/v1/reports/accountant?from=2026-12-10&to=2026-12-01");
  check("bitiş < başlangıç → 422", r.status === 422 && !!r.json.error.fieldErrors?.to, j(r.json));

  // ---------------------------------------------------------------------------
  console.log("Dışa aktarım");
  r = await call("GET", `/api/v1/reports/export?${period}&format=xlsx`);
  check("xlsx 200 + doğru içerik türü + ek dosya adı", r.status === 200 && r.ct.includes("spreadsheetml") && (r.headers.get("content-disposition") ?? "").includes(`mali-musavir_${M0}-01_${monthEnd(M0)}.xlsx`), `${r.status} ${r.ct}`);
  const buf = Buffer.from(await r.res.arrayBuffer());
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  check("3 sayfa: Satış Faturaları, Alış ve Giderler, Vergi İcmali", j(wb.worksheets.map((w) => w.name)) === j(["Satış Faturaları", "Alış ve Giderler", "Vergi İcmali"]));
  const ws = wb.getWorksheet("Satış Faturaları");
  check("satış sayfası: başlık + 2 satır + toplam", ws.getRow(3).getCell(1).value === "Fatura No" && ws.getRow(6).getCell(1).value === "TOPLAM", String(ws.getRow(6).getCell(1).value));
  check("TL karşılığı sayısal hücre", typeof ws.getRow(4).getCell(19).value === "number");
  const pws = wb.getWorksheet("Alış ve Giderler");
  const kkegCol = [];
  pws.eachRow((row, n) => { if (n > 3) kkegCol.push(row.getCell(14).value); });
  check("alış/gider sayfası KKEG sütunu Evet/Hayır", kkegCol.includes("Evet") && kkegCol.includes("Hayır"), j(kkegCol));

  r = await call("GET", `/api/v1/reports/export?${period}&format=csv&sheet=icmal`);
  // text() BOM'u sessizce atar; baytlara bakılır.
  const csvBytes = Buffer.from(await r.res.arrayBuffer());
  const csv = csvBytes.toString("utf8");
  check("CSV icmal: text/csv, UTF-8 BOM, devreden 580,00", r.ct.startsWith("text/csv") && csvBytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])) && csv.includes("Sonraki döneme devreden KDV;580,00"), csv.slice(0, 200));
  r = await call("GET", `/api/v1/reports/export?${period}&format=csv&sheet=alislar`);
  check("CSV alışlar: 4 satır + başlık", (await r.res.text()).trimEnd().split("\r\n").length === 5);
  r = await call("GET", `/api/v1/reports/export?${period}&format=pdf`);
  check("desteklenmeyen format → 422", r.status === 422);

  // ---------------------------------------------------------------------------
  console.log("Yetki");
  r = await api("POST", "/api/v1/auth/register", { name: "E2E İzleyici", email: viewerEmail, password: "Test12345", passwordConfirm: "Test12345" });
  const viewerToken = r.json.data.token; userIds.push(r.json.data.user.id);
  await prisma.companyMember.create({ data: { userId: r.json.data.user.id, companyId, role: "VIEWER" } });
  const reads = await Promise.all([
    api("GET", "/api/v1/reports/dashboard", undefined, viewerToken),
    api("GET", `/api/v1/reports/accountant?${period}`, undefined, viewerToken),
    call("GET", `/api/v1/reports/export?${period}`, { as: viewerToken }),
  ]);
  check("VIEWER raporları okuyabilir (3/3 → 200)", reads.every((x) => x.status === 200), reads.map((x) => x.status).join());
  r = await call("GET", "/api/v1/reports/dashboard", { cid: "baska-sirket" });
  check("üye olunmayan şirket → 403", r.status === 403);
  r = await fetch(BASE + "/api/v1/reports/export");
  check("oturumsuz dışa aktarım → 401", r.status === 401, String(r.status));

  // ---------------------------------------------------------------------------
  console.log("Sayfa render (SSR)");
  const cookie = `session=${token}; active_company=${companyId}`;
  for (const [path, needle] of [
    ["/", "Net Nakit Durumu"],
    ["/", "Devreden KDV"],
    ["/", "Aksiyon Gerektirenler"],
    [`/raporlar?bas=${M0}-01&bit=${monthEnd(M0)}`, s1.invoiceNumber],
    [`/raporlar?bas=${M0}-01&bit=${monthEnd(M0)}`, "KKEG İcmali"],
    ["/raporlar?bas=2026-12-10&bit=2026-12-01", "Bitiş tarihi başlangıçtan önce olamaz"],
  ]) {
    const res = await fetch(BASE + path, { headers: { cookie } });
    const html = await res.text();
    check(`${path} → ${res.status}, '${needle}'`, res.status === 200 && html.includes(needle));
  }
  const vHtml = await (await fetch(BASE + "/raporlar", { headers: { cookie: `session=${viewerToken}; active_company=${companyId}` } })).text();
  check("VIEWER /raporlar görüntüler (Excel indirme dahil)", vHtml.includes("Mali Müşavir Raporları") && vHtml.includes("Excel (.xlsx)"));
} catch (e) {
  fail++;
  console.error("HATA:", e);
} finally {
  if (process.env.E2E_KEEP === "1" && companyId) {
    // Görsel kontrol için veriyi bırak: tarayıcıda bu çerezlerle açılabilir; sonra E2E_CLEAN ile silinir.
    console.log(`
E2E_KEEP: veriler silinmedi.
  session=${token}
  active_company=${companyId}
  users=${userIds.join(",")}`);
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

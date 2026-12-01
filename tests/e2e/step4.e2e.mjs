// Adım 4 uçtan uca test: faturalar (vergi motoru, numaralama, ödemeler), giderler (KKEG, peşin ödeme, fiş),
// virman banka masrafı → gider, VIEWER yetkileri. API + gerçek veritabanı; oluşturduğu tüm kayıtları siler.
// Çalıştırma: sunucu açıkken `npm run test:e2e` (adres: E2E_BASE_URL, varsayılan http://localhost:3123)
import { PrismaClient } from "@prisma/client";
const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3123";
const prisma = new PrismaClient();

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
  const num = bban + "2927" + "00";
  let rem = 0; for (const ch of num) rem = (rem * 10 + Number(ch)) % 97;
  return "TR" + String(98 - rem).padStart(2, "0") + bban;
}

let token, companyId;
const userIds = [];
const call = async (method, path, { body, form, as } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body && { "content-type": "application/json" }),
      authorization: `Bearer ${as ?? token}`,
      ...(companyId && { "x-company-id": companyId }),
    },
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const ct = res.headers.get("content-type") ?? "";
  return { status: res.status, ct, json: ct.includes("json") ? await res.json() : null, res };
};
const api = (method, path, body, as) => call(method, path, { body, as });
const balanceOf = async (id) => (await prisma.account.findUnique({ where: { id } })).currentBalance.toFixed(2);

const stamp = Date.now();
const email = `e2e4-${stamp}@test.invalid`;
const viewerEmail = `e2e4-viewer-${stamp}@test.invalid`;

try {
  console.log("Hazırlık");
  let r = await api("POST", "/api/v1/auth/register", { name: "E2E Adım4", email, password: "Test12345", passwordConfirm: "Test12345" });
  token = r.json.data.token; userIds.push(r.json.data.user.id);
  r = await api("POST", "/api/v1/companies", { name: "E2E Fatura A.Ş.", type: "AS", taxNumber: makeVkn(), taxOffice: "Kadıköy", mersisNo: "0" + String(Date.now()).padStart(15, "0").slice(-15), tradeRegistryNo: "E2E-1" });
  check("şirket 201", r.status === 201, j(r.json));
  companyId = r.json.data.id;
  r = await api("POST", "/api/v1/contacts", { type: "MUSTERI", name: "E-Fatura Müşteri A.Ş.", taxNumber: makeVkn(), taxOffice: "Kozyatağı", isEInvoiceUser: true });
  const efCustomer = r.json.data;
  r = await api("POST", "/api/v1/contacts", { type: "MUSTERI", name: "Bireysel Müşteri" });
  const plainCustomer = r.json.data;
  r = await api("POST", "/api/v1/contacts", { type: "TEDARIKCI", name: "Tedarikçi Ltd.", taxNumber: makeVkn(), taxOffice: "Şişli" });
  const supplier = r.json.data;
  r = await api("POST", "/api/v1/accounts", { name: "İş Bankası TL", type: "BANKA", currency: "TRY", bankName: "İş", iban: makeIban(), openingBalance: "50000" });
  const bank = r.json.data;
  const kasa = await prisma.account.findFirst({ where: { companyId, type: "KASA" } });
  check("hazırlık tamam", !!(efCustomer?.id && plainCustomer?.id && supplier?.id && bank?.id && kasa));

  // ---------------------------------------------------------------------------
  console.log("Satış faturası — doğrulama kuralları");
  const line = (o = {}) => ({ name: "Danışmanlık", quantity: "1", unitPrice: "1000", vatRate: 20, ...o });
  const base = { direction: "SATIS", issueDate: "2026-12-01", dueDate: "2026-12-31" };
  r = await api("POST", "/api/v1/invoices", { ...base, type: "E_ARSIV", contactId: efCustomer.id, items: [line()] });
  check("e-Fatura mükellefine e-Arşiv → 422", r.status === 422, j(r.json));
  r = await api("POST", "/api/v1/invoices", { ...base, type: "E_FATURA", contactId: plainCustomer.id, items: [line()] });
  check("mükellef olmayana e-Fatura → 422", r.status === 422, j(r.json));
  r = await api("POST", "/api/v1/invoices", { ...base, type: "E_FATURA", contactId: efCustomer.id, items: [line({ vatRate: 0 })] });
  check("KDV %0 + istisna kodu yok → 422 (items.0.vatExemptionCode)", r.status === 422 && !!r.json.error.fieldErrors?.["items.0.vatExemptionCode"], j(r.json?.error?.fieldErrors));
  r = await api("POST", "/api/v1/invoices", { ...base, type: "E_FATURA", contactId: efCustomer.id, items: [line({ vatRate: 18 })] });
  check("KDV %18 → 422", r.status === 422);
  r = await api("POST", "/api/v1/invoices", { ...base, type: "E_FATURA", contactId: efCustomer.id, dueDate: "2026-11-01", items: [line()] });
  check("vade < tarih → 422", r.status === 422 && !!r.json.error.fieldErrors?.dueDate);
  r = await api("POST", "/api/v1/invoices", { ...base, type: "IHRACAT", contactId: plainCustomer.id, currency: "USD", exchangeRate: "42,5", items: [line()] });
  check("ihracatta KDV > 0 → 422", r.status === 422);
  r = await api("POST", "/api/v1/invoices", { ...base, type: "E_FATURA", contactId: supplier.id, items: [line()] });
  check("satış faturasında tedarikçi cari → 422", r.status === 422, j(r.json));

  console.log("Satış faturası — tevkifat + iskonto");
  r = await api("POST", "/api/v1/invoices", {
    ...base, type: "E_FATURA", contactId: efCustomer.id,
    items: [
      line({ name: "Temizlik hizmeti", quantity: "2", unitPrice: "1.000,00", discountRate: "10", tevkifatCode: "602" }),
      line({ name: "Malzeme", quantity: "1", unitPrice: "500", vatRate: 10 }),
    ],
  });
  check("fatura 201 (taslak)", r.status === 201, j(r.json));
  const inv1Id = r.json.data.id;
  r = await api("GET", `/api/v1/invoices/${inv1Id}`);
  let inv = r.json.data;
  check("ara toplam 2500 / iskonto 200 / matrah 2300", inv.subtotal === "2500.00" && inv.discountTotal === "200.00" && inv.netSubtotal === "2300.00", j([inv.subtotal, inv.discountTotal, inv.netSubtotal]));
  check("KDV 360 + 50 = 410", inv.vatTotal === "410.00", inv.vatTotal);
  check("tevkifat 9/10 × 360 = 324", inv.tevkifatTotal === "324.00", inv.tevkifatTotal);
  check("genel toplam 2710, ödenecek 2710 − 324 = 2386", inv.grandTotal === "2710.00" && inv.payableTotal === "2386.00", j([inv.grandTotal, inv.payableTotal]));
  check("KDV dökümü %10 ve %20", j(inv.vatBreakdown.map((b) => [b.vatRate, b.base, b.vatAmount])) === j([[10, "500.00", "50.00"], [20, "1800.00", "360.00"]]), j(inv.vatBreakdown));
  check("taslakta numara/ETTN yok, seri FTR", inv.status === "TASLAK" && inv.invoiceNumber === null && inv.ettn === null && inv.series === "FTR");

  r = await api("POST", `/api/v1/invoices/${inv1Id}/payments`, { accountId: bank.id, amount: "100" });
  check("taslağa tahsilat → 409/422", r.status === 409 || r.status === 422, String(r.status));

  console.log("Satış faturası — stopaj");
  r = await api("POST", "/api/v1/invoices", {
    ...base, type: "E_FATURA", contactId: efCustomer.id, stopajRate: "20",
    items: [line({ name: "Serbest meslek", unitPrice: "10000" })],
  });
  const inv2Id = r.json.data.id;
  inv = (await api("GET", `/api/v1/invoices/${inv2Id}`)).json.data;
  check("stopaj %20 × 10000 = 2000, ödenecek 12000 − 2000 = 10000", inv.stopajTotal === "2000.00" && inv.grandTotal === "12000.00" && inv.payableTotal === "10000.00", j([inv.stopajTotal, inv.grandTotal, inv.payableTotal]));

  console.log("Onay & GİB numaralama");
  r = await api("PATCH", `/api/v1/invoices/${inv1Id}`, { status: "ONAYLANDI" });
  check("onay 200", r.status === 200, j(r.json));
  r = await api("PATCH", `/api/v1/invoices/${inv2Id}`, { status: "ONAYLANDI" });
  const [n1, n2] = await Promise.all([inv1Id, inv2Id].map(async (id) => (await api("GET", `/api/v1/invoices/${id}`)).json.data));
  check("16 haneli GİB no: FTR2026#########", /^FTR2026\d{9}$/.test(n1.invoiceNumber ?? ""), n1.invoiceNumber);
  check("ardışık numara", Number(n2.invoiceNumber.slice(7)) === Number(n1.invoiceNumber.slice(7)) + 1, `${n1.invoiceNumber} / ${n2.invoiceNumber}`);
  check("ETTN (UUID) atandı", /^[0-9a-f-]{36}$/.test(n1.ettn ?? ""));
  r = await api("PATCH", `/api/v1/invoices/${inv1Id}`, { status: "ONAYLANDI" });
  check("ikinci onay → 409", r.status === 409);
  r = await api("DELETE", `/api/v1/invoices/${inv1Id}`);
  check("onaylı fatura silinemez → 409", r.status === 409);
  r = await api("GET", `/api/v1/contacts/${efCustomer.id}`);
  check("cari bakiye 2386 + 10000 = 12386", r.json.data.balance === "12386.00", r.json.data.balance);

  console.log("Tahsilat (kısmi → tam)");
  r = await api("POST", `/api/v1/invoices/${inv1Id}/payments`, { accountId: bank.id, amount: "1.000,00", referenceNo: "DEK-1" });
  check("kısmi tahsilat 201 → KISMI_ODENDI", r.status === 201 && r.json.data.invoice.status === "KISMI_ODENDI" && r.json.data.invoice.remaining === "1386.00", j(r.json));
  r = await api("POST", `/api/v1/invoices/${inv1Id}/payments`, { accountId: bank.id, amount: "2000" });
  check("fazla tahsilat → 422", r.status === 422 && !!r.json.error.fieldErrors?.amount, j(r.json));
  r = await api("POST", `/api/v1/invoices/${inv1Id}/payments`, { accountId: bank.id, amount: "1386" });
  check("kalan tahsilat → ODENDI", r.status === 201 && r.json.data.invoice.status === "ODENDI", j(r.json));
  check("banka 50000 + 2386 = 52386", (await balanceOf(bank.id)) === "52386.00", await balanceOf(bank.id));
  inv = (await api("GET", `/api/v1/invoices/${inv1Id}`)).json.data;
  check("faturada 2 tahsilat kaydı, kalan 0", inv.payments.length === 2 && inv.remaining === "0.00");
  r = await api("GET", `/api/v1/contacts/${efCustomer.id}`);
  check("cari bakiye 12386 − 2386 = 10000", r.json.data.balance === "10000.00", r.json.data.balance);
  r = await api("PATCH", `/api/v1/invoices/${inv1Id}`, { status: "IPTAL" });
  check("ödemeli fatura iptal edilemez → 409", r.status === 409);
  r = await api("PATCH", `/api/v1/invoices/${inv2Id}`, { status: "IPTAL" });
  check("ödemesiz fatura iptal 200", r.status === 200 && r.json.data.status === "IPTAL", j(r.json));
  r = await api("GET", `/api/v1/contacts/${efCustomer.id}`);
  check("iptal sonrası cari bakiye 0", r.json.data.balance === "0.00", r.json.data.balance);

  console.log("Liste filtreleri");
  r = await api("POST", "/api/v1/invoices", { ...base, type: "E_ARSIV", contactId: plainCustomer.id, issueDate: "2026-10-01", dueDate: "2026-10-15", items: [line()] });
  const overdueId = r.json.data.id;
  await api("PATCH", `/api/v1/invoices/${overdueId}`, { status: "ONAYLANDI" });
  r = await api("GET", "/api/v1/invoices?status=GECIKMIS");
  check("GECIKMIS filtresi 1 fatura, dueInDays > 0", r.json.data.total === 1 && r.json.data.items[0].dueInDays > 0, j(r.json.data.items?.map((i) => [i.status, i.dueInDays])));
  check("e-Arşiv seri ARS", /^ARS2026\d{9}$/.test(r.json.data.items[0].invoiceNumber ?? ""), r.json.data.items[0].invoiceNumber);
  r = await api("GET", "/api/v1/invoices?status=ACIK");
  check("ACIK filtresi 1", r.json.data.total === 1);
  r = await api("GET", "/api/v1/invoices?direction=SATIS");
  check("SATIS listesi 3", r.json.data.total === 3, String(r.json.data.total));

  console.log("Taslak silme & proforma");
  r = await api("POST", "/api/v1/invoices", { ...base, type: "PROFORMA", contactId: plainCustomer.id, items: [line()] });
  const proId = r.json.data.id;
  await api("PATCH", `/api/v1/invoices/${proId}`, { status: "ONAYLANDI" });
  inv = (await api("GET", `/api/v1/invoices/${proId}`)).json.data;
  check("proforma: PRF serisi, ETTN yok", /^PRF2026\d{9}$/.test(inv.invoiceNumber ?? "") && inv.ettn === null, j([inv.invoiceNumber, inv.ettn]));
  r = await api("POST", `/api/v1/invoices/${proId}/payments`, { accountId: bank.id, amount: "100" });
  check("proformaya tahsilat → 422", r.status === 422);
  r = await api("POST", "/api/v1/invoices", { ...base, type: "E_ARSIV", contactId: plainCustomer.id, items: [line()] });
  r = await api("DELETE", `/api/v1/invoices/${r.json.data.id}`);
  check("taslak silindi", r.status === 200);

  console.log("İhracat (USD)");
  r = await api("POST", "/api/v1/invoices", { ...base, type: "IHRACAT", contactId: plainCustomer.id, currency: "USD", exchangeRate: "42,5", items: [line({ unitPrice: "100", vatRate: 0, vatExemptionCode: "301" })] });
  check("ihracat 201", r.status === 201, j(r.json));
  const expId = r.json.data.id;
  await api("PATCH", `/api/v1/invoices/${expId}`, { status: "ONAYLANDI" });
  inv = (await api("GET", `/api/v1/invoices/${expId}`)).json.data;
  check("IHR serisi, TL karşılığı 4250", /^IHR2026\d{9}$/.test(inv.invoiceNumber ?? "") && inv.grandTotalTry === "4250.00", j([inv.invoiceNumber, inv.grandTotalTry]));
  r = await api("POST", `/api/v1/invoices/${expId}/payments`, { accountId: bank.id, amount: "100" });
  check("USD faturaya TL hesaptan, hesap tutarı yok → 422", r.status === 422 && !!r.json.error.fieldErrors?.accountAmount, j(r.json));
  r = await api("POST", `/api/v1/invoices/${expId}/payments`, { accountId: bank.id, amount: "100", accountAmount: "4300" });
  check("USD tahsilat (4300 TL) → ODENDI", r.status === 201 && r.json.data.invoice.status === "ODENDI", j(r.json));
  // Transaction kendi para biriminde (TRY) tutulur: tutar 4300, TL kuru 1; fatura 100 USD kapatılır.
  check("işlem TL hesapta 4300.00, kur 1", r.json.data.transaction.amount === "4300.00" && r.json.data.transaction.exchangeRate === "1", j(r.json.data.transaction));

  console.log("Alış faturası");
  r = await api("POST", "/api/v1/invoices", { direction: "ALIS", type: "E_FATURA", contactId: supplier.id, issueDate: "2026-11-28", items: [line({ name: "Kırtasiye" })] });
  check("alışta fatura no zorunlu → 422", r.status === 422 && !!r.json.error.fieldErrors?.invoiceNumber, j(r.json));
  r = await api("POST", "/api/v1/invoices", { direction: "ALIS", type: "E_FATURA", contactId: supplier.id, invoiceNumber: "ABC2026000000123", issueDate: "2026-11-28", items: [line({ name: "Kırtasiye" })] });
  check("alış faturası 201", r.status === 201, j(r.json));
  const purId = r.json.data.id;
  r = await api("POST", "/api/v1/invoices", { direction: "ALIS", type: "E_FATURA", contactId: supplier.id, invoiceNumber: "ABC2026000000123", issueDate: "2026-11-28", items: [line()] });
  check("aynı tedarikçi fatura no → 409", r.status === 409, j(r.json));
  r = await api("PATCH", `/api/v1/invoices/${purId}`, { status: "ONAYLANDI" });
  check("alış onayı numarayı korur", r.status === 200 && r.json.data.invoiceNumber === "ABC2026000000123", j(r.json));
  r = await api("GET", `/api/v1/contacts/${supplier.id}`);
  check("tedarikçi bakiyesi −1200 (borcumuz)", r.json.data.balance === "-1200.00", r.json.data.balance);
  r = await api("POST", `/api/v1/invoices/${purId}/payments`, { accountId: kasa.id, amount: "1200" });
  check("boş kasadan ödeme → 422", r.status === 422, j(r.json));
  check("başarısız ödeme geri alındı", (await prisma.transaction.count({ where: { companyId, accountId: kasa.id } })) === 0);
  r = await api("POST", `/api/v1/invoices/${purId}/payments`, { accountId: bank.id, amount: "1200" });
  check("bankadan ödeme → ODENDI", r.status === 201 && r.json.data.invoice.status === "ODENDI");
  check("banka 52386 + 4300 − 1200 = 55486", (await balanceOf(bank.id)) === "55486.00", await balanceOf(bank.id));
  r = await api("GET", `/api/v1/contacts/${supplier.id}`);
  check("tedarikçi bakiyesi 0", r.json.data.balance === "0.00", r.json.data.balance);

  // ---------------------------------------------------------------------------
  console.log("Giderler");
  r = await api("GET", "/api/v1/expense-categories");
  const cats = r.json.data;
  check("14 varsayılan + 1 türe özel (Huzur Hakkı) kategori", cats.length === 15 && cats.some((c) => c.name === "Huzur Hakkı"), String(cats.length));
  const penalty = cats.find((c) => c.isKkegDefault);
  const office = cats.find((c) => !c.isKkegDefault && c.name !== "Banka Masrafları");
  r = await api("POST", "/api/v1/expenses", { categoryId: penalty.id, description: "Trafik cezası", netAmount: "500", vatRate: 0, stopajRate: "0" });
  check("KKEG kategorisi → isKkeg varsayılan true", r.status === 201 && r.json.data.isKkeg === true && r.json.data.status === "ODENMEDI", j(r.json));
  const finesId = r.json.data.id;
  r = await api("POST", "/api/v1/expenses", { categoryId: penalty.id, description: "Override", netAmount: "100", vatRate: 0, stopajRate: "0", isKkeg: false });
  check("KKEG elle kapatılabilir", r.status === 201 && r.json.data.isKkeg === false);
  r = await api("POST", "/api/v1/expenses", { categoryId: office.id, description: "Ofis malzemesi", netAmount: "1000", vatRate: 20, stopajRate: "0", contactId: supplier.id, paidNow: true, paymentAccountId: bank.id });
  check("peşin gider 201 → ODENDI, toplam 1200", r.status === 201 && r.json.data.status === "ODENDI" && r.json.data.payableAmount === "1200.00", j(r.json));
  const paidExpId = r.json.data.id;
  check("banka 55486 − 1200 = 54286", (await balanceOf(bank.id)) === "54286.00", await balanceOf(bank.id));
  r = await api("POST", "/api/v1/expenses", { categoryId: office.id, netAmount: "1000", vatRate: 20, stopajRate: "20", paidNow: true });
  check("peşin + hesap yok → 422", r.status === 422 && !!r.json.error.fieldErrors?.paymentAccountId);
  const expCountBefore = await prisma.expense.count({ where: { companyId } });
  r = await api("POST", "/api/v1/expenses", { categoryId: office.id, netAmount: "1000", vatRate: 20, stopajRate: "0", paidNow: true, paymentAccountId: kasa.id });
  check("boş kasadan peşin gider → 422 (paymentAccountId)", r.status === 422 && !!r.json.error.fieldErrors?.paymentAccountId, j(r.json));
  check("gider kaydı geri alındı", (await prisma.expense.count({ where: { companyId } })) === expCountBefore);
  r = await api("POST", "/api/v1/expenses", { categoryId: office.id, description: "Kira", netAmount: "10000", vatRate: 20, stopajRate: "20" });
  check("stopajlı gider: KDV 2000, stopaj 2000, ödenecek 10000", r.json.data.vatAmount === "2000.00" && r.json.data.stopajAmount === "2000.00" && r.json.data.payableAmount === "10000.00", j(r.json.data));

  console.log("Gider ödemesi");
  r = await api("POST", `/api/v1/expenses/${finesId}/payments`, { accountId: bank.id, amount: "200" });
  check("kısmi gider ödemesi → KISMI_ODENDI", r.status === 201 && r.json.data.expense.status === "KISMI_ODENDI", j(r.json));
  r = await api("POST", `/api/v1/expenses/${finesId}/payments`, { accountId: bank.id, amount: "400" });
  check("fazla gider ödemesi → 422", r.status === 422);
  r = await api("GET", "/api/v1/expenses?kkeg=1");
  check("KKEG filtresi 1 kayıt", r.json.data.total === 1, String(r.json.data.total));

  console.log("Fiş yükleme (multipart)");
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
  let fd = new FormData();
  for (const [k, v] of Object.entries({ categoryId: office.id, description: "Fişli gider", netAmount: "50", vatRate: "20", stopajRate: "0", isKkeg: "false" })) fd.set(k, v);
  fd.set("receipt", new Blob([png], { type: "image/png" }), "fis.png");
  r = await call("POST", "/api/v1/expenses", { form: fd });
  check("fişli gider 201, receiptUrl yetkili API", r.status === 201 && r.json.data.receiptUrl === `/api/v1/expenses/${r.json.data.id}/receipt`, j(r.json));
  const receiptExpId = r.json.data.id;
  const stored = (await prisma.expense.findUnique({ where: { id: receiptExpId } })).receiptImageUrl;
  r = await call("GET", `/api/v1/expenses/${receiptExpId}/receipt`);
  const bytes = Buffer.from(await r.res.arrayBuffer());
  check("fiş indirilebilir (image/png, aynı içerik)", r.status === 200 && r.ct.startsWith("image/png") && bytes.equals(png), `${r.status} ${r.ct}`);
  fd = new FormData();
  for (const [k, v] of Object.entries({ categoryId: office.id, netAmount: "50", vatRate: "20", stopajRate: "0" })) fd.set(k, v);
  fd.set("receipt", new Blob(["<script>alert(1)</script>"], { type: "image/png" }), "evil.png");
  r = await call("POST", "/api/v1/expenses", { form: fd });
  check("uzantısı png olan HTML reddedilir → 422", r.status === 422 && !!r.json.error.fieldErrors?.receipt, j(r.json));

  console.log("Gider silme (ödeme iadesi)");
  r = await api("DELETE", `/api/v1/expenses/${paidExpId}`);
  check("peşin gider silindi", r.status === 200, j(r.json));
  check("banka iade: 54286 − 200 (ceza ödemesi) + 1200 = 55286", (await balanceOf(bank.id)) === "55286.00", await balanceOf(bank.id));
  r = await api("DELETE", `/api/v1/expenses/${receiptExpId}`);
  r = await call("GET", `/api/v1/expenses/${receiptExpId}/receipt`);
  check("silinen giderin fişi → 404", r.status === 404, String(r.status));
  check("depolama anahtarı biçimi", typeof stored === "string" && stored.startsWith(`storage:receipts/${companyId}/`), stored);

  // ---------------------------------------------------------------------------
  console.log("Virman banka masrafı → gider");
  r = await api("POST", "/api/v1/accounts", { name: "Akbank TL", type: "BANKA", currency: "TRY", bankName: "Akbank", iban: makeIban() });
  const bank2 = r.json.data;
  r = await api("POST", "/api/v1/transactions/transfer", { sourceAccountId: bank.id, targetAccountId: bank2.id, amount: "1000", fee: "12,50" });
  check("masraflı virman 201", r.status === 201, j(r.json));
  const feeExp = await prisma.expense.findFirst({ where: { companyId, category: { name: "Banka Masrafları" } }, include: { allocations: { include: { transaction: true } } } });
  check("Banka Masrafları gideri oluştu (12.50, ODENDI, KDV 0)", !!feeExp && feeExp.totalAmount.toFixed(2) === "12.50" && feeExp.status === "ODENDI" && feeExp.vatAmount.toFixed(2) === "0.00", j(feeExp));
  check("gider virmana bağlı (allocation)", feeExp?.allocations.length === 1 && feeExp.allocations[0].transaction.type === "VIRMAN");
  check("banka 55286 − 1012.50 = 54273.50 (çift düşüm yok)", (await balanceOf(bank.id)) === "54273.50", await balanceOf(bank.id));
  r = await api("GET", "/api/v1/expenses");
  const feeDto = r.json.data.items.find((e) => e.id === feeExp?.id);
  check("listede fromTransfer = true", feeDto?.fromTransfer === true);
  r = await api("DELETE", `/api/v1/expenses/${feeExp.id}`);
  check("virman masrafı gideri silinemez → 409", r.status === 409, j(r.json));

  // ---------------------------------------------------------------------------
  console.log("VIEWER yetkileri");
  r = await api("POST", "/api/v1/auth/register", { name: "E2E İzleyici", email: viewerEmail, password: "Test12345", passwordConfirm: "Test12345" });
  const viewerToken = r.json.data.token; userIds.push(r.json.data.user.id);
  await prisma.companyMember.create({ data: { userId: r.json.data.user.id, companyId, role: "VIEWER" } });
  r = await api("GET", "/api/v1/invoices", undefined, viewerToken);
  check("VIEWER fatura listesi 200", r.status === 200);
  r = await api("GET", "/api/v1/expenses", undefined, viewerToken);
  check("VIEWER gider listesi 200", r.status === 200);
  const denied = await Promise.all([
    api("POST", "/api/v1/invoices", { ...base, type: "E_ARSIV", contactId: plainCustomer.id, items: [line()] }, viewerToken),
    api("PATCH", `/api/v1/invoices/${overdueId}`, { status: "IPTAL" }, viewerToken),
    api("POST", `/api/v1/invoices/${overdueId}/payments`, { accountId: bank.id, amount: "1" }, viewerToken),
    api("POST", "/api/v1/expenses", { categoryId: office.id, netAmount: "1", vatRate: 0, stopajRate: "0" }, viewerToken),
    api("DELETE", `/api/v1/expenses/${finesId}`, undefined, viewerToken),
    api("POST", "/api/v1/transactions/transfer", { sourceAccountId: bank.id, targetAccountId: bank2.id, amount: "1" }, viewerToken),
  ]);
  check("VIEWER yazma işlemleri → 403 (6/6)", denied.every((x) => x.status === 403), denied.map((x) => x.status).join());

  // ---------------------------------------------------------------------------
  console.log("Sayfa render (SSR)");
  const cookie = `session=${token}; active_company=${companyId}`;
  for (const [path, needle] of [
    ["/satislar", n1.invoiceNumber],
    ["/satislar?yon=alis", "ABC2026000000123"],
    ["/satislar?durum=gecikmis", "gün gecikti"],
    [`/satislar/${inv1Id}`, "Yalnız"],
    ["/satislar/yeni", "Vergi Özeti"],
    ["/giderler", "Trafik cezası"],
  ]) {
    const res = await fetch(BASE + path, { headers: { cookie } });
    const html = await res.text();
    check(`${path} → ${res.status}, '${needle}'`, res.status === 200 && html.includes(needle));
  }
  const vRes = await fetch(BASE + "/satislar/yeni", { headers: { cookie: `session=${viewerToken}; active_company=${companyId}` }, redirect: "manual" });
  const vHtml = vRes.status === 200 ? await vRes.text() : "";
  check("VIEWER /satislar/yeni → yönlendirilir", vRes.status === 307 || vRes.status === 303 || vHtml.includes("NEXT_REDIRECT"), String(vRes.status));
  const vList = await (await fetch(BASE + "/giderler", { headers: { cookie: `session=${viewerToken}; active_company=${companyId}` } })).text();
  check("VIEWER gider sayfasında 'Yeni Gider' butonu yok", vList.includes("Trafik cezası") && !vList.includes("Yeni Gider"));
} catch (e) {
  fail++;
  console.error("HATA:", e);
} finally {
  console.log("Temizlik");
  if (companyId) {
    const receipts = await prisma.expense.findMany({ where: { companyId, receiptImageUrl: { startsWith: "storage:" } }, select: { id: true } });
    for (const e of receipts) await call("DELETE", `/api/v1/expenses/${e.id}`).catch(() => {});
    // Allocation → Expense/Invoice FK'ları kısıtlayıcı (Restrict): önce bağları sil, sonra şirket cascade.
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

// Adım 3 uçtan uca test: cariler, hesaplar, virman — API + gerçek veritabanı. Oluşturduğu tüm kayıtları siler.
// Çalıştırma: sunucu açıkken `npm run test:e2e` (adres: E2E_BASE_URL, varsayılan http://localhost:3123)
import { PrismaClient } from "@prisma/client";
const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3123";
const prisma = new PrismaClient();

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
};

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
function makeTckn() {
  const d = [1 + Math.floor(Math.random() * 9), ...Array.from({ length: 8 }, () => Math.floor(Math.random() * 10))];
  const odd = d[0] + d[2] + d[4] + d[6] + d[8], even = d[1] + d[3] + d[5] + d[7];
  d.push((((odd * 7 - even) % 10) + 10) % 10);
  d.push(d.reduce((a, b) => a + b, 0) % 10);
  return d.join("");
}
function makeIban() {
  const bban = "00062" + "0" + Array.from({ length: 16 }, () => Math.floor(Math.random() * 10)).join("");
  const num = bban + "2927" + "00";
  let rem = 0; for (const ch of num) rem = (rem * 10 + Number(ch)) % 97;
  return "TR" + String(98 - rem).padStart(2, "0") + bban;
}

let token, companyId, userId;
const api = async (method, path, body) => {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token && { authorization: `Bearer ${token}` }),
      ...(companyId && { "x-company-id": companyId }),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
};

const email = `e2e-${Date.now()}@test.invalid`;
try {
  console.log("Auth & şirket");
  let r = await api("POST", "/api/v1/auth/register", { name: "E2E Test", email, password: "Test12345", passwordConfirm: "Test12345" });
  check("kayıt 201", r.status === 201, JSON.stringify(r.json));
  token = r.json.data.token; userId = r.json.data.user.id;
  r = await api("POST", "/api/v1/companies", { name: "E2E Test Ltd. Şti.", type: "LTD", taxNumber: makeVkn(), taxOffice: "Kadıköy", mersisNo: "0" + String(Date.now()).padStart(15, "0").slice(-15), tradeRegistryNo: "E2E-1" });
  check("şirket 201", r.status === 201, JSON.stringify(r.json));
  companyId = r.json.data.id;

  console.log("Cari kartlar");
  r = await api("GET", "/api/v1/contacts");
  check("liste boş", r.status === 200 && r.json.data.total === 0);
  r = await api("POST", "/api/v1/contacts", { type: "MUSTERI", name: "Bad VKN", taxNumber: "1234567891" });
  check("geçersiz VKN → 422", r.status === 422 && !!r.json.error.fieldErrors?.taxNumber, JSON.stringify(r.json));
  r = await api("POST", "/api/v1/contacts", { type: "MUSTERI", name: "E-fatura eksik", isEInvoiceUser: true });
  check("e-Fatura + VKN yok → 422", r.status === 422 && !!r.json.error.fieldErrors?.taxNumber);
  const custVkn = makeVkn();
  r = await api("POST", "/api/v1/contacts", {
    type: "MUSTERI", name: "Anadolu Gıda A.Ş.", taxNumber: custVkn, taxOffice: "Kozyatağı", isEInvoiceUser: true,
    email: "MUHASEBE@anadolu.test", phone: "+90 532 000 00 00", city: "İstanbul",
  });
  check("müşteri 201", r.status === 201, JSON.stringify(r.json));
  const customer = r.json.data;
  check("e-posta küçük harfe çevrildi + VKN tipi", customer.email === "muhasebe@anadolu.test" && customer.taxIdType === "VKN");
  r = await api("POST", "/api/v1/contacts", { type: "TEDARIKCI", name: "Aynı VKN", taxNumber: custVkn });
  check("aynı VKN → 409", r.status === 409, JSON.stringify(r.json));
  r = await api("POST", "/api/v1/contacts", { type: "TEDARIKCI", name: "Yılmaz Danışmanlık", taxNumber: makeTckn() });
  check("tedarikçi (TCKN) 201", r.status === 201 && r.json.data.taxIdType === "TCKN", JSON.stringify(r.json));
  r = await api("POST", "/api/v1/contacts", { type: "HER_IKISI", name: "Karma Ticaret" });
  const both = r.json.data;

  r = await api("GET", "/api/v1/contacts?type=MUSTERI");
  check("filtre MUSTERI → müşteri + her ikisi (2)", r.json.data.total === 2, JSON.stringify(r.json.data.items.map((i) => i.name)));
  r = await api("GET", "/api/v1/contacts?type=TEDARIKCI");
  check("filtre TEDARIKCI → 2", r.json.data.total === 2);
  r = await api("GET", "/api/v1/contacts?q=anadolu");
  check("arama 'anadolu' (büyük/küçük harf duyarsız)", r.json.data.total === 1);
  r = await api("GET", `/api/v1/contacts?q=${custVkn.slice(0, 5)}`);
  check("VKN önekiyle arama", r.json.data.total >= 1);

  r = await api("PATCH", `/api/v1/contacts/${customer.id}`, { phone: "+90 216 111 11 11" });
  check("PATCH kısmi güncelleme korur", r.status === 200 && r.json.data.phone === "+90 216 111 11 11" && r.json.data.isEInvoiceUser === true && r.json.data.taxOffice === "Kozyatağı", JSON.stringify(r.json));
  r = await api("PATCH", `/api/v1/contacts/${customer.id}`, { taxOffice: "" });
  check("PATCH e-Fatura için vergi dairesi silinemez → 422", r.status === 422);

  console.log("Bakiye & ekstre (doğrudan DB'ye fatura + tahsilat)");
  const kasa = await prisma.account.findFirst({ where: { companyId, type: "KASA" } });
  await prisma.invoice.create({ data: {
    companyId, contactId: customer.id, direction: "SATIS", type: "E_FATURA", status: "ONAYLANDI",
    invoiceNumber: "E2E2026000000001", issueDate: new Date("2026-11-10"), subtotal: "1000.00", vatTotal: "200.00",
    grandTotal: "1200.00", payableTotal: "1200.00",
  } });
  await prisma.invoice.create({ data: {
    companyId, contactId: customer.id, direction: "SATIS", type: "IHRACAT", status: "KISMI_ODENDI",
    invoiceNumber: "E2E2026000000002", issueDate: new Date("2026-11-20"), currency: "USD", exchangeRate: "42.123456",
    subtotal: "100.00", grandTotal: "100.00", payableTotal: "100.00",
  } });
  await prisma.invoice.create({ data: {
    companyId, contactId: customer.id, direction: "SATIS", type: "E_FATURA", status: "TASLAK",
    issueDate: new Date("2026-11-21"), grandTotal: "999.00", payableTotal: "999.00",
  } });
  await prisma.transaction.create({ data: {
    companyId, type: "TAHSILAT", transactionDate: new Date("2026-11-15"), accountId: kasa.id, contactId: customer.id,
    amount: "500.00", currency: "TRY",
  } });
  // 1200 + 100×42.123456 (=4212.35) − 500 = 4912.35 ; taslak hariç
  r = await api("GET", `/api/v1/contacts/${customer.id}`);
  check("bakiye 4912.35 (taslak hariç, USD kurla)", r.json.data.balance === "4912.35", r.json.data.balance);
  r = await api("GET", "/api/v1/contacts?q=anadolu");
  check("liste bakiyesi aynı", r.json.data.items[0].balance === "4912.35");
  r = await api("GET", `/api/v1/contacts/${customer.id}/statement`);
  const st = r.json.data;
  check("ekstre 3 satır, tarih sıralı", st.rows.length === 3 && st.rows.map((x) => x.date).join() === "2026-11-10,2026-11-15,2026-11-20", JSON.stringify(st.rows.map((x) => x.date)));
  check("yürüyen bakiye 1200 → 700 → 4912.35", st.rows.map((x) => x.balance).join() === "1200.00,700.00,4912.35", JSON.stringify(st.rows.map((x) => x.balance)));
  check("toplamlar borç 5412.35 / alacak 500", st.totals.debit === "5412.35" && st.totals.credit === "500.00");
  r = await api("GET", `/api/v1/contacts/${customer.id}/statement?from=2026-11-12`);
  check("tarih filtresi: devreden 1200, 2 satır", r.json.data.openingBalance === "1200.00" && r.json.data.rows.length === 2);

  r = await api("DELETE", `/api/v1/contacts/${customer.id}`);
  check("hareketli cari silinemez → 409", r.status === 409, JSON.stringify(r.json));
  r = await api("DELETE", `/api/v1/contacts/${both.id}`);
  check("hareketsiz cari silinir", r.status === 200);
  r = await api("GET", `/api/v1/contacts/${both.id}`);
  check("silinen cari → 404", r.status === 404);
  r = await api("GET", "/api/v1/contacts");
  check("liste 2 cari", r.json.data.total === 2);

  console.log("Hesaplar");
  r = await api("POST", "/api/v1/accounts", { name: "Ziraat TL", type: "BANKA", currency: "TRY", bankName: "Ziraat", iban: "TR00 0006 2000 0000 0000 0000 01", openingBalance: "100.000,00" });
  check("geçersiz IBAN → 422", r.status === 422 && !!r.json.error.fieldErrors?.iban);
  r = await api("POST", "/api/v1/accounts", { name: "Ziraat TL", type: "BANKA", currency: "TRY", openingBalance: "1000" });
  check("banka IBAN'sız → 422", r.status === 422 && !!r.json.error.fieldErrors?.iban);
  r = await api("POST", "/api/v1/accounts", { name: "Kasa 2", type: "KASA", openingBalance: "-5" });
  check("kasa negatif açılış → 422", r.status === 422);
  r = await api("POST", "/api/v1/accounts", { name: "Garanti TL", type: "BANKA", currency: "TRY", bankName: "Garanti", iban: makeIban(), openingBalance: "100.000,00" });
  check("TL banka 201, '100.000,00' → 100000.00", r.status === 201 && r.json.data.currentBalance === "100000.00", JSON.stringify(r.json));
  const tryBank = r.json.data;
  r = await api("POST", "/api/v1/accounts", { name: "Garanti USD", type: "BANKA", currency: "USD", bankName: "Garanti", iban: makeIban() });
  const usdBank = r.json.data;
  check("USD banka 201", r.status === 201);
  r = await api("POST", "/api/v1/accounts", { name: "Şirket Kartı", type: "KREDI_KARTI", currency: "TRY", openingBalance: "-2500.50" });
  check("kredi kartı negatif bakiye", r.status === 201 && r.json.data.currentBalance === "-2500.50");
  r = await api("GET", "/api/v1/accounts");
  check("özet: TRY toplamı 97499.50 (100000 − 2500.50 + kasa 0)", r.json.data.totalsByCurrency.TRY === "97499.50", JSON.stringify(r.json.data.totalsByCurrency));

  console.log("Virman");
  r = await api("POST", "/api/v1/transactions/transfer", { sourceAccountId: kasa.id, targetAccountId: tryBank.id, amount: "10" });
  check("boş kasadan virman → 422 (kasa yetersiz)", r.status === 422 && !!r.json.error.fieldErrors?.amount, JSON.stringify(r.json));
  const afterFail = await prisma.account.findUnique({ where: { id: kasa.id } });
  const virmanCount = await prisma.transaction.count({ where: { companyId, type: "VIRMAN" } });
  check("başarısız virman geri alındı (bakiye 0, kayıt yok)", afterFail.currentBalance.toFixed(2) === "0.00" && virmanCount === 0);
  r = await api("POST", "/api/v1/transactions/transfer", { sourceAccountId: tryBank.id, targetAccountId: usdBank.id, amount: "4250" });
  check("farklı döviz, kur/hedef yok → 422", r.status === 422 && String(r.json.error.fieldErrors?.exchangeRate).includes("1 USD"), JSON.stringify(r.json));
  r = await api("POST", "/api/v1/transactions/transfer", { sourceAccountId: tryBank.id, targetAccountId: tryBank.id, amount: "1" });
  check("aynı hesap → 422", r.status === 422);
  r = await api("POST", "/api/v1/transactions/transfer", { sourceAccountId: tryBank.id, targetAccountId: usdBank.id, amount: "4.250,00", exchangeRate: "42,5", fee: "15" });
  check("TL → USD virman 201, hedef 100.00 USD", r.status === 201 && r.json.data.targetAmount === "100.00", JSON.stringify(r.json));
  check("Transaction.exchangeRate (kaynak TRY) = 1", r.json.data.exchangeRate === "1");
  r = await api("POST", "/api/v1/transactions/transfer", { sourceAccountId: usdBank.id, targetAccountId: tryBank.id, amount: "40", targetAmount: "1690.00" });
  check("USD → TL (hedef tutar elle) 201", r.status === 201 && r.json.data.targetAmount === "1690.00", JSON.stringify(r.json));
  check("USD kaynak TL kuru 1690/40 = 42.25", r.json.data.exchangeRate === "42.25", r.json.data.exchangeRate);
  r = await api("POST", "/api/v1/transactions/transfer", { sourceAccountId: tryBank.id, targetAccountId: kasa.id, amount: "1000" });
  check("TL → kasa (aynı döviz) 201, targetAmount null", r.status === 201 && r.json.data.targetAmount === null);
  const bal = Object.fromEntries((await prisma.account.findMany({ where: { companyId } })).map((a) => [a.name, a.currentBalance.toFixed(2)]));
  check("TL banka 100000 − 4265 + 1690 − 1000 = 96425.00", bal["Garanti TL"] === "96425.00", bal["Garanti TL"]);
  check("USD banka 100 − 40 = 60.00", bal["Garanti USD"] === "60.00", bal["Garanti USD"]);
  check("Merkez Kasa 1000.00", bal["Merkez Kasa"] === "1000.00", bal["Merkez Kasa"]);

  // Eşzamanlılık: kasadan aynı anda 3 × 400 çekim → en fazla 2'si başarılı olmalı, kasa eksiye düşmemeli.
  const results = await Promise.all([1, 2, 3].map(() => api("POST", "/api/v1/transactions/transfer", { sourceAccountId: kasa.id, targetAccountId: tryBank.id, amount: "400" })));
  const ok = results.filter((x) => x.status === 201).length;
  const kasaAfter = (await prisma.account.findUnique({ where: { id: kasa.id } })).currentBalance;
  check(`eşzamanlı 3×400: ${ok} başarılı, kasa ${kasaAfter.toFixed(2)} ≥ 0`, ok === 2 && kasaAfter.toFixed(2) === "200.00", results.map((x) => x.status).join());

  r = await api("GET", "/api/v1/transactions?limit=50");
  check("hareket listesi (virmanlar + tahsilat)", r.status === 200 && r.json.data.length === 6, String(r.json.data?.length));
  r = await api("GET", `/api/v1/transactions?accountId=${usdBank.id}`);
  check("hesap filtresi (USD: 2)", r.json.data.length === 2);

  console.log("Yetki");
  const savedCompany = companyId;
  companyId = "baska-sirket-id";
  r = await api("GET", "/api/v1/contacts");
  check("üye olunmayan şirket → 403", r.status === 403);
  companyId = savedCompany;

  console.log("Sayfa render (SSR, cookie ile)");
  const cookie = `session=${token}; active_company=${companyId}`;
  for (const [path, needle] of [["/cariler", "Anadolu Gıda"], [`/cariler/${customer.id}`, "E2E2026000000001"], ["/kasa-banka", "Garanti USD"], ["/cariler?tip=tedarikci", "Yılmaz Danışmanlık"]]) {
    const res = await fetch(BASE + path, { headers: { cookie } });
    const html = await res.text();
    check(`${path} → ${res.status}, '${needle}' görünüyor`, res.status === 200 && html.includes(needle));
  }
  const nf = await fetch(BASE + "/cariler/olmayan-id", { headers: { cookie } });
  const nfHtml = await nf.text();
  check("olmayan cari → not-found", nf.status === 404 || nfHtml.includes("404") || nfHtml.includes("NEXT_HTTP_ERROR_FALLBACK;404"), String(nf.status));
} catch (e) {
  fail++;
  console.error("HATA:", e);
} finally {
  console.log("Temizlik");
  if (companyId?.startsWith("c")) {
    try {
      // Allocation → Expense/Invoice FK'ları kısıtlayıcı: önce bağları sil (virman masrafı gideri dahil).
      await prisma.transactionAllocation.deleteMany({ where: { transaction: { companyId } } });
      await prisma.company.delete({ where: { id: companyId } });
      console.log("  şirket cascade ile silindi");
    } catch (e) {
      console.log("  şirket doğrudan silinemedi:", e.code, e.meta?.constraint ?? e.message.split("\n").slice(-1)[0]);
      await prisma.$transaction([
        prisma.transactionAllocation.deleteMany({ where: { transaction: { companyId } } }),
        prisma.transaction.deleteMany({ where: { companyId } }),
        prisma.invoiceItem.deleteMany({ where: { invoice: { companyId } } }),
        prisma.invoice.deleteMany({ where: { companyId } }),
        prisma.expense.deleteMany({ where: { companyId } }),
        prisma.contact.deleteMany({ where: { companyId } }),
        prisma.account.deleteMany({ where: { companyId } }),
        prisma.company.delete({ where: { id: companyId } }),
      ]);
      console.log("  şirket sırayla silindi");
    }
  }
  if (userId) await prisma.user.delete({ where: { id: userId } });
  const leftovers = await prisma.user.count({ where: { email } });
  console.log(`  kalan test kullanıcısı: ${leftovers}`);
  await prisma.$disconnect();
  console.log(`\nSONUÇ: ${pass} başarılı, ${fail} başarısız`);
  process.exit(fail ? 1 : 0);
}

// Vitrin (demo paketi) verisi: demo@yernex.app + "YERNEX Demo Teknoloji A.Ş." ve gerçekçi örnek kayıtlar.
// Uygulamanın kendi API'si üzerinden oluşturur (vergi/tutar hesapları gerçek akıştan geçer).
//
// GÜVENLİK: yalnızca AYRI demo veritabanında çalışır — veritabanında demo hesabı dışında herhangi bir
// kullanıcı varsa hiçbir şey yapmadan çıkar (gerçek veritabanına yanlışlıkla yazılmaz).
// Sunucu YERNEX_DEMO_LOCK kapalıyken (kayıt açık) çalışmalıdır; seed bitince kilit açılır.
// Çalıştırma: DATABASE_URL=<demo> DEMO_BASE_URL=http://localhost:3124 node scripts/demo/seed-showcase.mjs
import { PrismaClient } from "@prisma/client";

const BASE = process.env.DEMO_BASE_URL ?? "http://localhost:3124";
const EMAIL = "demo@yernex.app";
const PASSWORD = "Demo2026!";
const COMPANY = "YERNEX Demo Teknoloji A.Ş.";
const VKN = "9876543217";
const prisma = new PrismaClient();

const vkn = (() => {
  let n = 100;
  return () => {
    const d = String(++n * 7919 + 123456789).slice(0, 9).split("").map(Number);
    let sum = 0;
    for (let i = 0; i < 9; i++) {
      const tmp = (d[i] + 9 - i) % 10;
      let v = (tmp * 2 ** (9 - i)) % 9;
      if (tmp !== 0 && v === 0) v = 9;
      sum += v;
    }
    return d.join("") + ((10 - (sum % 10)) % 10);
  };
})();
function iban(seed) {
  const bban = "00062" + "0" + String(seed).padStart(16, "0");
  let rem = 0;
  for (const ch of bban + "292700") rem = (rem * 10 + Number(ch)) % 97;
  return "TR" + String(98 - rem).padStart(2, "0") + bban;
}

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
const addDays = (d, n) => { const [y, m, day] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10); };
const addMonths = (mk, n) => { const [y, m] = mk.split("-").map(Number); const i = y * 12 + (m - 1) + n; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`; };
const cur = today.slice(0, 7);
const day = (monthOffset, d) => `${addMonths(cur, monthOffset)}-${String(d).padStart(2, "0")}`;

let token, companyId;
async function api(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body && { "content-type": "application/json" }),
      ...(token && { authorization: `Bearer ${token}` }),
      ...(companyId && { "x-company-id": companyId }),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(json)?.slice(0, 500)}`);
  return json.data;
}

try {
  const others = await prisma.user.count({ where: { email: { not: EMAIL } } });
  if (others > 0) {
    console.error(`✗ Bu veritabanında demo dışında ${others} kullanıcı var — gerçek veritabanı olabilir. Seed iptal edildi.`);
    process.exit(2);
  }
  const old = await prisma.user.findUnique({ where: { email: EMAIL }, select: { id: true } });
  if (old) {
    console.log("Eski demo verisi siliniyor…");
    const comps = await prisma.company.findMany({ where: { members: { some: { userId: old.id } } }, select: { id: true } });
    for (const c of comps) {
      await prisma.transactionAllocation.deleteMany({ where: { transaction: { companyId: c.id } } });
      await prisma.company.delete({ where: { id: c.id } });
    }
    await prisma.user.delete({ where: { id: old.id } });
  }

  console.log("Demo hesabı ve şirketi…");
  token = (await api("POST", "/api/v1/auth/register", { name: "Demo Kullanıcı", email: EMAIL, password: PASSWORD, passwordConfirm: PASSWORD })).token;
  const company = await api("POST", "/api/v1/companies", {
    name: COMPANY, type: "ANONIM", taxNumber: VKN, taxOffice: "Maslak", mersisNo: "0987654321700015", tradeRegistryNo: "YX-482193", capital: "1.000.000,00",
    partners: [
      { kind: "YONETIM_KURULU", name: "Elif Demir", title: "Yönetim Kurulu Başkanı" },
      { kind: "ORTAK", name: "Elif Demir", taxNumber: "10000000146", sharePercent: "60" },
      { kind: "ORTAK", name: "Kaan Aksoy", taxNumber: "10000000078", sharePercent: "40" },
    ],
  });
  companyId = company.id;
  await prisma.user.update({ where: { email: EMAIL }, data: { isSuperAdmin: false, mustChangePassword: false } });

  console.log("Hesaplar…");
  const bank = await api("POST", "/api/v1/accounts", { name: "Garanti BBVA TL", type: "BANKA", currency: "TRY", bankName: "Garanti BBVA", iban: iban(4821930011223344), openingBalance: "640.000,00" });
  await api("POST", "/api/v1/accounts", { name: "Garanti BBVA USD", type: "BANKA", currency: "USD", bankName: "Garanti BBVA", iban: iban(4821930011225566), openingBalance: "8.500,00" });
  await api("POST", "/api/v1/accounts", { name: "Şirket Kredi Kartı", type: "KREDI_KARTI", currency: "TRY", bankName: "Garanti BBVA" });

  console.log("Cariler…");
  const C = async (type, name, extra = {}) => api("POST", "/api/v1/contacts", { type, name, taxNumber: vkn(), taxOffice: "Kadıköy", email: `muhasebe@${name.split(" ")[0].toLowerCase().replace(/[^a-z]/g, "")}.example`, phone: "0212 555 01 0" + Math.floor(Math.random() * 10), city: "İstanbul", ...extra });
  const acme = await C("MUSTERI", "Atlas Lojistik A.Ş.");
  const nova = await C("MUSTERI", "Nova Perakende Ltd. Şti.");
  const mavi = await C("MUSTERI", "Mavi Klinik Sağlık Hizmetleri A.Ş.");
  const globex = await C("MUSTERI", "Globex GmbH", { taxNumber: undefined, taxOffice: undefined, city: "Berlin" }).catch(() => C("MUSTERI", "Globex Dış Ticaret A.Ş."));
  const bulut = await C("TEDARIKCI", "Bulut Altyapı Hizmetleri A.Ş.");
  const ofis = await C("TEDARIKCI", "Plaza Gayrimenkul Ltd. Şti.");
  const ajans = await C("TEDARIKCI", "Pixel Reklam Ajansı Ltd. Şti.");

  const cats = await api("GET", "/api/v1/expense-categories");
  const cat = (re) => (cats.find((c) => re.test(c.name)) ?? cats[0]).id;

  console.log("Satış faturaları…");
  const sale = async (contact, date, items, opts = {}) => {
    const inv = await api("POST", "/api/v1/invoices", { direction: "SATIS", type: "E_ARSIV", contactId: contact.id, issueDate: date, dueDate: opts.due ?? addDays(date, 30), items, ...opts.extra });
    if (opts.approve !== false) await api("PATCH", `/api/v1/invoices/${inv.id}`, { status: "ONAYLANDI" });
    if (opts.pay) {
      const full = (await api("GET", `/api/v1/invoices/${inv.id}`)).grandTotal;
      await api("POST", `/api/v1/invoices/${inv.id}/payments`, { accountId: bank.id, amount: opts.pay === true ? full : opts.pay, transactionDate: addDays(date, 12) });
    }
    return inv;
  };
  const licence = (q, p) => [{ name: "YERNEX Kurumsal lisans (aylık)", quantity: String(q), unitPrice: p, vatRate: "20" }];
  const s1 = await sale(acme, day(-3, 5), [{ name: "ERP entegrasyonu – faz 1", quantity: "1", unitPrice: "185000", vatRate: "20" }], { pay: true });
  await sale(nova, day(-3, 18), licence(25, "1450"), { pay: true });
  await sale(mavi, day(-2, 7), [{ name: "Randevu sistemi geliştirme", quantity: "1", unitPrice: "142000", vatRate: "20", discountRate: "5" }], { pay: true });
  await sale(nova, day(-2, 18), licence(25, "1450"), { pay: true });
  const s5 = await sale(acme, day(-1, 4), [{ name: "ERP entegrasyonu – faz 2", quantity: "1", unitPrice: "210000", vatRate: "20" }], { pay: "120000" });
  await sale(nova, day(-1, 18), licence(28, "1450"), { pay: true });
  await sale(mavi, day(-1, 22), [{ name: "Bakım & destek paketi", quantity: "3", unitPrice: "12500", vatRate: "20" }], { due: addDays(today, -6) });
  await sale(acme, day(0, 1), [{ name: "Danışmanlık (saatlik)", quantity: "40", unitPrice: "2250", vatRate: "20" }], { due: addDays(today, 3) });
  await sale(nova, addDays(today, -1), licence(30, "1450"), { due: addDays(today, 29) });
  await sale(mavi, today, [{ name: "Mobil uygulama tasarımı", quantity: "1", unitPrice: "68000", vatRate: "20" }], { approve: false });

  console.log("Alış faturaları ve giderler…");
  const purchase = async (contact, date, items, no) => {
    const inv = await api("POST", "/api/v1/invoices", { direction: "ALIS", type: "E_FATURA", contactId: contact.id, invoiceNumber: no, issueDate: date, dueDate: addDays(date, 15), items });
    await api("PATCH", `/api/v1/invoices/${inv.id}`, { status: "ONAYLANDI" });
    return inv;
  };
  for (let m = -3; m <= 0; m++) {
    const p = await purchase(bulut, day(m, 2), [{ name: "Bulut sunucu & yedekleme", quantity: "1", unitPrice: "18500", vatRate: "20" }], `BLT2026${String(900000000 + m + 10).padStart(9, "0")}`);
    if (m < 0) await api("POST", `/api/v1/invoices/${p.id}/payments`, { accountId: bank.id, amount: (await api("GET", `/api/v1/invoices/${p.id}`)).grandTotal, transactionDate: day(m, 10) });
  }
  const adsInv = await purchase(ajans, day(-1, 14), [{ name: "Dijital reklam kampanyası", quantity: "1", unitPrice: "42000", vatRate: "20" }], "PXL2026000000148");
  const E = (body) => api("POST", "/api/v1/expenses", { vatRate: "20", ...body });
  for (let m = -3; m <= -1; m++) {
    await E({ categoryId: cat(/kira/i), contactId: ofis.id, netAmount: "45000", stopajRate: "20", expenseDate: day(m, 1), description: "Ofis kirası", paidNow: true, paymentAccountId: bank.id });
    await E({ categoryId: cat(/elektrik|fatura|enerji|haberleşme/i), netAmount: String(4200 + m * -310), expenseDate: day(m, 12), description: "Elektrik & internet", paidNow: true, paymentAccountId: bank.id });
    await E({ categoryId: cat(/yemek|temsil|ağırlama/i), netAmount: String(6800 + m * -450), vatRate: "10", expenseDate: day(m, 20), description: "Ekip yemekleri", paidNow: true, paymentAccountId: bank.id });
  }
  await E({ categoryId: cat(/kira/i), contactId: ofis.id, netAmount: "45000", stopajRate: "20", expenseDate: day(0, 1), dueDate: addDays(today, 4), description: "Ofis kirası (Aralık)" });
  await E({ categoryId: cat(/yakıt|ulaşım|araç/i), netAmount: "3250", expenseDate: addDays(today, -2), description: "Müşteri ziyareti yakıt", paidNow: true, paymentAccountId: bank.id });

  console.log("Tekrarlayan fatura…");
  await api("POST", "/api/v1/recurring-invoices", { name: "Nova – aylık lisans", contactId: nova.id, direction: "SALE", invoiceType: "E_ARSIV", frequency: "MONTHLY", startDate: addDays(today, 12), items: licence(30, "1450") });

  console.log("Projeler ve teklifler…");
  const pErp = await api("POST", "/api/v1/projects", { name: "Atlas ERP Entegrasyonu", contactId: acme.id, status: "ACTIVE", budgetAmount: "180.000", currency: "TRY", startDate: day(-3, 1), dueDate: addDays(today, 45) });
  const pApp = await api("POST", "/api/v1/projects", { name: "Mavi Klinik Mobil Uygulama", contactId: mavi.id, status: "PLANNING", budgetAmount: "60.000", currency: "TRY", startDate: today, dueDate: addDays(today, 90) });
  for (const id of [s1.id, s5.id]) await api("PATCH", `/api/v1/invoices/${id}/project`, { projectId: pErp.id });
  await api("PATCH", `/api/v1/invoices/${adsInv.id}/project`, { projectId: pErp.id }).catch(() => undefined);
  const pr1 = await api("POST", "/api/v1/proposals", { contactId: mavi.id, projectId: pApp.id, title: "Mobil uygulama – iOS & Android", notes: "Teslim 12 hafta, 3 revizyon dahil.", items: [{ name: "UI/UX tasarım", quantity: "1", unitPrice: "68000", vatRate: "20" }, { name: "Uygulama geliştirme", quantity: "1", unitPrice: "240000", vatRate: "20", discountRate: "10" }] });
  await api("PATCH", `/api/v1/proposals/${pr1.id}`, { status: "SENT" });
  const pr2 = await api("POST", "/api/v1/proposals", { contactId: acme.id, projectId: pErp.id, title: "ERP – raporlama modülü", items: [{ name: "Raporlama modülü", quantity: "1", unitPrice: "95000", vatRate: "20" }] });
  await api("PATCH", `/api/v1/proposals/${pr2.id}`, { status: "ACCEPTED" });
  await api("POST", "/api/v1/proposals", { contactId: nova.id, title: "Mağaza içi kiosk yazılımı", items: [{ name: "Kiosk yazılımı", quantity: "6", unitPrice: "18000", vatRate: "20" }] });
  const pr4 = await api("POST", "/api/v1/proposals", { contactId: globex.id, title: "Yıllık bakım sözleşmesi", items: [{ name: "Bakım", quantity: "12", unitPrice: "9000", vatRate: "20" }] });
  await api("PATCH", `/api/v1/proposals/${pr4.id}`, { status: "SENT" });
  await api("PATCH", `/api/v1/proposals/${pr4.id}`, { status: "REJECTED" });

  console.log("Evrak kasası…");
  await api("POST", "/api/v1/documents", { title: "Plaza ofis kira kontratı", category: "KIRA_KONTRATI", contactId: ofis.id, fileUrl: "https://example.com/yernex-demo/kira-kontrati.pdf", issueDate: addDays(today, -345), expiryDate: addDays(today, 20) });
  await api("POST", "/api/v1/documents", { title: "Atlas Lojistik hizmet sözleşmesi", category: "MUSTERI_SOZLESMESI", contactId: acme.id, fileUrl: "https://example.com/yernex-demo/atlas-sozlesme.pdf", issueDate: day(-3, 1), expiryDate: addDays(today, 200) });
  await api("POST", "/api/v1/documents", { title: "İmza sirküleri", category: "IMZA_SIRKULERI", fileUrl: "https://example.com/yernex-demo/imza-sirkuleri.pdf", issueDate: "2024-03-01" });

  console.log("Ekip, izinler, bordro…");
  const start = `${addMonths(cur, -14)}-01`;
  const emp = [];
  emp.push(await api("POST", "/api/v1/employees", { fullName: "Zeynep Arslan", roleTitle: "Kıdemli Yazılım Geliştirici", department: "Ürün", grossSalary: "95.000", startDate: start }));
  emp.push(await api("POST", "/api/v1/employees", { fullName: "Burak Şahin", roleTitle: "Yazılım Geliştirici", department: "Ürün", grossSalary: "62.000", startDate: start, costMode: "INCENTIVE" }));
  emp.push(await api("POST", "/api/v1/employees", { fullName: "Selin Koç", roleTitle: "Ürün Tasarımcısı", department: "Tasarım", grossSalary: "58.000", startDate: `${addMonths(cur, -8)}-15` }));
  emp.push(await api("POST", "/api/v1/employees", { fullName: "Mert Yıldız", roleTitle: "Satış Uzmanı", department: "Satış", grossSalary: "45.000", startDate: `${addMonths(cur, -5)}-01` }));
  await api("POST", "/api/v1/employees", { fullName: "Deniz Ekinci", employmentType: "CONTRACTOR", roleTitle: "Freelance DevOps", grossSalary: "30.000", startDate: `${addMonths(cur, -2)}-01` });
  let mon = addDays(today, 7);
  while (new Date(`${mon}T00:00:00Z`).getUTCDay() !== 1) mon = addDays(mon, 1);
  await api("POST", "/api/v1/employees/leaves", { employeeId: emp[0].id, leaveType: "ANNUAL", startDate: mon, endDate: addDays(mon, 4), status: "APPROVED", notes: "Yılbaşı öncesi izin" });
  await api("POST", "/api/v1/employees/leaves", { employeeId: emp[2].id, leaveType: "ANNUAL", startDate: addDays(mon, 14), endDate: addDays(mon, 16), status: "PENDING" });
  await api("POST", "/api/v1/employees/generate-payroll-expense", { period: addMonths(cur, -1) });

  console.log("Hedefler, risk raporları, pazar analizi…");
  const q = `${cur.slice(0, 4)} Q${Math.floor((Number(cur.slice(5, 7)) - 1) / 3) + 1}`;
  await api("POST", "/api/v1/simulation/goals", { title: "Çeyrek cirosu 1,2 milyon TL", metricType: "REVENUE", targetValue: "1.200.000", periodLabel: q });
  await api("POST", "/api/v1/simulation/goals", { title: "Çeyrekte 3 yeni müşteri", metricType: "NEW_CUSTOMERS", targetValue: 3, periodLabel: q });
  await api("POST", "/api/v1/simulation/goals", { title: "En az 6 aylık nakit ömrü", metricType: "RUNWAY_MONTHS", targetValue: 6, periodLabel: cur.slice(0, 4) });
  await api("POST", "/api/v1/risk-reports", { periodType: "MONTHLY" });
  await api("POST", "/api/v1/risk-reports", { periodType: "WEEKLY" });
  await api("POST", "/api/v1/market-analysis", { sectorOrService: "KOBİ'lere bulut ERP entegrasyonu ve özel yazılım" }).catch((e) => console.warn("  pazar analizi atlandı:", e.message.slice(0, 120)));

  const counts = {
    cari: await prisma.contact.count({ where: { companyId } }),
    fatura: await prisma.invoice.count({ where: { companyId } }),
    gider: await prisma.expense.count({ where: { companyId } }),
    teklif: await prisma.proposal.count({ where: { companyId } }),
    proje: await prisma.project.count({ where: { companyId } }),
    personel: await prisma.employee.count({ where: { companyId } }),
  };
  console.log("✓ Demo hazır:", JSON.stringify(counts));
} catch (e) {
  console.error("✗ Seed başarısız:", e.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}

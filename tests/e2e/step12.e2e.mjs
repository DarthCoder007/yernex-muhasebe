// V3.0 Faz 2 uçtan uca test: Ekip & personel maliyeti (/api/v1/employees, izinler, toplu maaş gideri + mükerrer
// bordro koruması), Hedefler & What-If simülatörü (/api/v1/simulation) ve geçmiş fatura / gideri projeye bağlama
// (PATCH /api/v1/{invoices|expenses}/:id/project). API + gerçek veritabanı; tüm test kayıtlarını siler (E2E_KEEP=1 hariç).
// Çalıştırma: sunucu açıkken `node tests/e2e/step12.e2e.mjs` (adres: E2E_BASE_URL, varsayılan http://localhost:3123)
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

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
const addDays = (d, n) => { const [y, m, day] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10); };
const addMonths = (mk, n) => { const [y, m] = mk.split("-").map(Number); const i = y * 12 + (m - 1) + n; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`; };
const weekday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
const cur = today.slice(0, 7);
const invMonth = addMonths(cur, -2);
const prevMonth = addMonths(cur, -1);
// Bugünden sonraki ilk pazartesi
let monday = addDays(today, 1);
while (weekday(monday) !== 1) monday = addDays(monday, 1);

let token, companyId, otherCompanyId;
const userIds = [];
const companyIds = [];
const call = async (method, p, { body, as, cid } = {}) => {
  const res = await fetch(BASE + p, {
    method,
    headers: {
      ...(body !== undefined && { "content-type": "application/json" }),
      authorization: `Bearer ${as ?? token}`,
      ...((cid ?? companyId) && { "x-company-id": cid ?? companyId }),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get("content-type") ?? "";
  return { status: res.status, json: ct.includes("json") ? await res.json() : null };
};
const api = (method, p, body, as, cid) => call(method, p, { body, as, cid });
const page = async (p, as = token) => {
  const res = await fetch(BASE + p, { redirect: "manual", headers: { cookie: `session=${as}; active_company=${companyId}` } });
  return { status: res.status, html: await res.text() };
};

const stamp = Date.now();
const email = `e2e12-${stamp}@test.invalid`;
const viewerEmail = `e2e12-viewer-${stamp}@test.invalid`;

try {
  console.log(`Hazırlık (bugün ${today}, fatura ayı ${invMonth}, geçen ay ${prevMonth})`);
  let r = await api("POST", "/api/v1/auth/register", { name: "E2E Ekip Strateji", email, password: "Test12345", passwordConfirm: "Test12345" });
  token = r.json.data.token; userIds.push(r.json.data.user.id);
  r = await api("POST", "/api/v1/companies", { name: "E2E12 Ekip Ltd. Şti.", type: "LIMITED", taxNumber: makeVkn(), taxOffice: "Kadıköy", mersisNo: "2" + String(stamp).padStart(15, "0").slice(-15), tradeRegistryNo: "E2E-12" });
  companyId = r.json.data?.id; companyIds.push(companyId);
  check("şirket 201", r.status === 201, j(r.json));
  r = await api("POST", "/api/v1/companies", { name: "E2E12 Diğer Ltd. Şti.", type: "LIMITED", taxNumber: makeVkn(), taxOffice: "Kadıköy", mersisNo: "3" + String(stamp).padStart(15, "0").slice(-15), tradeRegistryNo: "E2E-12B" }, undefined, null);
  otherCompanyId = r.json.data?.id; companyIds.push(otherCompanyId);
  check("ikinci şirket 201", r.status === 201, j(r.json));
  r = await api("POST", "/api/v1/auth/register", { name: "E2E İzleyici", email: viewerEmail, password: "Test12345", passwordConfirm: "Test12345" });
  const viewerToken = r.json.data.token; userIds.push(r.json.data.user.id);
  await prisma.companyMember.create({ data: { userId: r.json.data.user.id, companyId, role: "VIEWER" } });

  r = await api("POST", "/api/v1/accounts", { name: "E2E12 Kasa", type: "KASA", currency: "TRY", openingBalance: "300.000,00" });
  check("kasa 300.000 TL", r.status === 201, j(r.json));
  const customer = (await api("POST", "/api/v1/contacts", { type: "MUSTERI", name: "Gamma Yazılım A.Ş.", taxNumber: makeVkn(), taxOffice: "Maslak" })).json.data;
  const cat = (await api("GET", "/api/v1/expense-categories")).json.data[0];

  // Geçmiş (2 ay önce) onaylı satış faturası + gider → simülasyon tabanı
  r = await api("POST", "/api/v1/invoices", { direction: "SATIS", type: "E_ARSIV", contactId: customer.id, issueDate: `${invMonth}-15`, items: [{ name: "Yazılım lisansı", quantity: "1", unitPrice: "90000", vatRate: "20" }] });
  const pastInvoiceId = r.json.data?.id;
  r = await api("PATCH", `/api/v1/invoices/${pastInvoiceId}`, { status: "ONAYLANDI" });
  check("geçmiş satış faturası onaylandı (90.000 TL matrah)", r.status === 200, j(r.json));
  r = await api("POST", "/api/v1/expenses", { categoryId: cat.id, netAmount: "30000", vatRate: "20", expenseDate: `${invMonth}-20`, description: "E2E12 geçmiş gider" });
  const pastExpenseId = r.json.data?.id;
  check("geçmiş gider 201", r.status === 201, j(r.json));

  // ===========================================================================
  console.log("V3-4a · Personel & maliyet hesabı");
  r = await api("POST", "/api/v1/employees/calculate", { grossSalary: "33.030,00" });
  check("hesaplayıcı: asgari ücret net 28.075,50, işveren ×1,225", r.status === 200 && r.json.data.net === "28075.50" && r.json.data.incomeTax === "0.00" && r.json.data.employerCost === "40461.75" && r.json.data.incentiveEmployerCost === "38810.25", j(r.json));
  r = await api("POST", "/api/v1/employees/calculate", { grossSalary: "50000", costMode: "INCENTIVE" });
  check("hesaplayıcı teşvikli: 50.000 × 1,175 = 58.750", r.json.data.employerCost === "58750.00" && Number(r.json.data.net) < 42500, j(r.json));

  const start = `${addMonths(cur, -6)}-01`;
  r = await api("POST", "/api/v1/employees", { fullName: "Ayşe Yılmaz", roleTitle: "Yazılım Geliştirici", department: "Ürün", grossSalary: "50.000", startDate: start });
  const empA = r.json.data;
  check("personel A: işveren maliyeti 61.250 (standart), net tahmini", r.status === 201 && empA.employerCost === "61250.00" && Number(empA.netSalary) > 0 && Number(empA.netSalary) < 42500 && empA.annualLeaveDays === 14, j(r.json));
  r = await api("POST", "/api/v1/employees", { fullName: "Mehmet Kaya", grossSalary: "33030", costMode: "INCENTIVE", startDate: start, tckn: "10000000146" });
  const empB = r.json.data;
  check("personel B teşvikli: 38.810,25", r.status === 201 && empB.employerCost === "38810.25" && empB.netSalary === "28075.50", j(r.json));
  r = await api("POST", "/api/v1/employees", { fullName: "Can Serbest", employmentType: "CONTRACTOR", grossSalary: "20000", startDate: start });
  const empC = r.json.data;
  check("serbest çalışan: maliyet = brüt", r.status === 201 && empC.employerCost === "20000.00" && empC.netSalary === "20000.00", j(r.json));
  r = await api("POST", "/api/v1/employees", { fullName: "X", grossSalary: "0", startDate: today, tckn: "123" });
  check("geçersiz personel → 422 (ad, brüt, TCKN)", r.status === 422 && r.json.error.fieldErrors?.fullName && r.json.error.fieldErrors?.grossSalary && r.json.error.fieldErrors?.tckn, j(r.json));
  r = await api("POST", "/api/v1/employees", { fullName: "İzleyici Personeli", grossSalary: "40000", startDate: today }, viewerToken);
  check("İzleyici personel ekleyemez → 403", r.status === 403, String(r.status));
  r = await api("GET", "/api/v1/employees", undefined, viewerToken);
  check("İzleyici listeyi görür; aylık maliyet 120.060,25 / 3 aktif", r.status === 200 && r.json.data.summary.monthlyTeamCost === "120060.25" && r.json.data.summary.activeCount === 3, j(r.json?.data?.summary));
  r = await api("GET", `/api/v1/employees/${empA.id}`, undefined, undefined, otherCompanyId);
  check("başka şirketten personel → 404", r.status === 404, String(r.status));

  // ===========================================================================
  console.log("V3-4b · Toplu maaş gideri & mükerrer bordro koruması");
  r = await api("POST", "/api/v1/employees/generate-payroll-expense", { period: "2026-13" });
  check("geçersiz dönem → 422", r.status === 422, j(r.json));
  r = await api("POST", "/api/v1/employees/generate-payroll-expense", { period: prevMonth }, viewerToken);
  check("İzleyici bordro oluşturamaz → 403", r.status === 403, String(r.status));
  r = await api("POST", "/api/v1/employees/generate-payroll-expense", { period: prevMonth });
  const pay1 = r.json.data;
  check("geçen ayın bordrosu: 3 personel, 120.060,25 TL, kategori oluşturuldu", r.status === 201 && pay1.amount === "120060.25" && pay1.employeeCount === 3 && pay1.categoryCreated === true, j(r.json));
  const payExp = await prisma.expense.findUnique({ where: { id: pay1.expenseId }, include: { category: true } });
  check("gider kaydı: 'Personel & Maaş Giderleri', KDV 0, ödenmedi, dönem sonu tarihli", payExp?.category.name === "Personel & Maaş Giderleri" && payExp.vatAmount.toString() === "0" && payExp.status === "ODENMEDI" && payExp.payrollPeriod === prevMonth && payExp.expenseDate.toISOString().slice(0, 7) === prevMonth, j(payExp));
  r = await api("POST", "/api/v1/employees/generate-payroll-expense", { period: prevMonth });
  check("aynı dönem ikinci kez → 409", r.status === 409 && /zaten/.test(r.json.error.message), j(r.json));

  r = await api("PATCH", `/api/v1/employees/${empC.id}`, { isActive: false }, viewerToken);
  check("İzleyici işten çıkış yapamaz → 403", r.status === 403, String(r.status));
  r = await api("DELETE", `/api/v1/employees/${empC.id}`);
  check("serbest çalışan pasife alındı", r.status === 200 && r.json.data.isActive === false, j(r.json));

  r = await page("/ekip");
  check("/ekip sayfası: KPI'lar + bu ayın maaş gideri butonu", r.status === 200 && r.html.includes("Aylık Toplam Ekip Maliyeti") && r.html.includes("İzindeki Personeller") && r.html.includes("Bu Ayın Maaş Giderini Oluştur") && r.html.includes("Ayşe Yılmaz"), String(r.status));

  // Eşzamanlı 3 istek → tam 1 bordro
  const conc = await Promise.all([1, 2, 3].map(() => api("POST", "/api/v1/employees/generate-payroll-expense", {})));
  const okPay = conc.filter((c) => c.status === 201);
  check("eşzamanlı 3 bordro isteği → 1 gider (diğerleri 409)", okPay.length === 1 && conc.filter((c) => c.status === 409).length === 2, conc.map((c) => c.status).join(","));
  check("bu ayın bordrosu yalnız aktifler: 100.060,25, kategori yeniden kullanıldı", okPay[0]?.json.data.amount === "100060.25" && okPay[0]?.json.data.period === cur && okPay[0]?.json.data.categoryCreated === false, j(okPay[0]?.json));
  check("DB: dönem başına tek bordro gideri", (await prisma.expense.count({ where: { companyId, payrollPeriod: { not: null } } })) === 2 && (await prisma.expenseCategory.count({ where: { companyId, name: "Personel & Maaş Giderleri" } })) === 1);
  r = await page("/ekip");
  check("/ekip: bu ayın maaş gideri oluşturuldu durumu", r.html.includes("maaş gideri oluşturuldu"), "");

  // ===========================================================================
  console.log("V3-4c · İzinler");
  r = await api("POST", "/api/v1/employees/leaves", { employeeId: empA.id, leaveType: "ANNUAL", startDate: monday, endDate: addDays(monday, 6), status: "APPROVED" });
  const leaveA = r.json.data;
  check("onaylı yıllık izin: hafta sonu sayılmaz (5 gün)", r.status === 201 && leaveA.days === 5 && leaveA.status === "APPROVED", j(r.json));
  r = await api("GET", `/api/v1/employees/${empA.id}`);
  check("kullanılan izin 5, kalan 9", r.json.data.usedLeaveDays === 5 && r.json.data.remainingLeaveDays === 9, j(r.json));
  r = await api("POST", "/api/v1/employees/leaves", { employeeId: empA.id, leaveType: "ANNUAL", startDate: addDays(monday, 7), endDate: addDays(monday, 18), status: "APPROVED" });
  check("hak aşımı (10 gün > 9) → 422", r.status === 422 && /kalan 9 gün/.test(r.json.error.message), j(r.json));
  r = await api("POST", "/api/v1/employees/leaves", { employeeId: empA.id, leaveType: "ANNUAL", startDate: addDays(monday, 7), endDate: addDays(monday, 9), status: "PENDING" });
  const pend = r.json.data;
  check("bekleyen izin (3 gün) hakkı düşmez", r.status === 201 && pend.status === "PENDING" && pend.days === 3, j(r.json));
  r = await api("PATCH", `/api/v1/employees/leaves/${pend.id}`, { status: "APPROVED" }, viewerToken);
  check("İzleyici izin onaylayamaz → 403", r.status === 403, String(r.status));
  r = await api("PATCH", `/api/v1/employees/leaves/${pend.id}`, { status: "APPROVED" });
  check("izin onaylandı", r.status === 200 && r.json.data.status === "APPROVED", j(r.json));
  r = await api("PATCH", `/api/v1/employees/leaves/${pend.id}`, { status: "REJECTED" });
  check("karar verilmiş izin → 409", r.status === 409, j(r.json));
  check("kullanılan izin 8", (await prisma.employee.findUnique({ where: { id: empA.id } })).usedLeaveDays === 8);
  r = await api("POST", "/api/v1/employees/leaves", { employeeId: empB.id, leaveType: "SICK", startDate: addDays(monday, 5), endDate: addDays(monday, 6) });
  check("yalnız hafta sonu içeren izin → 422", r.status === 422, j(r.json));
  r = await api("DELETE", `/api/v1/employees/leaves/${leaveA.id}`);
  check("onaylı yıllık izin silinince günler iade (8 → 3)", r.status === 200 && (await prisma.employee.findUnique({ where: { id: empA.id } })).usedLeaveDays === 3, j(r.json));
  if (weekday(today) !== 0 && weekday(today) !== 6) {
    r = await api("POST", "/api/v1/employees/leaves", { employeeId: empB.id, leaveType: "SICK", startDate: today, endDate: today });
    r = await api("GET", "/api/v1/employees");
    check("bugün raporlu personel 'İzinde' sayılır", r.json.data.summary.onLeaveCount === 1 && r.json.data.items.find((e) => e.id === empB.id)?.onLeaveToday === true, j(r.json.data.summary));
  } else {
    r = await api("GET", "/api/v1/employees");
    check(`hafta sonu (${today}): izindeki personel 0`, r.json.data.summary.onLeaveCount === 0, j(r.json.data.summary));
  }
  check("bekleyen talep sayısı 0", r.json.data.summary.pendingLeaveCount === 0);

  // ===========================================================================
  console.log("V3-5a · What-If simülatörü");
  r = await api("GET", "/api/v1/simulation", undefined, viewerToken);
  const b = r.json.data?.baseline;
  check("taban: nakit 300.000, ort. gelir 30.000, ort. gider 10.000 (bordro hariç), ekip 100.060,25", r.status === 200 && b.netCash === 300000 && b.avgMonthlyRevenue === 30000 && b.avgMonthlyExpense === 10000 && b.monthlyTeamCost === 100060.25 && b.activeEmployees === 2, j(b));
  check("mevcut durum: yakım 80.060,25 → runway 3,7 ay + nakit bitiş tarihi", r.json.data.result.monthlyNetBurn === 80060.25 && r.json.data.result.runwayMonths === 3.7 && r.json.data.result.cashOutDate > today, j(r.json.data.result));
  r = await api("POST", "/api/v1/simulation", { newHires: 2, hireCost: 50000, revenueChangePct: 50, oneTimeSpend: 100000 });
  const s = r.json.data?.result;
  check("senaryo: +2 kişi, gelir +%50, 100 bin yatırım → yakım 165.060,25, runway 1,2 ay", r.status === 200 && s.monthlyRevenue === 45000 && s.monthlyExpense === 210060.25 && s.monthlyNetBurn === 165060.25 && s.startingCash === 200000 && s.runwayMonths === 1.2 && s.projection.length === 12, j(s));
  r = await api("POST", "/api/v1/simulation", { revenueChangePct: 400, newHires: 0 });
  check("sınır: gelir değişimi en fazla %100 → gelir 60.000, runway 5,9 ay", r.json.data.params.revenueChangePct === 100 && r.json.data.result.monthlyRevenue === 60000 && r.json.data.result.runwayMonths === 5.9 && r.json.data.current.runwayMonths === 3.7, j(r.json.data));
  r = await api("POST", "/api/v1/simulation", { revenueChangePct: 100, fxChangePct: 0, oneTimeSpend: 0, hireCost: 0, newHires: 0 });
  const cashUp = await api("POST", "/api/v1/simulation", { revenueChangePct: 100, oneTimeSpend: 0, newHires: 0 });
  check("simülasyon deterministik", JSON.stringify(cashUp.json.data.result) === JSON.stringify(r.json.data.result));
  r = await api("POST", "/api/v1/simulation", { revenueChangePct: 100, fxChangePct: 0, newHires: 0, withComment: true });
  check("senaryo yorumu (AI çevrimdışı → kural tabanlı)", r.status === 200 && r.json.data.comment?.text.includes("nakit ömrü") && ["rules", "ai"].includes(r.json.data.comment.source), j(r.json.data.comment));

  // ===========================================================================
  console.log("V3-5b · Hedefler (OKR)");
  const q = `${invMonth.slice(0, 4)} Q${Math.floor((Number(invMonth.slice(5, 7)) - 1) / 3) + 1}`;
  r = await api("POST", "/api/v1/simulation/goals", { title: "Ciro hedefi", metricType: "REVENUE", targetValue: "180.000", periodLabel: q });
  check("ciro hedefi: 90.000 / 180.000 → %50", r.status === 201 && r.json.data.currentValue === 90000 && r.json.data.progressPct === 50 && r.json.data.dueDate, j(r.json));
  r = await api("POST", "/api/v1/simulation/goals", { title: "Kâr hedefi", metricType: "NET_PROFIT", targetValue: 120000, periodLabel: invMonth });
  check("net kâr hedefi (ay): 90.000 − 30.000 = 60.000 → %50", r.status === 201 && r.json.data.currentValue === 60000 && r.json.data.progressPct === 50, j(r.json));
  r = await api("POST", "/api/v1/simulation/goals", { title: "Yeni müşteri", metricType: "NEW_CUSTOMERS", targetValue: 2, periodLabel: invMonth });
  check("yeni müşteri hedefi: 1 / 2", r.status === 201 && r.json.data.currentValue === 1 && r.json.data.progressPct === 50, j(r.json));
  r = await api("POST", "/api/v1/simulation/goals", { title: "Runway", metricType: "RUNWAY_MONTHS", targetValue: 3, periodLabel: cur.slice(0, 4) });
  const runwayGoal = r.json.data;
  check("runway hedefi 3 ay: 3,7 → ulaşıldı", r.status === 201 && runwayGoal.currentValue === 3.7 && runwayGoal.state === "ACHIEVED", j(r.json));
  r = await api("POST", "/api/v1/simulation/goals", { title: "Geçersiz", metricType: "REVENUE", targetValue: 1, periodLabel: "gelecek yıl" });
  check("geçersiz dönem etiketi → 422", r.status === 422 && !!r.json.error.fieldErrors?.periodLabel, j(r.json));
  r = await api("POST", "/api/v1/simulation/goals", { title: "İzleyici hedefi", metricType: "REVENUE", targetValue: 1, periodLabel: q }, viewerToken);
  check("İzleyici hedef ekleyemez → 403", r.status === 403, String(r.status));
  r = await api("GET", "/api/v1/simulation/goals", undefined, viewerToken);
  check("hedef listesi 4 kayıt", r.status === 200 && r.json.data.length === 4, j(r.json));
  r = await api("DELETE", `/api/v1/simulation/goals/${runwayGoal.id}`);
  check("hedef silindi", r.status === 200, j(r.json));
  r = await page("/simulasyon");
  check("/simulasyon sayfası: hedefler + What-If simülatörü", r.status === 200 && r.html.includes("What-If Nakit Ömrü Simülatörü") && r.html.includes("Ciro hedefi") && r.html.includes("Yeni Hedef"), String(r.status));
  r = await page("/simulasyon", viewerToken);
  check("İzleyici /simulasyon: hedef ekleme yok", r.status === 200 && !r.html.includes("Yeni Hedef"), String(r.status));

  // ===========================================================================
  console.log("V3-6 · Geçmiş kayıtları projeye bağlama");
  r = await api("POST", "/api/v1/projects", { name: "E2E12 Gamma Lisans Projesi", contactId: customer.id, status: "ACTIVE" });
  const project = r.json.data;
  const otherProject = (await api("POST", "/api/v1/projects", { name: "Diğer şirket projesi" }, undefined, otherCompanyId)).json.data;
  check("projeler oluştu", !!project?.id && !!otherProject?.id);
  r = await api("PATCH", `/api/v1/invoices/${pastInvoiceId}/project`, { projectId: project.id }, viewerToken);
  check("İzleyici bağlayamaz → 403", r.status === 403, String(r.status));
  r = await api("PATCH", `/api/v1/invoices/${pastInvoiceId}/project`, { projectId: otherProject.id });
  check("başka şirketin projesi → 404", r.status === 404 && !!r.json.error.fieldErrors?.projectId, j(r.json));
  r = await api("PATCH", `/api/v1/invoices/cl_yok_boyle_fatura/project`, { projectId: project.id });
  check("olmayan fatura → 404", r.status === 404, j(r.json));
  r = await api("PATCH", `/api/v1/invoices/${pastInvoiceId}/project`, { projectId: project.id });
  check("geçmiş onaylı fatura projeye bağlandı", r.status === 200 && r.json.data.project?.name === project.name, j(r.json));
  r = await api("PATCH", `/api/v1/expenses/${pastExpenseId}/project`, { projectId: project.id });
  check("geçmiş gider projeye bağlandı", r.status === 200 && r.json.data.project?.id === project.id, j(r.json));
  r = await api("GET", `/api/v1/projects/${project.id}`);
  check("proje kârlılığı: gelir 90.000, maliyet 30.000, kâr 60.000", r.json.data.figures.revenueTry === "90000.00" && r.json.data.figures.costTry === "30000.00" && r.json.data.figures.profitTry === "60000.00", j(r.json.data.figures));
  r = await page(`/satislar/${pastInvoiceId}`);
  check("fatura detayında düzenlenebilir proje bağlantısı", r.status === 200 && r.html.includes("invoice-links") && r.html.includes(project.name), String(r.status));
  r = await page("/giderler");
  check("gider tablosunda proje sütunu", r.status === 200 && r.html.includes("expense-project"), String(r.status));
  r = await api("PATCH", `/api/v1/expenses/${pastExpenseId}/project`, { projectId: null });
  check("gider bağlantısı kaldırıldı (null)", r.status === 200 && r.json.data.project === null, j(r.json));
  r = await api("PATCH", `/api/v1/expenses/${pastExpenseId}/project`, { projectId: 42 });
  check("geçersiz projectId → 422", r.status === 422, j(r.json));
  r = await api("GET", `/api/v1/projects/${project.id}`);
  check("bağlantı kalkınca maliyet 0", r.json.data.figures.costTry === "0.00" && r.json.data.expenseCount === 0, j(r.json.data.figures));
  check("fatura tutarları değişmedi", (await prisma.invoice.findUnique({ where: { id: pastInvoiceId } })).status === "ONAYLANDI");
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
  for (const id of companyIds.filter(Boolean)) {
    await prisma.transactionAllocation.deleteMany({ where: { transaction: { companyId: id } } });
    await prisma.company.delete({ where: { id } }).then(
      () => console.log("  şirket silindi (personel, izin, hedef, bordro, fatura, gider cascade)"),
      (e) => console.log("  şirket silinemedi:", e.message),
    );
  }
  const ids = companyIds.filter(Boolean);
  console.log(`  kalan personel/izin/hedef/gider: ${await prisma.employee.count({ where: { companyId: { in: ids } } })}/${await prisma.leaveRequest.count({ where: { companyId: { in: ids } } })}/${await prisma.companyGoal.count({ where: { companyId: { in: ids } } })}/${await prisma.expense.count({ where: { companyId: { in: ids } } })}`);
  if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  console.log(`  kalan test kullanıcısı: ${await prisma.user.count({ where: { email: { in: [email, viewerEmail] } } })}`);
  await prisma.$disconnect();
  console.log(`\nSONUÇ: ${pass} başarılı, ${fail} başarısız`);
  process.exit(fail ? 1 : 0);
}

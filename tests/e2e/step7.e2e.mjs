// V2.0 uçtan uca test: şirket türleri (Şahıs / Limited / Anonim / Ortaklık) kuralları, Süper Admin (Üstün Göz)
// yetki sınırları ve aksiyonları, akıllı vergi takvimi (iş günü kaydırma + canlı tutar eşleşmesi + "Ödendi"),
// bildirim merkezi ve yeni sayfaların render'ı. API + gerçek veritabanı; tüm test kayıtlarını siler.
// Çalıştırma: sunucu açıkken `node tests/e2e/step7.e2e.mjs` (adres: E2E_BASE_URL, varsayılan http://localhost:3123)
import { PrismaClient } from "@prisma/client";
import Decimal from "decimal.js";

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
function makeTckn() {
  const d = [1 + Math.floor(Math.random() * 9), ...Array.from({ length: 8 }, () => Math.floor(Math.random() * 10))];
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  d.push((((odd * 7 - even) % 10) + 10) % 10);
  d.push(d.reduce((a, b) => a + b, 0) % 10);
  return d.join("");
}
const mersis = () => "0" + Array.from({ length: 15 }, () => Math.floor(Math.random() * 10)).join("");

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
const month = today.slice(0, 7);
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monthEnd = (m) => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };
const HOLIDAYS = ["01-01", "04-23", "05-01", "05-19", "07-15", "08-30", "10-29"];
const isBusinessDay = (iso) => { const wd = new Date(`${iso}T00:00:00Z`).getUTCDay(); return wd !== 0 && wd !== 6 && !HOLIDAYS.includes(iso.slice(5)); };

const call = async (method, path, { body, token, cid } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    redirect: "manual",
    headers: {
      ...(body !== undefined && { "content-type": "application/json" }),
      ...(token && { authorization: `Bearer ${token}` }),
      ...(cid && { "x-company-id": cid }),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get("content-type") ?? "";
  return { status: res.status, json: ct.includes("json") ? await res.json() : null };
};
const page = async (path, token, cid) => {
  const res = await fetch(BASE + path, { redirect: "manual", headers: { cookie: `session=${token}${cid ? `; active_company=${cid}` : ""}` } });
  return { status: res.status, location: res.headers.get("location"), html: await res.text() };
};

const stamp = Date.now();
const ownerEmail = `e2e7-owner-${stamp}@test.invalid`;
const adminEmail = `e2e7-admin-${stamp}@test.invalid`;
const userIds = [];
const companyIds = [];
let owner, admin;

const register = async (email, name) => {
  const r = await call("POST", "/api/v1/auth/register", { body: { name, email, password: "Test12345", passwordConfirm: "Test12345" } });
  userIds.push(r.json.data.user.id);
  return { id: r.json.data.user.id, token: r.json.data.token, email };
};
const createCompany = async (token, body) => {
  const r = await call("POST", "/api/v1/companies", { body, token });
  if (r.status === 201) companyIds.push(r.json.data.id);
  return r;
};

try {
  console.log(`Hazırlık (bugün ${today})`);
  owner = await register(ownerEmail, "E2E Sahip");
  admin = await register(adminEmail, "E2E Üstün Göz");
  check("iki test kullanıcısı", !!(owner.token && admin.token));

  // ---------------------------------------------------------------------------
  console.log("V2-1 Şirket türleri");
  let r = await createCompany(owner.token, { name: "E2E Şahıs", type: "SAHIS", taxNumber: makeVkn(), taxOffice: "Kadıköy" });
  check("Şahıs + VKN → 422 (TCKN zorunlu)", r.status === 422 && /TCKN/.test(r.json?.error?.fieldErrors?.taxNumber?.[0] ?? ""), j(r.json));
  r = await createCompany(owner.token, { name: "E2E Şahıs", type: "SAHIS", taxNumber: makeTckn(), taxOffice: "Kadıköy" });
  check("Şahıs + geçerli TCKN → 201", r.status === 201 && r.json.data.type === "SAHIS", j(r.json));
  const sahisId = r.json?.data?.id;

  r = await createCompany(owner.token, { name: "E2E Ltd", type: "LIMITED", taxNumber: makeVkn(), taxOffice: "Maslak" });
  const fe = r.json?.error?.fieldErrors ?? {};
  check("Limited, MERSİS/Sicil yok → 422 iki alan hatası", r.status === 422 && !!fe.mersisNo && !!fe.tradeRegistryNo, j(r.json));
  r = await createCompany(owner.token, { name: "E2E Ltd", type: "LTD", taxNumber: makeVkn(), taxOffice: "Maslak", mersisNo: mersis(), tradeRegistryNo: "123456", capital: "250.000,00" });
  check("eski 'LTD' değeri + MERSİS + Sicil → 201 LIMITED", r.status === 201 && r.json.data.type === "LIMITED", j(r.json));
  const ltdId = r.json?.data?.id;

  r = await createCompany(owner.token, {
    name: "E2E A.Ş.", type: "AS", taxNumber: makeVkn(), taxOffice: "Şişli", mersisNo: mersis(), tradeRegistryNo: "654321", capital: "1000000",
    partners: [{ kind: "YONETIM_KURULU", name: "Ayşe Yılmaz", title: "Başkan" }, { kind: "ORTAK", name: "Holding A.Ş.", taxNumber: makeVkn(), sharePercent: "100" }],
  });
  check("A.Ş. (eski 'AS') + YK + ortak → 201 ANONIM", r.status === 201 && r.json.data.type === "ANONIM", j(r.json));
  const asId = r.json?.data?.id;

  const partner = (name, share) => ({ kind: "ORTAK", name, taxNumber: makeTckn(), sharePercent: share });
  r = await createCompany(owner.token, { name: "E2E Ortaklık", type: "ORTAKLIK", taxNumber: makeVkn(), taxOffice: "Bornova", partners: [partner("Ali", "60"), partner("Veli", "30")] });
  check("Ortaklık pay toplamı %90 → 422", r.status === 422 && /%100/.test(r.json?.error?.fieldErrors?.partners?.[0] ?? ""), j(r.json));
  r = await createCompany(owner.token, { name: "E2E Ortaklık", type: "ORTAKLIK", taxNumber: makeVkn(), taxOffice: "Bornova", partners: [partner("Ali", "60"), partner("Veli", "40")] });
  check("Ortaklık 60/40 → 201", r.status === 201 && r.json.data.type === "ORTAKLIK", j(r.json));
  const ortakId = r.json?.data?.id;

  const cats = async (cid) => (await call("GET", "/api/v1/expense-categories", { token: owner.token, cid })).json.data.map((c) => c.name);
  check("Şahıs: 'SGK / Bağ-Kur Primleri' kategorisi", (await cats(sahisId)).includes("SGK / Bağ-Kur Primleri"));
  check("Ltd: 'Huzur Hakkı' kategorisi, Bağ-Kur yok", (await cats(ltdId)).includes("Huzur Hakkı") && !(await cats(ltdId)).includes("SGK / Bağ-Kur Primleri"));

  r = await call("GET", "/api/v1/company", { token: owner.token, cid: asId });
  const asDetails = r.json?.data;
  check("A.Ş. detay: sermaye + YK + ortak", asDetails?.capital === "1000000.00" && asDetails.partners.some((p) => p.kind === "YONETIM_KURULU") && asDetails.missing.length === 0, j(asDetails));
  r = await call("PATCH", "/api/v1/company", { token: owner.token, cid: ltdId, body: { name: "E2E Ltd Yeni", taxOffice: "Maslak", tradeRegistryNo: "", mersisNo: "" } });
  check("Ltd güncellemede MERSİS silinemez → 422", r.status === 422 && !!r.json.error.fieldErrors.mersisNo, j(r.json));
  r = await call("PATCH", "/api/v1/company", { token: owner.token, cid: ltdId, body: { name: "E2E Ltd Yeni", type: "SAHIS", taxOffice: "Maslak", tradeRegistryNo: "123456", mersisNo: asDetails ? mersis() : "" } });
  check("güncelleme: tür değiştirilemez (LIMITED kalır)", r.status === 200 && r.json.data.type === "LIMITED" && r.json.data.name === "E2E Ltd Yeni", j(r.json));

  r = await call("GET", "/api/v1/company/insights", { token: owner.token, cid: sahisId });
  check("Şahıs içgörü: gelir vergisi dilimi + Bağ-Kur notu", r.status === 200 && r.json.data.incomeTax?.marginalRate >= 15 && r.json.data.notes.some((n) => /Bağ-Kur/.test(n.title)), j(r.json));
  r = await call("GET", "/api/v1/company/insights", { token: owner.token, cid: ltdId });
  check("Ltd içgörü: %25 kurumlar vergisi karşılığı", r.status === 200 && r.json.data.corporateTax?.rate === 25 && r.json.data.incomeTax === null, j(r.json));

  // Ortaklık: kâr dağıtımı — satış faturası ile kâr oluştur
  const ortakContact = (await call("POST", "/api/v1/contacts", { token: owner.token, cid: ortakId, body: { type: "MUSTERI", name: "Müşteri A.Ş.", taxNumber: makeVkn(), taxOffice: "Konak" } })).json.data;
  const oi = (await call("POST", "/api/v1/invoices", { token: owner.token, cid: ortakId, body: { direction: "SATIS", type: "E_ARSIV", contactId: ortakContact.id, issueDate: today, items: [{ name: "Hizmet", quantity: "1", unitPrice: "10000.01", vatRate: 20 }] } })).json.data;
  await call("PATCH", `/api/v1/invoices/${oi.id}`, { token: owner.token, cid: ortakId, body: { status: "ONAYLANDI" } });
  r = await call("GET", "/api/v1/company/insights", { token: owner.token, cid: ortakId });
  const dist = r.json?.data?.distribution;
  const distSum = dist?.partners.reduce((a, p) => a.plus(p.amount), new Decimal(0)).toFixed(2);
  check("Ortaklık: kâr 60/40 dağıtıldı, toplam kuruşu kuruşuna eşit", !!dist && distSum === new Decimal(dist.totalTry).toFixed(2) && dist.partners[0].amount === new Decimal(dist.totalTry).times(0.6).toFixed(2, Decimal.ROUND_HALF_UP), j(dist));

  // ---------------------------------------------------------------------------
  console.log("V2-3 Vergi takvimi (Ltd)");
  const supplier = (await call("POST", "/api/v1/contacts", { token: owner.token, cid: ltdId, body: { type: "HER_IKISI", name: "Tedarik Ltd.", taxNumber: makeVkn(), taxOffice: "Kadıköy" } })).json.data;
  const s1 = (await call("POST", "/api/v1/invoices", { token: owner.token, cid: ltdId, body: { direction: "SATIS", type: "E_ARSIV", contactId: supplier.id, issueDate: today, dueDate: addDays(today, 20), items: [{ name: "Danışmanlık", quantity: "1", unitPrice: "25000", vatRate: 20 }] } })).json.data;
  await call("PATCH", `/api/v1/invoices/${s1.id}`, { token: owner.token, cid: ltdId, body: { status: "ONAYLANDI" } });
  const overdueInv = (await call("POST", "/api/v1/invoices", { token: owner.token, cid: ltdId, body: { direction: "SATIS", type: "E_ARSIV", contactId: supplier.id, issueDate: addDays(today, -40), dueDate: addDays(today, -10), items: [{ name: "Eski iş", quantity: "1", unitPrice: "1000", vatRate: 20 }] } })).json.data;
  await call("PATCH", `/api/v1/invoices/${overdueInv.id}`, { token: owner.token, cid: ltdId, body: { status: "ONAYLANDI" } });
  const ltdCats = (await call("GET", "/api/v1/expense-categories", { token: owner.token, cid: ltdId })).json.data;
  const huzur = ltdCats.find((c) => c.name === "Huzur Hakkı");
  r = await call("POST", "/api/v1/expenses", { token: owner.token, cid: ltdId, body: { categoryId: huzur.id, expenseDate: today, description: "Müdür huzur hakkı", netAmount: "1000", vatRate: 0, stopajRate: "20" } });
  check("stopajlı huzur hakkı gideri", r.status === 201, j(r.json));

  r = await call("GET", "/api/v1/tax-calendar?days=90", { token: owner.token, cid: ltdId });
  const cal = r.json?.data;
  check("GET tax-calendar 200, LIMITED", r.status === 200 && cal.companyType === "LIMITED" && cal.items.length > 0, j(r.json));
  check("tüm son günler iş günü (hafta sonu/tatil kaydırılmış)", cal.items.every((i) => isBusinessDay(i.dueDate)), j(cal.items.filter((i) => !isBusinessDay(i.dueDate))));
  check("kaydırılan kalemlerin yasal günü tatil/hafta sonu", cal.items.filter((i) => i.shifted).every((i) => !isBusinessDay(i.legalDueDate) && i.dueDate > i.legalDueDate));
  check("Ltd takviminde Bağ-Kur başlığı yok", cal.items.filter((i) => i.kind === "SGK").every((i) => !/Bağ-Kur/.test(i.title)));

  const dash = (await call("GET", "/api/v1/reports/dashboard", { token: owner.token, cid: ltdId })).json.data;
  const kdv = cal.items.find((i) => i.key === `KDV:${month}`);
  check("KDV (28'i) tutarı = dashboard bu ay KDV (canlı report.service)", !!kdv && kdv.amount.value === dash.vat.amount && kdv.amount.payable === (dash.vat.kind === "ODENECEK"), j({ kdv: kdv?.amount, vat: dash.vat }));
  check("KDV beklenen değer 25000×%20 + 1000×%20 dönem içi ise", new Decimal(dash.vat.amount).gte(5000));
  const acc = (await call("GET", `/api/v1/reports/accountant?from=${month}-01&to=${monthEnd(month)}`, { token: owner.token, cid: ltdId })).json.data;
  const muh = cal.items.find((i) => i.key === `MUHTASAR:${month}`);
  check("Muhtasar (26'sı) stopaj = mali müşavir raporu stopaj (200,00)", !!muh && muh.amount.value === acc.summary.purchases.stopajTry && muh.amount.value === "200.00", j({ muh: muh?.amount, stopaj: acc.summary.purchases.stopajTry }));

  r = await call("GET", "/api/v1/tax-calendar?days=366&pastDays=0", { token: owner.token, cid: ltdId });
  const kinds = new Set(r.json.data.items.map((i) => i.kind));
  check("Ltd yıllık: kurumlar vergisi var, gelir vergisi yok; geçici vergi var", kinds.has("YILLIK_KV") && !kinds.has("YILLIK_GV") && kinds.has("GECICI"), j([...kinds]));
  r = await call("GET", "/api/v1/tax-calendar?days=366&pastDays=0", { token: owner.token, cid: sahisId });
  const sItems = r.json.data.items;
  check("Şahıs yıllık: gelir vergisi (Mart), Bağ-Kur başlığı", sItems.some((i) => i.kind === "YILLIK_GV" && i.legalDueDate.slice(5) === "03-31") && !sItems.some((i) => i.kind === "YILLIK_KV") && sItems.some((i) => i.kind === "SGK" && /Bağ-Kur/.test(i.title)));

  const target = kdv ?? cal.items[0];
  r = await call("POST", "/api/v1/tax-calendar", { token: owner.token, cid: ltdId, body: { key: target.key, done: true } });
  check("Ödendi işaretle → 200", r.status === 200 && r.json.data.done === true, j(r.json));
  r = await call("GET", "/api/v1/tax-calendar?days=90", { token: owner.token, cid: ltdId });
  check("işaretlenen kalem DONE", r.json.data.items.find((i) => i.key === target.key)?.status === "DONE");
  check("işaret DB'de kalıcı", (await prisma.taxObligationStatus.count({ where: { companyId: ltdId, key: target.key } })) === 1);
  r = await call("POST", "/api/v1/tax-calendar", { token: owner.token, cid: ltdId, body: { key: "YILLIK_GV:2026", done: true } });
  check("türe ait olmayan kalem (Ltd'de YILLIK_GV) → 422", r.status === 422, j(r.json));
  r = await call("POST", "/api/v1/tax-calendar", { token: owner.token, cid: ltdId, body: { key: "'; DROP TABLE--", done: true } });
  check("geçersiz anahtar → 422", r.status === 422);
  r = await call("POST", "/api/v1/tax-calendar", { token: owner.token, cid: ltdId, body: { key: target.key, done: false } });
  check("işaret geri alındı", r.status === 200 && (await prisma.taxObligationStatus.count({ where: { companyId: ltdId, key: target.key } })) === 0);

  r = await call("GET", "/api/v1/notifications", { token: owner.token, cid: ltdId });
  const notes = r.json?.data;
  check("bildirimler: sayaç = öğe sayısı, gecikmiş fatura var", r.status === 200 && notes.count === notes.items.length && notes.items.some((n) => n.kind === "INVOICE" && n.href === `/satislar/${overdueInv.id}`), j(notes));
  check("bildirimlerdeki vergi kalemleri 7 gün içinde ve ödenmemiş", notes.items.filter((n) => n.kind === "TAX").every((n) => n.daysLeft <= 7));

  // ---------------------------------------------------------------------------
  console.log("V2-2 Süper Admin (Üstün Göz) yetki sınırları");
  for (const [m, p] of [["GET", "/api/v1/admin/overview"], ["GET", "/api/v1/admin/users"], ["GET", "/api/v1/admin/companies"], ["PATCH", `/api/v1/admin/users/${owner.id}`], ["POST", `/api/v1/admin/users/${owner.id}/reset-password`], ["GET", `/api/v1/admin/companies/${ltdId}/audit`]]) {
    r = await call(m, p, { token: admin.token, body: m === "PATCH" ? { isActive: false } : undefined });
    check(`normal kullanıcı ${m} ${p.replace(/[0-9a-z]{20,}/g, ":id")} → 403`, r.status === 403, `${r.status} ${j(r.json)}`);
  }
  r = await call("GET", "/api/v1/admin/overview");
  check("oturumsuz admin API → 401", r.status === 401);
  let pg = await page("/admin", admin.token);
  check("normal kullanıcı /admin sayfası → HTTP 403", pg.status === 403 && pg.html.includes("403"), pg.status);
  pg = await page("/", owner.token, ltdId);
  check("normal kullanıcının menüsünde Üstün Göz yok", pg.status === 200 && !pg.html.includes("Sistem Yönetimi (Üstün Göz)"));

  await prisma.user.update({ where: { id: admin.id }, data: { isSuperAdmin: true } });
  r = await call("GET", "/api/v1/auth/me", { token: admin.token });
  check("me: isSuperAdmin=true", r.json?.data?.user?.isSuperAdmin === true, j(r.json));
  r = await call("GET", "/api/v1/admin/overview", { token: admin.token });
  const ov = r.json?.data;
  check("süper admin overview 200: KPI'lar", r.status === 200 && ov.users.total >= 2 && ov.companies.byType.ORTAKLIK >= 1 && ov.companies.byType.SAHIS >= 1 && typeof ov.activeSessions24h === "number" && ov.invoices.total >= 3, j(ov));
  r = await call("GET", `/api/v1/admin/users?q=${encodeURIComponent(ownerEmail)}`, { token: admin.token });
  check("kullanıcı arama: e-posta ile tek sonuç + 4 şirket", r.json?.data?.total === 1 && r.json.data.items[0].companies.length === 4, j(r.json));
  r = await call("GET", "/api/v1/admin/users?status=admin", { token: admin.token });
  check("filtre status=admin yalnızca süper adminler", r.json.data.items.every((u) => u.isSuperAdmin) && r.json.data.items.some((u) => u.id === admin.id));
  r = await call("GET", "/api/v1/admin/companies?q=E2E%20Ortakl", { token: admin.token });
  check("şirket arama", r.json?.data?.items.some((c) => c.id === ortakId));
  r = await call("GET", `/api/v1/admin/companies/${ltdId}/audit`, { token: admin.token });
  check("denetim görünümü 200: dashboard + üyeler", r.status === 200 && r.json.data.dashboard.vat.amount === dash.vat.amount && r.json.data.members.length === 1, j(r.json?.error));
  r = await call("POST", "/api/v1/tax-calendar", { token: admin.token, cid: ltdId, body: { key: target.key, done: true } });
  check("süper admin üyesi olmadığı şirkete yazamaz → 403", r.status === 403, `${r.status}`);
  pg = await page("/admin", admin.token, ltdId);
  check("süper admin /admin sayfası: yönetici panelinde değil ama şirketsiz → şirket sihirbazına yönlenir veya 200", pg.status === 200 || pg.status === 307, pg.status);
  // Admin'in sayfa render'ı için bir şirketi olsun
  const adminCo = await createCompany(admin.token, { name: "E2E Admin Şahıs", type: "SAHIS", taxNumber: makeTckn(), taxOffice: "Üsküdar" });
  pg = await page("/admin", admin.token, adminCo.json.data.id);
  check("süper admin /admin → 200, KPI + kullanıcı tablosu", pg.status === 200 && pg.html.includes("Üstün Göz") && pg.html.includes(ownerEmail), pg.status);
  pg = await page("/", admin.token, adminCo.json.data.id);
  check("süper adminin menüsünde 'Sistem Yönetimi (Üstün Göz)'", pg.html.includes("Sistem Yönetimi (Üstün Göz)"));
  pg = await page(`/admin/sirketler/${ltdId}`, admin.token, adminCo.json.data.id);
  check("şirket denetim sayfası salt okunur rozetli", pg.status === 200 && pg.html.includes("Denetim modu"), pg.status);

  r = await call("PATCH", `/api/v1/admin/users/${admin.id}`, { token: admin.token, body: { isActive: false } });
  check("kendini askıya alamaz → 422", r.status === 422, j(r.json));

  console.log("Askıya alma");
  r = await call("PATCH", `/api/v1/admin/users/${owner.id}`, { token: admin.token, body: { isActive: false } });
  check("askıya al → 200", r.status === 200 && r.json.data.isActive === false, j(r.json));
  r = await call("GET", "/api/v1/company", { token: owner.token, cid: ltdId });
  check("askıdaki kullanıcının mevcut token'ı → 401", r.status === 401, `${r.status}`);
  r = await call("POST", "/api/v1/auth/login", { body: { email: ownerEmail, password: "Test12345" } });
  check("askıdaki kullanıcı giriş → 403", r.status === 403 && /askıya/.test(r.json.error.message), j(r.json));
  pg = await page("/", owner.token, ltdId);
  check("askıdaki kullanıcı sayfası → oturum sonlandı yönlendirmesi", pg.status === 307 && /oturum=sonlandi/.test(pg.location ?? "") || pg.html.includes("oturum=sonlandi"), `${pg.status} ${pg.location}`);
  r = await call("PATCH", `/api/v1/admin/users/${owner.id}`, { token: admin.token, body: { isActive: true } });
  r = await call("POST", "/api/v1/auth/login", { body: { email: ownerEmail, password: "Test12345" } });
  check("yeniden aktifleştirilince giriş 200", r.status === 200, j(r.json));
  owner.token = r.json.data.token;

  console.log("Geçici şifre");
  await new Promise((res) => setTimeout(res, 1100)); // iat saniye çözünürlüğü
  r = await call("POST", `/api/v1/admin/users/${owner.id}/reset-password`, { token: admin.token });
  const temp = r.json?.data?.tempPassword;
  check("geçici şifre bir kez döner (12 karakter)", r.status === 200 && /^[A-Za-z0-9]{12}$/.test(temp ?? ""), j(r.json));
  check("geçici şifre DB'de düz metin değil", !(await prisma.user.findUnique({ where: { id: owner.id } })).passwordHash.includes(temp));
  r = await call("GET", "/api/v1/company", { token: owner.token, cid: ltdId });
  check("sıfırlama sonrası eski oturum → 401", r.status === 401, `${r.status}`);
  r = await call("POST", "/api/v1/auth/login", { body: { email: ownerEmail, password: "Test12345" } });
  check("eski şifre → 401", r.status === 401);
  await new Promise((res) => setTimeout(res, 1100));
  r = await call("POST", "/api/v1/auth/login", { body: { email: ownerEmail, password: temp } });
  check("geçici şifreyle giriş 200", r.status === 200, j(r.json));
  let tempToken = r.json?.data?.token;
  r = await call("GET", "/api/v1/company", { token: tempToken, cid: ltdId });
  check("şifre değiştirilmeden API → 403", r.status === 403 && /geçici şifre/i.test(r.json.error.message), j(r.json));
  pg = await page("/", tempToken, ltdId);
  check("şifre değiştirilmeden sayfa → /sifre-degistir", pg.status === 307 ? /sifre-degistir/.test(pg.location ?? "") : pg.html.includes("sifre-degistir"), `${pg.status} ${pg.location}`);
  r = await call("POST", "/api/v1/auth/change-password", { token: tempToken, body: { currentPassword: temp, password: temp, passwordConfirm: temp } });
  check("yeni şifre eskisiyle aynı olamaz → 422", r.status === 422, j(r.json));
  r = await call("POST", "/api/v1/auth/change-password", { token: tempToken, body: { currentPassword: temp, password: "YeniSifre123", passwordConfirm: "YeniSifre123" } });
  check("şifre değiştirildi → yeni token", r.status === 200 && !!r.json.data.token, j(r.json));
  owner.token = r.json?.data?.token;
  r = await call("GET", "/api/v1/company", { token: owner.token, cid: ltdId });
  check("yeni token ile API 200", r.status === 200, `${r.status}`);

  console.log("Süper admin ver/al");
  r = await call("PATCH", `/api/v1/admin/users/${owner.id}`, { token: admin.token, body: { isSuperAdmin: true } });
  check("süper admin yetkisi ver", r.status === 200 && r.json.data.isSuperAdmin === true);
  r = await call("GET", "/api/v1/admin/overview", { token: owner.token });
  check("yetki verilen kullanıcı admin API → 200", r.status === 200);
  r = await call("PATCH", `/api/v1/admin/users/${owner.id}`, { token: admin.token, body: { isSuperAdmin: false } });
  r = await call("GET", "/api/v1/admin/overview", { token: owner.token });
  check("yetki alınınca admin API → 403", r.status === 403);
  const logs = await prisma.adminAuditLog.findMany({ where: { actorId: admin.id }, select: { action: true } });
  const acts = new Set(logs.map((l) => l.action));
  check("tüm yönetici işlemleri denetim kaydında", ["USER_SUSPEND", "USER_ACTIVATE", "PASSWORD_RESET", "SUPERADMIN_GRANT", "SUPERADMIN_REVOKE", "COMPANY_AUDIT_VIEW"].every((a) => acts.has(a)), j([...acts]));

  // ---------------------------------------------------------------------------
  console.log("Sayfalar");
  pg = await page("/vergi-takvimi", owner.token, ltdId);
  check("/vergi-takvimi 200: başlık, gün rozeti, Ödendi İşaretle", pg.status === 200 && pg.html.includes("<title>Vergi Takvimi · YERNEX</title>") && pg.html.includes("Ödendi İşaretle") && pg.html.includes("days-left"), pg.status);
  pg = await page("/ayarlar", owner.token, ltdId);
  check("/ayarlar: şirket formu + mevzuat notları (Ltd)", pg.status === 200 && pg.html.includes("Mevzuat Notları") && pg.html.includes("Huzur hakkı") && pg.html.includes("E2E Ltd Yeni"));
  pg = await page("/", owner.token, ortakId);
  check("dashboard: vergi yükümlülükleri + tür içgörü kartı + bildirim zili", pg.html.includes("Yaklaşan Vergi Yükümlülükleri") && pg.html.includes("company-insights") && pg.html.includes("notification-bell"));
  pg = await page("/raporlar", owner.token, asId);
  check("/raporlar: A.Ş. vergi görünümü", pg.status === 200 && pg.html.includes("Kurumlar vergisi"));
} catch (e) {
  fail++;
  console.error("HATA:", e);
} finally {
  console.log("Temizlik");
  if (companyIds.length) {
    await prisma.transactionAllocation.deleteMany({ where: { transaction: { companyId: { in: companyIds } } } });
    const del = await prisma.company.deleteMany({ where: { id: { in: companyIds } } }).catch((e) => (console.log("  şirket silinemedi:", e.message), { count: 0 }));
    console.log(`  ${del.count} şirket silindi`);
  }
  if (userIds.length) {
    await prisma.adminAuditLog.deleteMany({ where: { OR: [{ actorId: { in: userIds } }, { targetUserId: { in: userIds } }] } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
  console.log(`  kalan test kullanıcısı: ${await prisma.user.count({ where: { email: { in: [ownerEmail, adminEmail] } } })}`);
  await prisma.$disconnect();
  console.log(`\nSONUÇ: ${pass} başarılı, ${fail} başarısız`);
  process.exit(fail ? 1 : 0);
}

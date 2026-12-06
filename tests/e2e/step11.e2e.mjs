// V3.0 Faz 1 uçtan uca test: CRM teklifleri (/api/v1/proposals, tek tıkla faturaya dönüşüm), proje kârlılığı
// (/api/v1/projects + fatura/gider projectId) ve evrak & sözleşme kasası (/api/v1/documents + bildirim zili).
// API + gerçek veritabanı; tüm test kayıtlarını ve yüklenen dosyaları siler (E2E_KEEP=1 hariç).
// Çalıştırma: sunucu açıkken `node tests/e2e/step11.e2e.mjs` (adres: E2E_BASE_URL, varsayılan http://localhost:3123)
import { existsSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3123";
const STORAGE = process.env.STORAGE_DIR ?? path.join(process.cwd(), "storage");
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
const year = today.slice(0, 4);

let token, companyId;
const userIds = [];
const storedFiles = [];
const call = async (method, p, { body, form, as, cid } = {}) => {
  const res = await fetch(BASE + p, {
    method,
    headers: {
      ...(body && { "content-type": "application/json" }),
      authorization: `Bearer ${as ?? token}`,
      ...((cid ?? companyId) && { "x-company-id": cid ?? companyId }),
    },
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const ct = res.headers.get("content-type") ?? "";
  return { status: res.status, ct, json: ct.includes("json") ? await res.json() : null, bytes: ct.includes("json") ? null : Buffer.from(await res.arrayBuffer()) };
};
const api = (method, p, body, as) => call(method, p, { body, as });
const upload = (p, file, name, extra = {}, as) => {
  const fd = new FormData();
  if (file) fd.set("file", new Blob([file]), name);
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  return call("POST", p, { form: fd, as });
};
const page = async (p, as = token) => {
  const res = await fetch(BASE + p, { redirect: "manual", headers: { cookie: `session=${as}; active_company=${companyId}` } });
  return { status: res.status, html: await res.text() };
};

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

const stamp = Date.now();
const email = `e2e11-${stamp}@test.invalid`;
const viewerEmail = `e2e11-viewer-${stamp}@test.invalid`;

const items = [
  { name: "Tasarım", quantity: "1", unitPrice: "10.000,00", vatRate: "20", discountRate: "10" },
  { name: "Barındırma", quantity: "12", unitPrice: "250", vatRate: "20" },
];

try {
  console.log(`Hazırlık (bugün ${today})`);
  let r = await api("POST", "/api/v1/auth/register", { name: "E2E İş Operasyon", email, password: "Test12345", passwordConfirm: "Test12345" });
  token = r.json.data.token; userIds.push(r.json.data.user.id);
  r = await api("POST", "/api/v1/companies", { name: "E2E11 İşletme Ltd. Şti.", type: "LIMITED", taxNumber: makeVkn(), taxOffice: "Kadıköy", mersisNo: "1" + String(stamp).padStart(15, "0").slice(-15), tradeRegistryNo: "E2E-11" });
  companyId = r.json.data?.id;
  check("şirket 201", r.status === 201, j(r.json));
  r = await api("POST", "/api/v1/auth/register", { name: "E2E İzleyici", email: viewerEmail, password: "Test12345", passwordConfirm: "Test12345" });
  const viewerToken = r.json.data.token; userIds.push(r.json.data.user.id);
  await prisma.companyMember.create({ data: { userId: r.json.data.user.id, companyId, role: "VIEWER" } });

  const customer = (await api("POST", "/api/v1/contacts", { type: "MUSTERI", name: "Acme Dijital A.Ş.", taxNumber: makeVkn(), taxOffice: "Maslak" })).json.data;
  const supplier = (await api("POST", "/api/v1/contacts", { type: "TEDARIKCI", name: "Bulut Altyapı Ltd. Şti.", taxNumber: makeVkn(), taxOffice: "Şişli" })).json.data;
  check("müşteri + tedarikçi", !!customer?.id && !!supplier?.id);
  const cats = (await api("GET", "/api/v1/expense-categories")).json.data;
  const cat = cats[0];

  // ===========================================================================
  console.log("V3-2a · Proje oluşturma");
  r = await api("POST", "/api/v1/projects", { name: "E2E11 Acme Web Projesi", contactId: customer.id, status: "ACTIVE", budgetAmount: "20.000", currency: "TRY", startDate: today });
  const project = r.json.data;
  check("proje 201 (bütçe TR biçimi)", r.status === 201 && project.budgetAmount === "20000.00" && project.status === "ACTIVE", j(r.json));
  r = await api("POST", "/api/v1/projects", { name: "E2E11 Acme Web Projesi" });
  check("aynı ad → 409", r.status === 409, j(r.json));
  r = await api("POST", "/api/v1/projects", { name: "İzleyici projesi" }, viewerToken);
  check("İzleyici proje açamaz → 403", r.status === 403, String(r.status));

  // ===========================================================================
  console.log("V3-1 · Teklifler");
  r = await api("POST", "/api/v1/proposals", { contactId: customer.id, title: "Boş", items: [] });
  check("kalemsiz teklif → 422", r.status === 422 && !!r.json.error.fieldErrors?.items, j(r.json));
  r = await api("POST", "/api/v1/proposals", { contactId: supplier.id, title: "Yanlış cari", items });
  check("tedarikçiye teklif → 422", r.status === 422 && !!r.json.error.fieldErrors?.contactId, j(r.json));
  r = await api("POST", "/api/v1/proposals", { contactId: customer.id, title: "Dövizli", currency: "USD", items });
  check("dövizli teklifte kur zorunlu → 422", r.status === 422 && !!r.json.error.fieldErrors?.exchangeRate, j(r.json));

  r = await api("POST", "/api/v1/proposals", { contactId: customer.id, projectId: project.id, title: "Kurumsal web sitesi", notes: "Teslim 6 hafta", items });
  const p1 = r.json.data;
  check("teklif 201: TKL numarası, DRAFT, 30 gün geçerlilik, toplamlar", r.status === 201 && p1.proposalNo === `TKL-${year}-0001` && p1.status === "DRAFT" && p1.validUntil === addDays(today, 30) && p1.subtotal === "12000.00" && p1.vatTotal === "2400.00" && p1.grandTotal === "14400.00" && p1.project?.id === project.id, j(r.json));
  r = await api("POST", "/api/v1/proposals", { contactId: customer.id, title: "Bakım paketi", items: [{ name: "Bakım", quantity: "1", unitPrice: "3000", vatRate: "20" }] });
  const p2 = r.json.data;
  check("ikinci teklif sıradaki numara", p2?.proposalNo === `TKL-${year}-0002`, j(r.json));
  r = await api("POST", "/api/v1/proposals", { contactId: customer.id, title: "USD danışmanlık", currency: "USD", exchangeRate: "40,5", items: [{ name: "Danışmanlık", quantity: "10", unitPrice: "100", vatRate: "20" }] });
  const pUsd = r.json.data;
  check("USD teklif: TL karşılığı kurdan", r.status === 201 && pUsd.grandTotal === "1200.00" && pUsd.grandTotalTry === "48600.00", j(r.json));
  // Geçerliliği dünle biten teklif (tarih geçmişte)
  r = await api("POST", "/api/v1/proposals", { contactId: customer.id, title: "Eski teklif", issueDate: addDays(today, -40), validUntil: addDays(today, -1), items: [{ name: "Eski iş", quantity: "1", unitPrice: "500", vatRate: "20" }] });
  const pOld = r.json.data;
  check("geçerliliği geçmiş teklif EXPIRED görünür", r.status === 201 && pOld.status === "EXPIRED" && pOld.daysLeft === -1, j(r.json));
  r = await api("PATCH", `/api/v1/proposals/${pOld.id}`, { status: "ACCEPTED" });
  check("süresi dolan teklif kabul edilemez → 409", r.status === 409 && /süresi dolmuş/.test(r.json.error.message), j(r.json));

  r = await api("POST", `/api/v1/proposals/${p1.id}/convert-to-invoice`);
  check("taslak teklif faturaya dönüşmez → 409", r.status === 409 && /kabul edilen/.test(r.json.error.message), j(r.json));
  r = await api("PATCH", `/api/v1/proposals/${p1.id}`, { status: "ACCEPTED" }, viewerToken);
  check("İzleyici durum değiştiremez → 403", r.status === 403, String(r.status));
  r = await api("PATCH", `/api/v1/proposals/${p1.id}`, { status: "SENT" });
  check("DRAFT → SENT", r.status === 200 && r.json.data.status === "SENT" && !!r.json.data.sentAt, j(r.json));
  r = await api("PATCH", `/api/v1/proposals/${p1.id}`, { status: "SENT" });
  check("tekrar SENT → 409", r.status === 409, j(r.json));
  r = await api("PATCH", `/api/v1/proposals/${p1.id}`, { status: "DRAFT" });
  check("DRAFT'a dönüş isteği → 422", r.status === 422, String(r.status));
  r = await api("PATCH", `/api/v1/proposals/${p1.id}`, { status: "ACCEPTED" });
  check("SENT → ACCEPTED", r.status === 200 && r.json.data.status === "ACCEPTED" && !!r.json.data.decidedAt, j(r.json));
  r = await call("POST", `/api/v1/proposals/${p1.id}/convert-to-invoice`, { as: viewerToken });
  check("İzleyici dönüştüremez → 403", r.status === 403, String(r.status));

  // Tek tıkla dönüşüm: aynı anda 3 istek → yalnız biri fatura üretir
  const conv = await Promise.all([1, 2, 3].map(() => api("POST", `/api/v1/proposals/${p1.id}/convert-to-invoice`)));
  const okConv = conv.filter((c) => c.status === 201);
  check("eşzamanlı 3 dönüşüm → tam 1 fatura (diğerleri 409)", okConv.length === 1 && conv.filter((c) => c.status === 409).length === 2, conv.map((c) => c.status).join(","));
  const invoiceId = okConv[0]?.json.data.invoiceId;
  r = await api("GET", `/api/v1/invoices/${invoiceId}`);
  const inv = r.json.data;
  check("fatura: TASLAK satış e-Arşiv, aynı tutarlar, proje + kaynak teklif bağlı", inv.status === "TASLAK" && inv.direction === "SATIS" && inv.type === "E_ARSIV" && inv.grandTotal === "14400.00" && inv.discountTotal === "1000.00" && inv.items.length === 2 && inv.project?.id === project.id && inv.fromProposal?.proposalNo === p1.proposalNo && inv.notes.includes(p1.proposalNo), j(inv));
  check("faturalarda yalnız 1 kayıt", (await prisma.invoice.count({ where: { companyId, notes: { contains: p1.proposalNo } } })) === 1);
  r = await api("GET", `/api/v1/proposals/${p1.id}`);
  check("teklif faturaya bağlandı", r.json.data.convertedInvoice?.id === invoiceId, j(r.json));
  r = await api("POST", `/api/v1/proposals/${p1.id}/convert-to-invoice`);
  check("ikinci dönüşüm → 409 'zaten'", r.status === 409 && /zaten/.test(r.json.error.message), j(r.json));
  r = await api("PATCH", `/api/v1/proposals/${p1.id}`, { status: "REJECTED" });
  check("dönüştürülmüş teklifin durumu kilitli → 409", r.status === 409, j(r.json));
  r = await api("DELETE", `/api/v1/proposals/${p1.id}`);
  check("dönüştürülmüş teklif silinemez → 409", r.status === 409, j(r.json));

  // Taslak fatura silinirse teklif yeniden dönüştürülebilir
  r = await api("DELETE", `/api/v1/invoices/${invoiceId}`);
  check("bağlı taslak fatura silinir", r.status === 200, j(r.json));
  r = await api("GET", `/api/v1/proposals/${p1.id}`);
  check("teklif bağlantısı boşaldı", r.json.data.convertedInvoice === null && r.json.data.status === "ACCEPTED", j(r.json));
  r = await api("POST", `/api/v1/proposals/${p1.id}/convert-to-invoice`);
  const invoiceId2 = r.json.data?.invoiceId;
  check("yeniden dönüşüm 201 (yeni fatura)", r.status === 201 && invoiceId2 && invoiceId2 !== invoiceId, j(r.json));
  r = await api("PATCH", `/api/v1/invoices/${invoiceId2}`, { status: "ONAYLANDI" });
  check("dönüşen fatura onaylanır (numara atanır)", r.status === 200, j(r.json));

  r = await api("PATCH", `/api/v1/proposals/${p2.id}`, { status: "REJECTED" });
  check("DRAFT → REJECTED", r.status === 200 && r.json.data.status === "REJECTED", j(r.json));
  r = await api("PATCH", `/api/v1/proposals/${pUsd.id}`, { status: "ACCEPTED" });
  check("USD teklif kabul (dönüştürülmeden bekliyor)", r.status === 200, j(r.json));

  r = await api("GET", "/api/v1/proposals");
  const funnel = r.json.data.funnel;
  // kabul: p1 + pUsd = 2 · ret: p2 · süresi dolan: pOld → 2 / 4 = %50
  check("huni: açık 0, kabul 2, ret 1, süresi dolan 1, kazanma %50, dönüşen 1", funnel.openCount === 0 && funnel.acceptedCount === 2 && funnel.rejectedCount === 1 && funnel.expiredCount === 1 && funnel.winRate === 50 && funnel.convertedCount === 1 && funnel.acceptedTotalTry === "63000.00", j(funnel));
  r = await api("GET", "/api/v1/proposals?status=EXPIRED");
  check("durum filtresi (EXPIRED)", r.json.data.items.length === 1 && r.json.data.items[0].id === pOld.id, j(r.json));
  r = await api("DELETE", `/api/v1/proposals/${p2.id}`);
  check("dönüştürülmemiş teklif silinir", r.status === 200, j(r.json));

  let pg = await page("/teklifler");
  check("/teklifler 200: huni + 'Yeni Teklif'", pg.status === 200 && pg.html.includes("Kazanma Oranı") && pg.html.includes("Açık Teklif Tutarı") && pg.html.includes("Yeni Teklif") && pg.html.includes(p1.proposalNo));
  pg = await page(`/teklifler/${pUsd.id}`);
  check("teklif önizleme: FİYAT TEKLİFİ + 'Tek Tıkla Faturaya Dönüştür'", pg.status === 200 && pg.html.includes("FİYAT TEKLİFİ") && pg.html.includes("Tek Tıkla Faturaya Dönüştür") && pg.html.includes("Yazdır"));
  pg = await page(`/teklifler/${pUsd.id}`, viewerToken);
  check("İzleyici: önizleme var, dönüştür/durum butonları yok", pg.status === 200 && pg.html.includes("FİYAT TEKLİFİ") && !pg.html.includes("Tek Tıkla Faturaya Dönüştür") && !pg.html.includes("Reddedildi</button>"));
  pg = await page("/teklifler", viewerToken);
  check("İzleyici: 'Yeni Teklif' yok", pg.status === 200 && !pg.html.includes("Yeni Teklif"));
  pg = await page(`/satislar/${invoiceId2}`);
  check("fatura detayında proje + kaynak teklif bağlantısı", pg.status === 200 && pg.html.includes("Kaynak teklif") && pg.html.includes(p1.proposalNo));

  // ===========================================================================
  console.log("V3-2b · Proje kârlılığı");
  // Maliyet: onaylı alış faturası (matrah 3.000) + gider (1.500) ; gelir: dönüşen satış faturası (matrah 12.000)
  r = await api("POST", "/api/v1/invoices", { direction: "ALIS", type: "E_FATURA", contactId: supplier.id, invoiceNumber: `BLT${year}000000011`, issueDate: today, projectId: project.id, items: [{ name: "Sunucu kiralama", quantity: "1", unitPrice: "3000", vatRate: "20" }] });
  const purchaseId = r.json.data?.id;
  check("projeli alış faturası 201", r.status === 201, j(r.json));
  await api("PATCH", `/api/v1/invoices/${purchaseId}`, { status: "ONAYLANDI" });
  r = await api("POST", "/api/v1/expenses", { categoryId: cat.id, netAmount: "1500", vatRate: "20", expenseDate: today, description: "E2E11 proje gideri", projectId: project.id });
  check("projeli gider 201 (DTO'da proje)", r.status === 201 && r.json.data.project?.id === project.id, j(r.json));
  r = await api("POST", "/api/v1/expenses", { categoryId: cat.id, netAmount: "999", vatRate: "20", expenseDate: today, description: "E2E11 projesiz gider" });
  check("projesiz gider (mevcut akış bozulmadı)", r.status === 201 && r.json.data.project === null, j(r.json));
  r = await api("POST", "/api/v1/invoices", { direction: "SATIS", type: "E_ARSIV", contactId: customer.id, issueDate: today, projectId: project.id, items: [{ name: "Ek iş", quantity: "1", unitPrice: "5000", vatRate: "20" }] });
  check("projeli taslak satış faturası (kârlılığa girmez)", r.status === 201, j(r.json));
  r = await api("POST", "/api/v1/expenses", { categoryId: cat.id, netAmount: "10", vatRate: "20", projectId: "cl_baska_sirketin_projesi" });
  check("bilinmeyen proje → 404 (alan hatası)", r.status === 404 && !!r.json.error.fieldErrors?.projectId, j(r.json));

  r = await api("GET", `/api/v1/projects/${project.id}`);
  const f = r.json.data.figures;
  check("net kâr: gelir 12.000 − maliyet 4.500 = 7.500 · marj %62,5", f.revenueTry === "12000.00" && f.invoiceCostTry === "3000.00" && f.expenseCostTry === "1500.00" && f.costTry === "4500.00" && f.profitTry === "7500.00" && f.marginPct === 62.5, j(f));
  check("bütçe gerçekleşme %22,5; 1 taslak bildirildi; kırılım", f.budgetUsedPct === 22.5 && f.overBudget === false && f.draftInvoiceCount === 1 && r.json.data.invoices.length === 3 && r.json.data.expenses.length === 1 && r.json.data.proposals.length === 1, j(r.json.data).slice(0, 300));
  r = await api("GET", "/api/v1/projects");
  check("liste özeti", r.json.data.summary.activeCount === 1 && r.json.data.summary.profitTry === "7500.00" && r.json.data.summary.marginPct === 62.5, j(r.json.data.summary));
  r = await api("PATCH", `/api/v1/projects/${project.id}`, { status: "COMPLETED" }, viewerToken);
  check("İzleyici durum değiştiremez → 403", r.status === 403, String(r.status));
  r = await api("PATCH", `/api/v1/projects/${project.id}`, { status: "COMPLETED" });
  check("proje tamamlandı", r.status === 200 && r.json.data.status === "COMPLETED", j(r.json));

  pg = await page("/projeler");
  check("/projeler 200: kart + bütçe çubuğu", pg.status === 200 && pg.html.includes("E2E11 Acme Web Projesi") && pg.html.includes("Bütçe gerçekleşme") && pg.html.includes("Yeni Proje"));
  pg = await page(`/projeler/${project.id}`);
  check("/projeler/:id: net kâr, marj, kırılım", pg.status === 200 && pg.html.includes("Net Kâr") && pg.html.includes("Kâr Marjı") && pg.html.includes("Maliyet · Giderler") && pg.html.includes("Satış Faturası"));
  pg = await page(`/projeler/${project.id}`, viewerToken);
  check("İzleyici: proje salt okunur", pg.status === 200 && pg.html.includes("Net Kâr") && !pg.html.includes("Alış Faturası</a>"));
  pg = await page(`/satislar/yeni?proje=${project.id}`);
  check("fatura formunda 'Proje (opsiyonel)' alanı", pg.status === 200 && pg.html.includes("Proje (opsiyonel)"));
  pg = await page(`/giderler?proje=${project.id}`);
  // Gider formu dialog içinde (portal, istemcide çizilir): proje seçenekleri ve ön seçili proje istemciye iletilir.
  check("gider formuna projeler + ön seçili proje iletilir (?proje=)", pg.status === 200 && pg.html.includes("initialProjectId") && pg.html.includes(project.id) && pg.html.includes("E2E11 Acme Web Projesi"));

  // ===========================================================================
  console.log("V3-3 · Evrak & sözleşme kasası");
  r = await api("POST", "/api/v1/documents", { title: "Dosyasız", category: "DIGER" });
  check("dosya/bağlantı yok → 422", r.status === 422 && !!r.json.error.fieldErrors?.file, j(r.json));
  r = await api("POST", "/api/v1/documents", { title: "HTTP", category: "DIGER", fileUrl: "http://example.com/x.pdf" });
  check("http bağlantı → 422", r.status === 422, j(r.json));
  r = await upload("/api/v1/documents", Buffer.from("MZ sahte exe"), "sozlesme.pdf", { title: "Sahte", category: "DIGER" });
  check("imzası PDF olmayan dosya → 422", r.status === 422 && /JPG, PNG, WEBP veya PDF/.test(r.json.error.message), j(r.json));
  r = await upload("/api/v1/documents", PDF, "kira-sozlesmesi.pdf", { title: "E2E11 Ofis kira kontratı", category: "KIRA_KONTRATI", contactId: supplier.id, issueDate: addDays(today, -355), expiryDate: addDays(today, 10) }, viewerToken);
  check("İzleyici evrak yükleyemez → 403", r.status === 403, String(r.status));
  r = await upload("/api/v1/documents", PDF, "kira-sozlesmesi.pdf", { title: "E2E11 Ofis kira kontratı", category: "KIRA_KONTRATI", contactId: supplier.id, issueDate: addDays(today, -355), expiryDate: addDays(today, 10) });
  const docSoon = r.json.data;
  check("PDF yüklendi: 10 gün kaldı (EXPIRING)", r.status === 201 && docSoon.expiry.state === "EXPIRING" && docSoon.expiry.daysLeft === 10 && docSoon.fileUrl === `/api/v1/documents/${docSoon.id}/file` && docSoon.contact?.id === supplier.id, j(r.json));
  const stored = await prisma.companyDocument.findUnique({ where: { id: docSoon.id }, select: { fileUrl: true } });
  const abs = path.join(STORAGE, stored.fileUrl.replace("storage:", ""));
  storedFiles.push(abs);
  check("dosya storage/documents altında", stored.fileUrl.startsWith("storage:documents/") && existsSync(abs), stored.fileUrl);
  r = await call("GET", `/api/v1/documents/${docSoon.id}/file`, { as: viewerToken });
  check("İzleyici dosyayı görüntüler (PDF baytları)", r.status === 200 && r.ct.includes("application/pdf") && r.bytes.equals(PDF), `${r.status} ${r.ct}`);
  r = await api("POST", "/api/v1/documents", { title: "E2E11 Acme hizmet sözleşmesi", category: "MUSTERI_SOZLESMESI", contactId: customer.id, fileUrl: "https://example.com/acme-sozlesme.pdf", expiryDate: addDays(today, 60) });
  const docLater = r.json.data;
  check("harici bağlantı: 60 gün (VALID)", r.status === 201 && docLater.isExternal && docLater.expiry.state === "VALID", j(r.json));
  r = await api("POST", "/api/v1/documents", { title: "E2E11 İmza sirküleri", category: "IMZA_SIRKULERI", fileUrl: "https://example.com/imza.pdf", expiryDate: addDays(today, -5) });
  const docExpired = r.json.data;
  check("süresi 5 gün önce dolmuş (EXPIRED)", r.status === 201 && docExpired.expiry.state === "EXPIRED" && docExpired.expiry.label === "5 gün önce doldu", j(r.json));
  r = await api("POST", "/api/v1/documents", { title: "E2E11 Vergi levhası", category: "VERGI_LEVHASI", fileUrl: "https://example.com/levha.pdf" });
  check("süresiz evrak", r.status === 201 && r.json.data.expiry.state === "NONE", j(r.json));

  r = await api("GET", "/api/v1/documents");
  check("istatistik: 4 evrak, 1 yaklaşan, 1 dolmuş; yaklaşan üstte", r.json.data.stats.total === 4 && r.json.data.stats.expiring === 1 && r.json.data.stats.expired === 1 && r.json.data.items[0].id === docSoon.id, j(r.json.data.stats));
  r = await api("GET", "/api/v1/documents?durum=yaklasan");
  check("durum filtresi (yaklaşan)", r.json.data.items.length === 1 && r.json.data.items[0].id === docSoon.id, j(r.json));

  r = await api("GET", "/api/v1/notifications");
  const docN = r.json.data.items.filter((n) => n.kind === "DOCUMENT");
  check("bildirim zili: yaklaşan + yeni dolan evrak (60 gün ve süresiz yok)", docN.length === 2 && docN.some((n) => n.title.includes("Ofis kira kontratı") && n.detail.includes("10 gün kaldı") && n.href.startsWith("/evrak-kasasi")) && docN.some((n) => n.title.startsWith("Süresi doldu") && n.severity === "critical"), j(docN));
  r = await api("GET", "/api/v1/notifications", undefined, viewerToken);
  check("İzleyici de evrak bildirimini görür", r.json.data.items.filter((n) => n.kind === "DOCUMENT").length === 2, j(r.json));

  pg = await page("/evrak-kasasi");
  check("/evrak-kasasi 200: tablo + 'Evrak Yükle'", pg.status === 200 && pg.html.includes("E2E11 Ofis kira kontratı") && pg.html.includes("10 gün kaldı") && pg.html.includes("Evrak Yükle"));
  pg = await page("/evrak-kasasi", viewerToken);
  check("İzleyici: yükleme yok", pg.status === 200 && pg.html.includes("E2E11 Ofis kira kontratı") && !pg.html.includes("Evrak Yükle"));
  pg = await page("/");
  check("menüde 'İş & Operasyon' grubu", pg.status === 200 && pg.html.includes("Teklifler (CRM)") && pg.html.includes("Evrak Kasası") && pg.html.includes("/projeler"));

  r = await api("DELETE", `/api/v1/documents/${docSoon.id}`, undefined, viewerToken);
  check("İzleyici silemez → 403", r.status === 403, String(r.status));
  r = await api("DELETE", `/api/v1/documents/${docSoon.id}`);
  check("evrak silindi + dosya kaldırıldı", r.status === 200 && !existsSync(abs), j(r.json));
  r = await call("GET", `/api/v1/documents/${docSoon.id}/file`);
  check("silinen evrak dosyası → 404", r.status === 404, String(r.status));

  // Proje silinince bağlı belgeler kalır, bağlantı kalkar
  r = await api("DELETE", `/api/v1/projects/${project.id}`);
  const unlinked = await prisma.invoice.count({ where: { companyId, id: { in: [invoiceId2, purchaseId] }, projectId: null } });
  check("proje silindi; faturalar duruyor, bağlantı boşaldı", r.status === 200 && unlinked === 2, j(r.json));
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
    // Yüklenen evrak dosyaları (şirket silinmeden önce anahtarları oku)
    const docs = await prisma.companyDocument.findMany({ where: { companyId, fileUrl: { startsWith: "storage:" } }, select: { fileUrl: true } });
    const { unlink } = await import("node:fs/promises");
    for (const d of docs) await unlink(path.join(STORAGE, d.fileUrl.replace("storage:", ""))).catch(() => undefined);
    for (const f of storedFiles) await unlink(f).catch(() => undefined);
    await prisma.transactionAllocation.deleteMany({ where: { transaction: { companyId } } });
    await prisma.company.delete({ where: { id: companyId } }).then(
      () => console.log("  şirket silindi (teklif, proje, evrak, fatura, gider cascade)"),
      (e) => console.log("  şirket silinemedi:", e.message),
    );
    console.log(`  kalan teklif/proje/evrak/fatura: ${await prisma.proposal.count({ where: { companyId } })}/${await prisma.project.count({ where: { companyId } })}/${await prisma.companyDocument.count({ where: { companyId } })}/${await prisma.invoice.count({ where: { companyId } })}`);
  }
  if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  console.log(`  kalan test kullanıcısı: ${await prisma.user.count({ where: { email: { in: [email, viewerEmail] } } })}`);
  await prisma.$disconnect();
  console.log(`\nSONUÇ: ${pass} başarılı, ${fail} başarısız`);
  process.exit(fail ? 1 : 0);
}

// Şirket kurulum sihirbazı gezinme kilidi: /sirket-olustur'da çıkış ve "Panele Dön" aksiyonları,
// VKN/TCKN çakışma yanıtı, logout'un oturum çerezini silmesi ve /giris ↔ /kayit bağlantıları.
// API + gerçek veritabanı; tüm test kayıtlarını siler.
// Çalıştırma: sunucu açıkken `node tests/e2e/step8.e2e.mjs` (adres: E2E_BASE_URL, varsayılan http://localhost:3123)
import { PrismaClient } from "@prisma/client";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3123";
const prisma = new PrismaClient();

let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
};
const j = (x) => JSON.stringify(x);

function makeTckn() {
  const d = [1 + Math.floor(Math.random() * 9), ...Array.from({ length: 8 }, () => Math.floor(Math.random() * 10))];
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  d.push((((odd * 7 - even) % 10) + 10) % 10);
  d.push(d.reduce((a, b) => a + b, 0) % 10);
  return d.join("");
}

const call = async (method, path, { body, token } = {}) => {
  const res = await fetch(BASE + path, {
    method,
    redirect: "manual",
    headers: {
      ...(body !== undefined && { "content-type": "application/json" }),
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get("content-type") ?? "";
  return { status: res.status, json: ct.includes("json") ? await res.json() : null };
};
const page = async (path, token) => {
  const res = await fetch(BASE + path, { redirect: "manual", headers: token ? { cookie: `session=${token}` } : {} });
  return { status: res.status, location: res.headers.get("location"), html: await res.text() };
};

const stamp = Date.now();
const ownerEmail = `e2e8-owner-${stamp}@test.invalid`;
const newbieEmail = `e2e8-newbie-${stamp}@test.invalid`;
const userIds = [];
const companyIds = [];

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
  console.log("Hazırlık");
  const owner = await register(ownerEmail, "E2E Sahip");
  const newbie = await register(newbieEmail, "E2E Yeni");
  const tckn = makeTckn();
  let r = await createCompany(owner.token, { name: "E2E8 Şahıs", type: "SAHIS", taxNumber: tckn, taxOffice: "Kadıköy" });
  check("sahibin şirketi oluşturuldu", r.status === 201, j(r.json));

  console.log("Şirketi olmayan kullanıcı: sihirbaz kilidi");
  let pg = await page("/", newbie.token);
  // Panel kabuğu stream edildiği için redirect HTTP 3xx değil, akış içinde istemci yönlendirmesi olabilir.
  const toWizard = (pg.status >= 300 && pg.status < 400 && (pg.location ?? "").includes("/sirket-olustur")) || (pg.status === 200 && pg.html.includes("/sirket-olustur") && pg.html.includes("NEXT_REDIRECT"));
  check("panel → /sirket-olustur yönlendirmesi", toWizard, `${pg.status} ${pg.location}`);
  pg = await page("/giris", newbie.token);
  check("oturum açıkken /giris → / (çıkış butonu bu yüzden gerekli)", pg.status >= 300 && pg.status < 400, `${pg.status} ${pg.location}`);
  {
    // Eski bir /giris sekmesinden gelen giriş action'ı (POST) yönlendirilmemeli: aksi halde istemci
    // "An unexpected response was received from the server" hatası verir.
    const post = await fetch(BASE + "/giris", { method: "POST", redirect: "manual", headers: { cookie: `session=${newbie.token}`, "next-action": "e2e-sahte" } });
    check("oturum açıkken POST /giris (server action) yönlendirilmez", post.status < 300 || post.status >= 400, String(post.status));
  }
  pg = await page("/sirket-olustur", newbie.token);
  check("/sirket-olustur 200", pg.status === 200, String(pg.status));
  check("üst çubuk + alt gezinme: 'Farklı Hesapla Giriş Yap' (2 adet)", (pg.html.match(/Farklı Hesapla Giriş Yap/g) ?? []).length >= 2);
  check("alt gezinme: giriş yapılan e-posta gösteriliyor", pg.html.includes(newbieEmail) && pg.html.includes("olarak giriş yaptınız"));
  check("şirketi yokken 'Panele Dön' gösterilmez", !pg.html.includes("Panele Dön"));

  console.log("Şirketi olan kullanıcı");
  pg = await page("/sirket-olustur", owner.token);
  check("'Panele Dön' görünür ve / adresine gider", pg.html.includes("Panele Dön") && /href="\/"[^>]*>(?:(?!<\/a>).)*Panele Dön/s.test(pg.html));

  console.log("VKN/TCKN çakışması");
  r = await createCompany(newbie.token, { name: "E2E8 Kopya", type: "SAHIS", taxNumber: tckn, taxOffice: "Kadıköy" });
  check("aynı TCKN → 409 CONFLICT", r.status === 409 && r.json?.error?.code === "CONFLICT", j(r.json));
  check("mesaj: 'zaten mevcut' + davet önerisi", /zaten mevcut/.test(r.json?.error?.message ?? "") && /davet/.test(r.json?.error?.message ?? ""), j(r.json));
  check("alan hatası taxNumber'da (sihirbaz 2. adıma döner)", !!r.json?.error?.fieldErrors?.taxNumber?.[0], j(r.json));

  console.log("Çıkış (POST /api/v1/auth/logout)");
  const res = await fetch(BASE + "/api/v1/auth/logout", { method: "POST", headers: { cookie: `session=${newbie.token}` } });
  const setCookie = res.headers.getSetCookie?.() ?? [res.headers.get("set-cookie") ?? ""];
  const sessionCleared = setCookie.some((c) => /^session=;/.test(c) || (/^session=/.test(c) && /(Max-Age=0|Expires=Thu, 01 Jan 1970)/i.test(c)));
  check("200 + session çerezi siliniyor", res.status === 200 && sessionCleared, `${res.status} ${j(setCookie)}`);
  pg = await page("/giris");
  check("çerezsiz /giris 200", pg.status === 200, String(pg.status));

  console.log("/giris ↔ /kayit");
  check("/giris → /kayit bağlantısı", pg.html.includes('href="/kayit"') && pg.html.includes("Ücretsiz kayıt olun"));
  pg = await page("/kayit");
  check("/kayit 200 + /giris bağlantısı", pg.status === 200 && pg.html.includes('href="/giris"') && pg.html.includes("Giriş yapın"));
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
  if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  console.log(`  kalan test kullanıcısı: ${await prisma.user.count({ where: { email: { in: [ownerEmail, newbieEmail] } } })}`);
  await prisma.$disconnect();
  console.log(`\nSONUÇ: ${pass} başarılı, ${fail} başarısız`);
  process.exit(fail ? 1 : 0);
}

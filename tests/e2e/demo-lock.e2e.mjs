// Demo vitrin kilidi (YERNEX_DEMO_LOCK=true) uçtan uca testi — AYRI demo veritabanına bağlı sunucuya karşı çalışır.
// Kayıt / yeni şirket / şifre değişikliği / Üstün Göz kapalı; demo hesabı tüm modülleri gezebilir ve kayıt girebilir.
// Çalıştırma: demo sunucusu açıkken `node tests/e2e/demo-lock.e2e.mjs` (E2E_BASE_URL, varsayılan http://localhost:3124)
// Kendi oluşturduğu test carisini siler; demo verisine başka dokunmaz.
const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3124";
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
};
const j = (x) => JSON.stringify(x)?.slice(0, 400);
let token, companyId;
const api = async (method, p, body, headers = {}) => {
  const res = await fetch(BASE + p, {
    method,
    redirect: "manual",
    headers: { ...(body && { "content-type": "application/json" }), ...(token && { authorization: `Bearer ${token}` }), ...(companyId && { "x-company-id": companyId }), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get("content-type") ?? "";
  return { status: res.status, location: res.headers.get("location"), json: ct.includes("json") ? await res.json() : null };
};
const page = async (p, auth = true) => {
  const res = await fetch(BASE + p, { redirect: "manual", headers: auth ? { cookie: `session=${token}; active_company=${companyId}` } : {} });
  return { status: res.status, location: res.headers.get("location") ?? "", html: await res.text() };
};

try {
  console.log("Giriş ekranı ve kayıt");
  let r = await page("/giris", false);
  check("/giris: 'Örnek Şirket Hesabıyla Hızlı Giriş Yap' var, kayıt linki yok", r.status === 200 && r.html.includes("Örnek Şirket Hesabıyla Hızlı Giriş Yap") && !r.html.includes("Ücretsiz kayıt olun"), String(r.status));
  r = await page("/kayit", false);
  check("/kayit → /giris yönlendirmesi", r.status >= 300 && r.status < 400 && r.location.includes("/giris"), `${r.status} ${r.location}`);
  r = await api("POST", "/api/v1/auth/register", { name: "Yabancı", email: `x-${Date.now()}@test.invalid`, password: "Test12345", passwordConfirm: "Test12345" });
  check("kayıt API → 403", r.status === 403, j(r.json));
  r = await api("POST", "/api/v1/auth/login", { email: "baska@ornek.com", password: "Demo2026!" });
  check("demo dışı hesapla giriş → 401", r.status === 401, j(r.json));
  r = await api("POST", "/api/v1/auth/login", { email: "demo@yernex.app", password: "yanlis-sifre" });
  check("yanlış şifre → 401", r.status === 401, j(r.json));
  r = await api("POST", "/api/v1/auth/login", { email: "demo@yernex.app", password: "Demo2026!" });
  token = r.json?.data?.token;
  check("demo hesabıyla giriş", r.status === 200 && !!token, j(r.json));

  r = await api("GET", "/api/v1/auth/me");
  const companies = r.json?.data?.companies ?? [];
  companyId = companies[0]?.id;
  check("tek şirket: YERNEX Demo Teknoloji A.Ş. (OWNER), isSuperAdmin false", r.status === 200 && companies.length === 1 && companies[0].name === "YERNEX Demo Teknoloji A.Ş." && companies[0].role === "OWNER" && r.json.data.user.isSuperAdmin === false, j(r.json));

  console.log("Üstün Göz kilidi");
  r = await page("/admin");
  check("/admin → 403", r.status === 403, String(r.status));
  r = await page("/admin/sirketler/x");
  check("/admin/* → 403", r.status === 403, String(r.status));
  for (const p of ["/api/v1/admin/overview", "/api/v1/admin/users", "/api/v1/admin/companies"]) {
    r = await api("GET", p);
    check(`${p} → 403`, r.status === 403, String(r.status));
  }

  console.log("Şirket / şifre koruması");
  r = await api("POST", "/api/v1/companies", { name: "Yeni A.Ş.", type: "LIMITED", taxNumber: "1234567890", taxOffice: "Kadıköy", mersisNo: "0123456789012345", tradeRegistryNo: "1" });
  check("yeni şirket API → 403", r.status === 403, j(r.json));
  r = await page("/sirket-olustur");
  check("/sirket-olustur → / yönlendirmesi", r.status >= 300 && r.status < 400 && !r.location.includes("sirket-olustur"), `${r.status} ${r.location}`);
  r = await api("POST", "/api/v1/auth/change-password", { currentPassword: "Demo2026!", password: "Baska2026!x", passwordConfirm: "Baska2026!x" });
  check("şifre değişikliği API → 403", r.status === 403, j(r.json));
  r = await page("/sifre-degistir");
  check("/sifre-degistir → yönlendirme", r.status >= 300 && r.status < 400, `${r.status} ${r.location}`);
  r = await api("GET", "/api/v1/contacts", undefined, { "x-company-id": "cl_baska_sirket" });
  check("başka şirket kimliği → 403/404", r.status === 403 || r.status === 404, String(r.status));
  r = await api("POST", "/api/v1/auth/login", { email: "demo@yernex.app", password: "Demo2026!" });
  check("şifre hâlâ Demo2026!", r.status === 200, String(r.status));

  console.log("Tüm modüller açık");
  for (const p of ["/", "/satislar", "/satislar?yon=tekrarlayan", "/giderler", "/cariler", "/kasa-banka", "/vergi-takvimi", "/raporlar", "/pazar-analizi", "/risk-raporlari", "/teklifler", "/projeler", "/evrak-kasasi", "/ekip", "/simulasyon", "/ayarlar"]) {
    r = await page(p);
    check(`${p} 200`, r.status === 200 && !r.html.includes("Sistem Yönetimi (Üstün Göz)"), String(r.status));
  }
  r = await page("/");
  check("menüde Üstün Göz yok, 'Yeni şirket ekle' yok", !r.html.includes("Üstün Göz") && !r.html.includes("Yeni şirket ekle"), "");

  console.log("Test kaydı girilebilir");
  r = await api("POST", "/api/v1/contacts", { type: "MUSTERI", name: "Demo Test Carisi (otomatik test)", taxNumber: "1234567890", taxOffice: "Kadıköy" });
  const cid = r.json?.data?.id;
  check("demo kullanıcısı cari ekleyebilir", r.status === 201 && !!cid, j(r.json));
  if (cid) {
    r = await api("DELETE", `/api/v1/contacts/${cid}`);
    check("test carisi silindi", r.status === 200, j(r.json));
  }
  r = await api("POST", "/api/v1/simulation", { newHires: 1, withComment: true });
  check("simülatör + çevrimdışı AI yorumu", r.status === 200 && r.json.data.comment?.source === "rules", j(r.json?.data?.comment));
} catch (e) {
  fail++;
  console.error("HATA:", e);
} finally {
  console.log(`\nSONUÇ: ${pass} başarılı, ${fail} başarısız`);
  process.exit(fail ? 1 : 0);
}

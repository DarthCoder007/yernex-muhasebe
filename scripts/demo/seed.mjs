// DEMO test verisi: 1 kullanıcı, 1 Limited Şirket (geçerli VKN), 3 cari, 2 satış faturası, 2 gider.
// Uygulamanın kendi API'si üzerinden oluşturur (vergi/tutar hesapları gerçek akıştan geçer).
// Önce eski demo verisini siler, yani tekrar çalıştırılabilir. Tüm adlar "DEMO-" ile başlar.
// Çalıştırma: sunucu açıkken `npm run demo:seed` (adres: DEMO_BASE_URL, varsayılan http://localhost:3000)
import { PrismaClient } from "@prisma/client";
import { DEMO_EMAIL, cleanDemo } from "./clean.mjs";

const BASE = process.env.DEMO_BASE_URL ?? "http://localhost:3000";
const PASSWORD = "Demo12345";
const prisma = new PrismaClient();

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
  let rem = 0;
  for (const ch of bban + "292700") rem = (rem * 10 + Number(ch)) % 97;
  return "TR" + String(98 - rem).padStart(2, "0") + bban;
}
const mersis = () => "0" + Array.from({ length: 15 }, () => Math.floor(Math.random() * 10)).join("");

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
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(json)}`);
  return json.data;
}

try {
  console.log("Eski DEMO verisi temizleniyor…");
  await cleanDemo(prisma);

  console.log("DEMO verisi oluşturuluyor…");
  const reg = await api("POST", "/api/v1/auth/register", {
    name: "DEMO- Test Kullanıcısı", email: DEMO_EMAIL, password: PASSWORD, passwordConfirm: PASSWORD,
  });
  token = reg.token;

  const vkn = makeVkn();
  const company = await api("POST", "/api/v1/companies", {
    name: "DEMO- Örnek Teknoloji Ltd. Şti.", type: "LIMITED", taxNumber: vkn, taxOffice: "Kadıköy",
    mersisNo: mersis(), tradeRegistryNo: "DEMO-123456", capital: "50000",
    partners: [
      { kind: "ORTAK", name: "DEMO- Ortak Bir", sharePercent: "60" },
      { kind: "ORTAK", name: "DEMO- Ortak İki", sharePercent: "40" },
    ],
  });
  companyId = company.id;
  console.log(`  şirket: ${company.name} (VKN ${vkn})`);

  const efMusteri = await api("POST", "/api/v1/contacts", {
    type: "MUSTERI", name: "DEMO- Anadolu Yazılım A.Ş.", taxNumber: makeVkn(), taxOffice: "Kozyatağı", isEInvoiceUser: true,
  });
  const musteri = await api("POST", "/api/v1/contacts", { type: "MUSTERI", name: "DEMO- Ege Danışmanlık" });
  const tedarikci = await api("POST", "/api/v1/contacts", {
    type: "TEDARIKCI", name: "DEMO- Kırtasiye Tedarik Ltd.", taxNumber: makeVkn(), taxOffice: "Şişli",
  });

  // Fatura 1: vadesi geçmiş (Ctrl+K → "gecikmiş alacaklar" sorgusunda görünür)
  const inv1 = await api("POST", "/api/v1/invoices", {
    direction: "SATIS", type: "E_FATURA", contactId: efMusteri.id, issueDate: "2026-11-01", dueDate: "2026-11-15",
    notes: "DEMO- örnek fatura",
    items: [{ name: "DEMO- Yazılım danışmanlığı", quantity: "10", unitPrice: "1500", vatRate: 20 }],
  });
  const inv2 = await api("POST", "/api/v1/invoices", {
    direction: "SATIS", type: "E_ARSIV", contactId: musteri.id, issueDate: "2026-12-01", dueDate: "2026-12-31",
    notes: "DEMO- örnek fatura",
    items: [
      { name: "DEMO- Web sitesi tasarımı", quantity: "1", unitPrice: "12000", vatRate: 20 },
      { name: "DEMO- Eğitim", quantity: "2", unitPrice: "2500", vatRate: 10 },
    ],
  });
  for (const id of [inv1.id, inv2.id]) await api("PATCH", `/api/v1/invoices/${id}`, { status: "ONAYLANDI" });
  console.log("  2 satış faturası (onaylı)");

  const cats = await api("GET", "/api/v1/expense-categories");
  const pick = (re) => cats.find((c) => re.test(c.name)) ?? cats.find((c) => !c.isKkegDefault);
  const banka = await api("POST", "/api/v1/accounts", {
    name: "DEMO- Banka TL", type: "BANKA", currency: "TRY", bankName: "DEMO Bank", iban: makeIban(), openingBalance: "100000",
  });
  console.log("  banka hesabı (açılış 100.000 TL)");
  await api("POST", "/api/v1/expenses", {
    categoryId: pick(/kırtasiye|ofis/i).id, contactId: tedarikci.id, description: "DEMO- Ofis kırtasiye alımı",
    documentNumber: "DEMO-0001", expenseDate: "2026-11-20", netAmount: "2500", vatRate: 20, stopajRate: "0",
    paidNow: true, paymentAccountId: banka.id,
  });
  await api("POST", "/api/v1/expenses", {
    categoryId: pick(/kira/i).id, description: "DEMO- Aralık ofis kirası", documentNumber: "DEMO-0002",
    expenseDate: "2026-12-01", dueDate: "2026-12-10", netAmount: "20000", vatRate: 20, stopajRate: "0",
  });
  console.log("  2 gider kaydı");

  console.log(`\nHAZIR → ${BASE}/giris\n  e-posta: ${DEMO_EMAIL}\n  şifre:   ${PASSWORD}`);
} finally {
  await prisma.$disconnect();
}

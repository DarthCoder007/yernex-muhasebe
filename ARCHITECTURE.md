# YERNEX · Mimari Harita (System Outline)

> Startup ve KOBİ'ler için akıllı ön muhasebe — *by Shevodesign*
> Son güncelleme: 06.12.2026 · `master` = `gelistirme` · V1 (Adım 1–8) + **V2.0** (şirket türleri, Üstün Göz, vergi takvimi, YERNEX AI canlı bağlamı)

---

## 1. Genel Bakış

```
Tarayıcı / (ileride) Masaüstü kabuğu
        │  HTTPS · httpOnly oturum çerezi (JWT, jose)
        ▼
┌───────────────────────── Next.js 16 (Node runtime) ─────────────────────────┐
│  src/proxy.ts        → iyimser oturum kontrolü (yalnızca sayfa rotaları)    │
│  app/(…)/page.tsx    → Server Components + Cache Components (PPR, Suspense) │
│  app/(…)/actions.ts  → Server Actions (formlar)            ┐                │
│  app/api/v1/**       → REST route handler'ları ({data}/{error}) ┤           │
│                                                             ▼                │
│  src/services/*      → İŞ MANTIĞI (tek doğruluk kaynağı, yetki + doğrulama) │
│  src/lib/*           → para, kur, doğrulama şemaları, auth, depolama         │
└──────────────┬───────────────────────┬───────────────────┬───────────────────┘
               ▼                       ▼                   ▼
     PostgreSQL (Supabase)      storage/ (fiş dosyaları)   Dış servisler
     Prisma 6 ORM               yerel FS, yetkili API ile   · TCMB kurları (XML)
                                sunulur                     · Anthropic API (opsiyonel)
```

**Temel ilkeler**
- **API-first:** Server Action'lar ve `/api/v1` aynı servis fonksiyonlarını çağırır; iş kuralı UI'da değil `src/services`'tedir.
- **Para asla Float değildir:** DB'de `Decimal(15,2)` / kurlar `Decimal(18,6)`, uygulamada `decimal.js` (`src/lib/money.ts`).
- **Çok şirketli (multi-tenant):** Her iş kaydı `companyId` taşır; her servis çağrısı `authorize(actor, "read" | "write")` ile üyelik + rol doğrular.
- **Roller:** `OWNER` · `ADMIN` · `ACCOUNTANT` (yazabilir) · `VIEWER` (salt okunur).
- **Sistem rolü (V2):** `User.isSuperAdmin` → Üstün Göz (`/admin`). Şirket rolünden bağımsızdır; şirket verisine yalnızca **salt okunur** denetim erişimi verir.
- **V3.0 Business OS:** muhasebe çekirdeği üzerinde İş & Operasyon (teklif, proje, evrak, ekip & maliyet) ve Strateji (pazar, risk, hedefler & What-If) modülleri, aynı servis/yetki kurallarıyla — özet §11.10.

## 2. Teknoloji Yığını

| Katman | Seçim |
|---|---|
| Çatı | Next.js 16.4 (App Router, `cacheComponents`, `partialPrefetching`), React 19.3 |
| Dil | TypeScript 5 (strict) |
| UI | Tailwind CSS v4, shadcn/ui (Base UI tabanlı — `render` prop), lucide-react, sonner, next-themes, framer-motion (`components/motion`) |
| Veri | Prisma 6 + PostgreSQL (Supabase) |
| Auth | Kendi JWT oturumu (`jose`, HS256) + `bcryptjs` |
| Doğrulama | Zod 4 (`src/lib/validations`) |
| Rapor | ExcelJS (XLSX), CSV |
| AI | `@anthropic-ai/sdk` (yapılandırılmış çıktı, varsayılan `claude-sonnet-5-5`) + kural tabanlı Türkçe çözümleyici |
| Masaüstü | Electron 45 + electron-builder (NSIS + portable) |
| Test | Vitest (unit) + Node `.mjs` E2E betikleri |

## 3. Dizin Yapısı

```
on-muhasebe/
├─ prisma/
│  ├─ schema.prisma            # 13 model, 12 enum
│  └─ migrations/              # init, invoice_series, v2_company_types_admin_tax_calendar
├─ electron/                   # main.mjs (hibrit başlatma, bildirimler) — §10.6
├─ scripts/
│  ├─ desktop/                 # standalone hazırlama, after-pack, .env kopyalama, ikon
│  └─ demo/                    # dev.mjs (AI çevrimdışı dev sunucu), seed.mjs, clean.mjs — §11.5
├─ src/
│  ├─ proxy.ts                 # Next 16 "proxy" (eski middleware) + /admin için gerçek 403
│  ├─ app/
│  │  ├─ layout.tsx            # kök: fontlar (Geist), metadata (YERNEX), ThemeProvider
│  │  ├─ globals.css           # tema token'ları (OKLCH), yx-lift / yx-rise yardımcıları
│  │  ├─ (auth)/               # /giris, /kayit + actions.ts
│  │  ├─ (onboarding)/         # /sirket-olustur (türe göre dinamik sihirbaz), /sifre-degistir (zorunlu)
│  │  ├─ forbidden.tsx         # forbidden() sayfası (authInterrupts)
│  │  ├─ (dashboard)/          # oturum + aktif şirket gerektiren uygulama kabuğu
│  │  │  ├─ layout.tsx         # Sidebar · Header · AiAssistantProvider · QuickDock
│  │  │  ├─ page.tsx           # Genel Bakış (KPI'lar, gelir-gider grafiği)
│  │  │  ├─ satislar/          # liste, /yeni, /[id] (fatura belgesi)
│  │  │  ├─ giderler/          # liste + gider dialog'u
│  │  │  ├─ cariler/           # liste, /[id] (ekstre)
│  │  │  ├─ kasa-banka/        # hesaplar, hareketler, virman
│  │  │  ├─ raporlar/          # mali müşavir raporu, dışa aktarım
│  │  │  ├─ vergi-takvimi/     # yükümlülük listesi + "Ödendi" işaretleme
│  │  │  ├─ admin/             # Üstün Göz: KPI, kullanıcılar, şirketler, /sirketler/[id] denetim
│  │  │  └─ ayarlar/           # şirket profili formu (tür, ortaklar, sermaye)
│  │  └─ api/v1/**             # REST uç noktaları (bkz. §6)
│  ├─ services/                # iş mantığı (bkz. §5)
│  ├─ lib/
│  │  ├─ ai/                   # intent-parser, prefill-store, types
│  │  ├─ tax/                  # tax-calendar (saf: tatil/hafta sonu kaydırma), income-tax
│  │  ├─ company-types.ts      # 4 tür meta verisi, LTD/AS → LIMITED/ANONIM normalizasyonu
│  │  ├─ api/handler.ts        # withActor, readBody, hata → HTTP eşlemesi
│  │  ├─ auth/                 # jwt, password, session
│  │  ├─ validations/          # zod şemaları (tax-id, iban, invoice, expense…)
│  │  ├─ money.ts · fx.ts · report-calc.ts · num-to-words-tr.ts
│  │  ├─ storage.ts            # fiş dosyaları (imza kontrolü, 5 MB)
│  │  ├─ active-company.ts     # aktif şirket çerezi
│  │  └─ prisma.ts · errors.ts (ServiceError) · labels.ts
│  └─ components/              # bkz. §7
├─ storage/                    # yüklenen fişler (git'te yok)
└─ tests/
   ├─ unit/                    # 155 test (vergi motoru, rapor, AI çözümleyici, V2…)
   └─ e2e/                     # step3–8: 352 kontrol, canlı sunucuya karşı
```

## 4. Veri Modeli (Prisma)

```
User ──< CompanyMember >── Company
                              │
      ┌───────────┬───────────┼──────────────┬────────────────┐
      ▼           ▼           ▼              ▼                ▼
   Contact     Account     Invoice ──< InvoiceItem    ExpenseCategory
      │           │           │                              │
      │           │           │                           Expense
      │           ▼           │                              │
      └──────> Transaction ───┴── TransactionAllocation ─────┘
               (TAHSILAT/ODEME/VIRMAN)   (ödeme ↔ belge eşleştirme)
```

| Model | Rol | Önemli kısıtlar |
|---|---|---|
| `User` | Giriş yapan kişi | e-posta benzersiz |
| `Company` | Kiracı (ŞAHIS/LTD/AŞ), VKN/TCKN, adres | — |
| `CompanyMember` | Kullanıcı ↔ şirket + `MemberRole` | `@@unique(userId, companyId)` |
| `Contact` | Cari (MÜŞTERİ/TEDARİKÇİ/HER_İKİSİ), VKN/TCKN, e-Fatura mükellefi | `@@unique(companyId, taxNumber)` |
| `Account` | KASA / BANKA / KREDİ_KARTI / POS, döviz, IBAN | — |
| `Invoice` + `InvoiceItem` | SATIŞ/ALIŞ; E_FATURA/E_ARŞİV/İHRACAT/PROFORMA; KDV, tevkifat, kur | `@@unique(companyId, direction, contactId, invoiceNumber)` |
| `ExpenseCategory` | 14 varsayılan kategori, KKEG varsayılanı | `@@unique(companyId, name)` |
| `Expense` | Gider/fiş, KKEG, ödeme durumu, fiş dosyası | — |
| `Transaction` | Para hareketi; bakiye değişimi bunun üzerinden | — |
| `TransactionAllocation` | Bir hareketin hangi fatura/gideri ne kadar kapattığı | `onDelete: Restrict` belgelere |
| `CompanyPartner` (V2) | Ortak / yönetim kurulu üyesi (`PartnerKind`), pay oranı | ortak payları toplamı %100 |
| `TaxObligationStatus` (V2) | Vergi takvimi yükümlülüğünün "Ödendi" kaydı | `@@unique(companyId, key)` — ör. `KDV:2026-11` |
| `AdminAuditLog` (V2) | Üstün Göz işlemleri (askıya alma, geçici şifre, yetki) | aktör + hedef kullanıcı |

V2 alan eklemeleri: `Company.type` = `CompanyType` (`SAHIS` · `LIMITED` · `ANONIM` · `ORTAKLIK`; eski `LTD`/`AS` migration'da yeniden adlandırıldı), `Company.capital`; `User.isActive` (askıya alma), `isSuperAdmin`, `mustChangePassword` (geçici şifre), `passwordChangedAt` (eski oturumları geçersiz kılar), `lastSeenAt`.

Durum makineleri: `InvoiceStatus` TASLAK → ONAYLANDI → KISMI_ODENDI → ODENDI (veya IPTAL); `ExpenseStatus` ODENMEDI → KISMI_ODENDI → ODENDI (veya IPTAL).

## 5. Servis Katmanı (`src/services`)

| Dosya | Sorumluluk / dışa açılanlar |
|---|---|
| `context.ts` | `authorize(actor, mode)` → rol; `parseOrThrow`, Zod hata → alan hataları |
| `auth.service.ts` | `registerUser`, `authenticateUser` |
| `company.service.ts` | şirket listesi/profili, `assertMembership`, `createCompanyForUser` (varsayılan kategoriler + kasa) |
| `contact.service.ts` | CRUD, seçenek listesi, `getContactStatement` (cari ekstre) |
| `account.service.ts` | hesap listesi, bakiye özeti, hesap oluşturma |
| `transaction.service.ts` | hareketler, `createTransfer` (virman), `recordPaymentTx` / `reversePaymentTx` (atomik) |
| `invoice.service.ts` | fatura CRUD, durum geçişleri, `addInvoicePayment`, istatistikler |
| `expense.service.ts` | gider CRUD, ödeme, fiş dosyası, kategori listesi |
| `tax-engine.ts` | **saf** KDV / tevkifat / satır & belge hesapları (Decimal) |
| `exchange-rate.service.ts` | TCMB `today.xml` (4 sn zaman aşımı, önbellek, örnek kura geri düşüş) |
| `report.service.ts` | dashboard, mali müşavir raporu, KDV özeti, vadesi geçenler, nakit tahmini, KKEG |
| `report-export.ts` | CSV / XLSX üretimi |
| `ai-assistant.service.ts` | `runAssistant`: niyet → yanıt + form ön doldurma aksiyonu; VIEWER koruması |
| `ai-llm.ts` | Claude çağrısı (`messages.parse` + Zod şeması), hata/ret → kural modu; `llmEnabled()` `YERNEX_AI_OFFLINE` anahtarına uyar |
| `ai-context.service.ts` (V2) | `buildAiCompanyContext`: sistem prompt'una canlı şirket özeti |
| `company-insights.service.ts` (V2) | türe göre gelir/kurumlar vergisi ve kâr dağıtımı içgörüleri |
| `tax-calendar.service.ts` (V2) | `getTaxCalendar`, `setTaxObligationStatus`, `getNotifications` |
| `admin.service.ts` (V2) | `requireSuperAdmin`, genel bakış, kullanıcı/şirket listeleri, askıya alma, geçici şifre, denetim |

**Hata sözleşmesi:** `ServiceError(code)` → `VALIDATION` 422 · `UNAUTHORIZED` 401 · `FORBIDDEN` 403 · `NOT_FOUND` 404 · `CONFLICT` 409.

## 6. REST API (`/api/v1`)

Zarf: başarı `{ data }`, hata `{ error: { code, message, fieldErrors? } }`. Tümü oturum çereziyle çalışır, aktif şirket çerezden okunur.

| Uç nokta | Metotlar |
|---|---|
| `/auth/register` · `/auth/login` · `/auth/logout` | POST |
| `/auth/me` | GET |
| `/companies` | GET, POST |
| `/contacts` · `/contacts/[id]` | GET, POST · GET, PATCH, DELETE |
| `/contacts/[id]/statement` | GET |
| `/accounts` | GET, POST |
| `/transactions` · `/transactions/transfer` | GET · POST |
| `/invoices` · `/invoices/[id]` | GET, POST · GET, PATCH, DELETE |
| `/invoices/[id]/payments` | POST |
| `/expenses` · `/expenses/[id]` | GET, POST · GET, DELETE |
| `/expenses/[id]/payments` · `/expenses/[id]/receipt` | POST · GET (dosya) |
| `/expense-categories` | GET |
| `/exchange-rates` | GET |
| `/reports/dashboard` · `/reports/accountant` · `/reports/export` | GET |
| `/ai-assistant` | POST `{ message, command? }` |
| `/auth/change-password` (V2) | POST |
| `/company` · `/company/insights` (V2) | GET, PATCH · GET |
| `/tax-calendar` · `/notifications` (V2) | GET, POST · GET |
| `/admin/overview` · `/admin/users` · `/admin/companies` (V2) | GET |
| `/admin/users/[id]` · `/admin/users/[id]/reset-password` (V2) | PATCH · POST |
| `/admin/companies/[id]/audit` (V2) | GET |

`/admin/**` uç noktaları süper admin değilse 403 döner (`requireSuperAdmin`).

## 7. UI Bileşenleri (`src/components`)

```
components/
├─ ui/          # shadcn (Base UI): button, card, dialog, sheet, select, combobox, table, tabs…
├─ layout/      # app-sidebar, app-header, mobile-nav, quick-dock, company-switcher,
│               # nav-items/nav-links, page-header, list-toolbar, pagination, fx-badge, user-menu
├─ brand.tsx    # BRAND sabitleri + BrandLogo (logoSrc ile SVG/PNG'ye hazır)
├─ ai/          # ai-assistant (Provider + Sheet + Ctrl+K), ai-filled-badge
├─ invoices/    # invoice-form (AI ön doldurma), invoice-document (yazdırma), invoice-actions
├─ expenses/    # expense-form-dialog, delete-expense-button
├─ contacts/    # contact-form-dialog, contacts-toolbar, delete-contact-button
├─ accounts/    # account-form-dialog, transfer-dialog
├─ finance/     # amounts, payment-dialog, status-badges
├─ forms/       # field, form-alert, money-input (TR biçimli tutar)
├─ dashboard/   # income-expense-chart
├─ reports/     # export-buttons, period-picker
├─ company/     # company-type-notes, partners-editor (V2)
├─ tax/         # tax-calendar-list, company-insights-card (V2)
└─ motion/      # framer-motion sarmalayıcıları: sayfa geçişi, kademeli giriş, whileTap (V2)
```

**Tema:** Renkler `globals.css` içinde `:root` / `.dark` OKLCH token'ları olarak tanımlı (shadcn sözleşmesi: `--background`, `--primary`, `--card`, `--ring`…). Tema değişikliği bileşen koduna dokunmadan token + yardımcı sınıf (`yx-*`) katmanında yapılır.

**AI ön doldurma akışı:** `ai-assistant` → `POST /api/v1/ai-assistant` → `action` → `queuePrefill()` (`lib/ai/prefill-store`, 15 sn TTL) → `router.push(route)` → hedef dialog/form `useAiPrefill(kind)` ile açılır ve doldurulur.

## 8. Test & Kalite Kapıları

| Komut | Kapsam |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (next config) |
| `npm test` | Vitest — 274 unit test |
| `npm run test:e2e` | 619 kontrol (step3: 53 · step4: 92 · step5: 55 · step6: 58 · step7: 78 · step8: 16 sihirbaz gezinmesi / çıkış · step9: 45 pazar analizi + risk raporları · step10: 78 fiş tarama + ekstre içe aktarma + tekrarlayan fatura · step11: 77 teklif → fatura, proje kârlılığı, evrak kasası · step12: 67 bordro maliyeti + mükerrer bordro, izinler, What-If runway, hedefler, geçmiş kaydı projeye bağlama); `localhost:3123`'te çalışan sunucu gerektirir (`E2E_BASE_URL` ile değişir), kendi `e2e-…@test.invalid` verisini temizler (`E2E_KEEP=1` hariç). Supabase (Tokyo) gecikmesiyle ~10+ dk sürer; sunucuyu `YERNEX_AI_OFFLINE=1` ile başlatmak AI kredisi harcamaz |
| `npm run build` | üretim derlemesi (uyarısız) |
| `node tests/e2e/demo-lock.e2e.mjs` | 38 kontrol — demo kilidi (`test:e2e`'ye dahil değil). Kilit açık sunucu + demo veritabanı ister (`E2E_BASE_URL`, varsayılan `localhost:3124`); oluşturduğu test carisini siler |

## 9. Ortam Değişkenleri

| Değişken | Zorunlu | Açıklama |
|---|---|---|
| `DATABASE_URL` | evet | PostgreSQL bağlantısı |
| `AUTH_SECRET` | evet | JWT imzalama anahtarı |
| `ANTHROPIC_API_KEY` | hayır | boşsa AI asistan kural modunda çalışır |
| `AI_MODEL` | hayır | varsayılan `claude-sonnet-5-5` |
| `YERNEX_AI_OFFLINE` | hayır | `1`/`true`/`yes` → Anthropic'e hiç istek atılmaz, kural tabanlı yanıt (demo/test) |
| `SUPER_ADMIN_EMAIL` | hayır | virgülle ayrılmış e-postalar; giriş yapınca otomatik süper admin |
| `DATABASE_CONNECTION_LIMIT` | hayır | Prisma havuz sınırı (varsayılan 5, Supabase pooler için) |
| `STORAGE_DIR` | hayır | fiş dosyaları dizini (varsayılan `./storage`) |
| `YERNEX_REMOTE_URL` | hayır | masaüstü: yerel sunucu yerine uzak adresi aç (SaaS modu) |
| `YERNEX_DEMO_LOCK` | hayır | `true`/`1`/`yes` → vitrin kilidi (§10.7). Kendi `.env`'inizde kapalı kalmalı |

---

## 10. Masaüstü (.exe) Paketleme — Teknik Not

### 10.1 Belirleyici gerçek: bu uygulama statik değildir
YERNEX bir **Node sunucusu gerektirir**: Server Actions, `/api/v1` route handler'ları, Prisma, `node:fs` ile fiş depolama, TCMB/Anthropic'e sunucu tarafı istekler. Bu yüzden `next export` ile statik HTML üretip doğrudan bir WebView'a koymak **mümkün değildir**. Masaüstü kabuğu ya (A) gömülü bir Node sunucusu çalıştırmalı ya da (B) uzaktaki sunucuya bağlanan ince istemci olmalıdır.

### 10.2 Seçenekler

| | A1 · Electron + gömülü Next sunucusu | A2 · Tauri + Node "sidecar" | B · İnce istemci (Tauri/Electron → barındırılan URL) |
|---|---|---|---|
| Nasıl | `output: "standalone"` derlemesi + Node'u Electron ana sürecinde `localhost:<boş port>`'ta başlat, `BrowserWindow` onu yükler | Standalone sunucu + taşınabilir `node.exe` sidecar olarak paketlenir, Tauri WebView2 onu yükler | Kabuk yalnızca `https://app.yernex…` adresini açar |
| Kurulum boyutu | ~150–200 MB | ~80–120 MB (Node + uygulama) | ~5–10 MB (Tauri) |
| Çevrimdışı | Kısmen (DB yereldeyse tam) | Kısmen | Hayır |
| DB kimlik bilgisi | **.exe içinde** (bkz. 10.3) | **.exe içinde** | Sunucuda kalır ✅ |
| Güncelleme | electron-updater | tauri-plugin-updater | Sunucuyu güncellemek yeterli |
| Karmaşıklık | Orta, en olgun yol | Yüksek (sidecar yaşam döngüsü, port, kapanış) | Düşük |

### 10.3 Güvenlik uyarısı (karar öncesi okunmalı)
A1/A2'de `DATABASE_URL` ve `AUTH_SECRET` kurulum paketinin içine girer ve **paketi açan herkes tarafından okunabilir**. Uygulama birden çok müşteriye dağıtılacaksa bu, tüm şirketlerin verisine doğrudan veritabanı erişimi demektir. Bu nedenle:
- **Dağıtılan ürün için öneri: B (ince istemci)** — sunucu Vercel/VPS'te çalışır, `.exe` yalnızca güvenli kabuktur.
- A1/A2 yalnızca **tek kurum / kendi kullanımı** veya **yerel veritabanı** (kullanıcı başına gömülü PostgreSQL ya da ileride SQLite'a geçiş) senaryosunda uygundur.

### 10.4 Kod tarafında gereken hazırlıklar (seçenekten bağımsız)
1. `next.config.ts` → `output: "standalone"` (A1/A2 için).
2. Prisma → `binaryTargets = ["native", "windows"]`; `query_engine-windows.dll.node` paket içine kopyalanmalı (`asarUnpack` / Tauri `resources`).
3. `STORAGE_DIR` → `%APPDATA%\YERNEX\storage` (kurulum dizini yazılabilir değildir). `storage.ts` zaten bu değişkeni okuyor.
4. Gizli anahtarlar `.env`'den değil, ilk çalıştırma ayar ekranından alınıp Windows Credential Manager / `safeStorage` ile saklanmalı.
5. Oturum çerezi üretimde `secure: true` (`src/lib/auth/session.ts`). Chromium tabanlı kabuklar (Electron, WebView2) `http://localhost`'u güvenli bağlam saydığı için gömülü sunucu **`localhost`** adresinden açılmalı; farklı bir host gerekirse bayrak bir ortam değişkenine bağlanmalı.
6. Dış bağlantılar (TCMB, Anthropic) için CSP / Tauri `allowlist` girdileri.
7. Tek örnek kilidi (single-instance) ve kapanışta sidecar/sunucu sürecinin sonlandırılması.
8. Kod imzalama sertifikası (SmartScreen uyarısını önlemek için) ve NSIS/MSI yükleyici.
9. E2E betikleri `BASE_URL` ile parametreleşmeli; masaüstü derlemesine karşı da çalıştırılabilmeli.

### 10.5 Entegrasyon noktaları (dokunulacak dosyalar)
- `next.config.ts` (standalone), `prisma/schema.prisma` (binaryTargets)
- `src/lib/storage.ts` (`STORAGE_DIR`), `src/lib/auth/session.ts` (çerez `secure`)
- Yeni: `desktop/` (Electron `main.ts` + `preload.ts` **veya** `src-tauri/`), `electron-builder.yml` / `tauri.conf.json`
- `package.json` → `desktop:dev`, `desktop:build` betikleri

### 10.6 Uygulanan yapı (Adım 8 · Electron, hibrit)
| Parça | Görev |
|---|---|
| `next.config.ts` → `output: "standalone"` | İzole sunucu çıktısı (`.next/standalone/server.js`). `next dev` / `next start` çalışmaya devam eder (`next start` yalnızca uyarı basar). |
| `scripts/desktop/prepare-standalone.mjs` | Standalone'u `.desktop-server/`'a kopyalar: junction'ları çözer, **`.env*` / `src/` / `storage/` hariç**, `static` + `public` ekler, doğrular. |
| `electron/main.mjs` | Hibrit başlatma: `YERNEX_REMOTE_URL` → uzak sunucu · `YERNEX_DEV_URL` → `next dev` · aksi halde boş port + `utilityProcess` ile gömülü sunucu (`127.0.0.1`, pencere `localhost` üzerinden). 1440×900 (min 1024×700), `#0B0F14`, sabit başlık, dış linkler `shell.openExternal`, tek örnek kilidi, kapanışta sunucu sonlandırma. |
| `scripts/desktop/after-pack.cjs` | electron-builder'ın atladığı sunucu `node_modules`'ünü kopyalar; Prisma motoru + `.env` yokluğunu doğrular. |
| `electron-builder.yml` | `dist/YERNEX-Setup-<v>.exe` (NSIS) + `dist/YERNEX-Portable-<v>.exe`; asar yalnızca kabuk. |
| Ayarlar | Paketli: `%APPDATA%YERNEX.env` (`npm run electron:env` kopyalar) · fişler `%APPDATA%YERNEXstorage` · günlük `%APPDATA%YERNEXlogsserver.log`. |

**SaaS'a geçiş:** `%APPDATA%YERNEX.env` içine tek satır `YERNEX_REMOTE_URL=https://…` — yeniden paketleme gerekmez; o modda yerel sunucu başlatılmaz ve veritabanı bilgisi gerekmez.


### 10.7 Demo (vitrin) paketi — `dist/YERNEX-Demo-Setup.exe`
Arkadaşlara dağıtılan, hazır demo hesaplı kurulum. Gerçek veritabanına, kişisel hesaplara ve Üstün Göz'e erişemez.

| Katman | Uygulama |
|---|---|
| Veritabanı | **Ayrı** Supabase projesi "YERNEX Demo" (eu-central-1). Şema `yernex`; `yernex_owner` (yalnız migrasyon, pakete girmez) ve `yernex_app` (yalnız SELECT/INSERT/UPDATE/DELETE, DDL yok, 40 bağlantı, `statement_timeout=30s`). anon/authenticated rollerine yetki yok. Pakette sızabilecek en kötü şey demo verisidir. |
| `YERNEX_DEMO_LOCK=true` (`src/lib/demo.ts` · `isDemoLock()`) | Yalnız `demo@yernex.app` giriş yapabilir · `isSuperAdmin` daima false (oturum + proxy + `requireSuperAdmin` + `withAdmin`) · `/admin` 403, `/api/v1/admin/*` 403 · kayıt, şirket oluşturma, şifre değiştirme 403 (`/kayit`, `/sirket-olustur`, `/sifre-degistir` yönlendirilir) · şirket listesi ve üyelik kontrolü yalnızca VKN `9876543217` (YERNEX Demo Teknoloji A.Ş.) · şirket silme yolu yok, VKN değiştirilemez. Diğer tüm modüller tam çalışır. |
| Giriş | `/giris` kilit açıkken "Örnek Şirket Hesabıyla Hızlı Giriş Yap" düğmesi (`demoLoginAction`); kilit çalışma anında okunur (`connection()`), kayıt bağlantısı gizlenir. |
| Örnek veri | `npm run demo:showcase-seed` (`scripts/demo/seed-showcase.mjs`): demo kullanıcısı dışında kullanıcı varsa çalışmaz; eski demo verisini silip API üzerinden 7 cari, 15 fatura, 12 gider, 4 teklif, 2 proje, 5 personel + bordro, hedefler, risk raporu ve pazar analizi oluşturur. Kilit açık bir sunucuya karşı çalıştırılır (`DEMO_BASE_URL`, varsayılan `localhost:3124`). Veri bozulursa yeniden çalıştırın. |
| Paket | `.demo/demo.env` (gitignore) → `resources/demo.env`. `electron/main.mjs` bu dosyayı görünce demo modunda açılır: ad "YERNEX Demo", ayrı `%APPDATA%\YERNEX Demo`, `YERNEX_REMOTE_URL` yok sayılır. `after-pack.cjs` demo.env'de yalnız `DATABASE_URL`, `AUTH_SECRET`, `YERNEX_DEMO_LOCK=true`, `YERNEX_AI_OFFLINE=true` olduğunu, owner rolü / Anthropic anahtarı olmadığını doğrular. |
| Derleme | `npm run electron:build:demo` (`scripts/desktop/build-demo.mjs` + `electron-builder-demo.yml`): kilit ve AI çevrimdışı ortamla `electron:prepare`, ardından NSIS. Projenin `.env` dosyasına dokunmaz. İmzasız olduğu için Windows SmartScreen "Yine de çalıştır" ister. |

---

## 11. V2.0 Mimarisi

### 11.1 Şirket türleri
| Tür | Kimlik | Ek alanlar |
|---|---|---|
| `SAHIS` · Şahıs işletmesi | 11 haneli TCKN | — |
| `LIMITED` · Ltd. Şti. | VKN + MERSİS + Ticaret Sicil | ortaklar (pay toplamı %100), sermaye |
| `ANONIM` · A.Ş. | VKN + MERSİS + Ticaret Sicil | hissedarlar + yönetim kurulu (paysız olabilir), sermaye |
| `ORTAKLIK` · Adi / Kolektif / Komandit | ortaklık VKN'si | ortak payları |

Tür meta verisi ve varsayılan gider kategorileri `lib/company-types.ts`'te; doğrulama `lib/validations/company.ts`'te. Eski `LTD`/`AS` girdileri `normalizeCompanyType` ile yeni değerlere çevrilir. Sihirbaz (`/sirket-olustur`) ve Ayarlar formu türe göre alanları dinamik gösterir; Genel Bakış ve Raporlar'da türe özel vergi içgörüleri (`company-insights.service`) yer alır.

**Kurulum sihirbazında çıkış:** Şirketi olmayan kullanıcı `/giris`'e gidemez (proxy → `/` → `/sirket-olustur`). Bu yüzden sihirbazın üst çubuğunda ve altında `SwitchAccountButton` (`POST /api/v1/auth/logout` → `/giris`) bulunur; şirketi olan kullanıcıda "Panele Dön" de görünür. 2. adımda "Devam" `checkTaxNumberAction` ile VKN/TCKN çakışmasını önceden bildirir. Çakışmada kullanıcı adımda kalır ve iki aksiyon görür: "Başka bir VKN/TCKN ile devam et" ve "Giriş sayfasına dön (Çıkış yap)". Proxy, oturum açıkken yalnızca GET/HEAD auth sayfalarını yönlendirir; eski bir `/giris` sekmesinden gelen giriş action'ı (POST) engellenmez.

### 11.2 Üstün Göz (`/admin`)
- Yetki: `SUPER_ADMIN_EMAIL` ile giriş yapan kullanıcı `isSuperAdmin` olur; yetki panelden verilip alınabilir.
- `proxy.ts`, akış başlamadan yetkiyi doğrular ve **gerçek HTTP 403** döner (sayfa içi `forbidden()` Suspense yüzünden 200 dönerdi).
- İşlevler: KPI'lar, kullanıcı tablosu (askıya alma, geçici şifre → `/sifre-degistir` zorunlu, yetki ver/al), şirket tablosu, salt okunur şirket denetimi (`/admin/sirketler/[id]`). Her işlem `AdminAuditLog`'a yazılır.

### 11.3 Vergi takvimi
- `lib/tax/tax-calendar.ts` saf fonksiyonlarla türe göre yükümlülükleri üretir: Muhtasar, KDV, SGK / Bağ-Kur, geçici vergi, yıllık beyanname.
- Son gün hafta sonuna veya resmi tatile denk gelirse sonraki iş gününe kaydırılır.
- `tax-calendar.service` canlı KDV ve stopaj tutarlarını ekler; "Ödendi" durumu `TaxObligationStatus`'ta tutulur.
- Bildirim zili (`notification-bell`) `/api/v1/notifications`'ı okur; masaüstünde Electron bildirimi de gösterilir.

### 11.4 YERNEX AI canlı bağlamı
- Varsayılan model `claude-sonnet-5-5` (`AI_MODEL`). Sunucu tarafı fallback yalnızca destekleyen modellerde açılır (`supportsServerFallback`).
- `ai-context.service.buildAiCompanyContext` sistem prompt'una canlı özet ekler: şirket türü, net nakit, burn/runway, bu ayın KDV'si, yılbaşından bu yana KKEG, en büyük 3 gider kategorisi, önümüzdeki 15 günün vergi takvimi. Hata olursa boş döner; AI çağrısı özetsiz devam eder.
- **Çevrimdışı anahtar:** `YERNEX_AI_OFFLINE=true` → `llmEnabled()` false döner; asistan deterministik Türkçe ayrıştırıcıyla aynı JSON aksiyon şemasını üretir. Demo ve E2E oturumlarında API kredisi harcamamak için.

### 11.5 Demo betikleri (`scripts/demo/`)
| Komut | İş |
|---|---|
| `npm run dev:demo` | `next dev` (port 3000, `PORT` ile değişir), `YERNEX_AI_OFFLINE=true` |
| `npm run demo:seed` | Uygulamanın kendi API'si üzerinden 1 demo kullanıcı, 1 Limited Şirket, 3 cari, 2 satış faturası, 2 gider oluşturur. Önce eski demo verisini siler. Adres: `DEMO_BASE_URL` |
| `npm run demo:clean` | Yalnızca `demo-test@yernex-demo.invalid` kullanıcısının üyesi olduğu **ve** adı `DEMO-` ile başlayan şirketleri, ardından demo kullanıcıyı siler |

### 11.6 V2.1 Faz A · Strateji & Karar Destek
Menüde ayrı çerçeveli grup (`NAV_STRATEGY`, "Yeni" rozeti). Migration: `20261206120000_v21_market_analysis_risk_reports` (yalnızca ekleme).

**Pazar & Rakip Analizi (`/pazar-analizi`)**
- Model `MarketAnalysis` (`competitorsJson`, `pricingSummary` = `{summary, pricing}`, `strategicAdvice`, `sourcesJson`, `mode`).
- `lib/market/market-analysis.ts` (saf): zod şemaları, sektör tespiti (6 profil + GENERAL), `buildTemplateAnalysis`, `normalizeAnalysis` (≤ 8 rakip, tam 3 strateji, sıralı fiyat bantları, `safeUrl`).
- `services/ai-strategy.ts`: Claude `messages.parse` + `web_search_20260209` (TR konumu, `pause_turn` devamı, 400'de aramasız tekrar). Hata veya retde `null` → şablon.
- Mod: `AI_WEB` / `AI` / `TEMPLATE`. Şablon rakipleri "Örnek Rakip A–D", web adresi yok, uyarı metniyle gösterilir.
- `market-analysis.service`: şirket başına 24 saatte 20 analiz (`RATE_LIMITED` → 429). API: `GET/POST /api/v1/market-analysis`, `GET /api/v1/market-analysis/:id`.

**Risk Raporları (`/risk-raporlari`)**
- Model `RiskReport` (`WEEKLY`/`MONTHLY`, `periodLabel` = ISO hafta `2026-W49` / `2026-12`, benzersiz şirket+tür+dönem → upsert).
- `lib/risk/risk-engine.ts` (saf, deterministik): ağırlıklar nakit ömrü %35 · tahsilat gecikmesi %25 · 15 günlük vergi/net nakit %20 · KKEG + gider sapması %20.
- Seviye: <25 LOW · <50 MEDIUM · <75 HIGH · ≥75 CRITICAL; tek bileşen ≥ 90 → en az HIGH.
- Tavsiyeler rakamlıdır (6 aylık runway için ek nakit, yakım azaltımı, %25 altı tahsilat hedefi, vergi karşılığı/açığı, KKEG ek vergisi) ve önem → puan sırasıyla numaralanır.
- `risk-report.service` girdileri nakit tahmini, satış faturası istatistikleri, vergi takvimi ve kâr raporundan toplar. Sayfa açılışında dönemin raporu yoksa üretilir (VIEWER / denetim modu hariç). AI yorumu isteğe bağlıdır.
- CRITICAL rapor (son 35 gün) bildirim ziline `RISK` türünde düşer. API: `GET/POST /api/v1/risk-reports`.

### 11.7 V2.1 Faz B · Operasyonel otomasyon
Migration: `20261206150000_v21_recurring_invoices_bank_import` (yalnızca ekleme: `RecurringInvoice` + `RecurringFrequency`, `Transaction.importHash` + `@@unique([accountId, importHash])`).
Ödeme çekirdeği: `payInvoiceTx` / `payExpenseTx` (fatura/gider servislerinden ayrıştırıldı, davranış aynı) ve `recordPaymentTx({ importHash })`; ekstre içe aktarma da aynı yolu kullanır.

**B1 · AI Vision fiş / fatura okuma** — `POST /api/v1/expenses/scan-receipt` (multipart `file`)
- `receipt-ocr.service` → `ai-vision.extractReceiptWithClaude`: görsel `image`, PDF `document` bloğu; `messages.parse` + `receiptExtractionSchema`.
- Dosya türü içerikten belirlenir (`sniffReceiptType`); 5 MB sınırı var; dosya saklanmaz.
- `lib/receipt/receipt-parse.normalizeReceipt` (saf) şu doğrulamaları yapar:
  - VKN/TCKN sağlaması ve tarih aralığı.
  - KDV oranını %0/1/10/20'ye oturtur; geçersiz orana tutarlardan karar verir.
  - Eksik net/KDV/toplamı türetir; tutarsızlıkta uyarı verir ve güveni düşürür.
  - Kategoriyi önce adla, sonra anahtar kelimeyle eşler; KKEG ipucu çıkarır.
  - Tedarikçiyi VKN veya unvana göre bulur.
- `llmEnabled()` değilse `status: "UNAVAILABLE"` ve düzenli bir mesaj döner; form elle doldurulur.
- Şirket başına saatte 60 tarama sınırı vardır; süreç içinde tutulur.
- UI: gider modalındaki `ReceiptScanner` tıkla veya sürükle-bırak ile çalışır. Alanları doldurur; taranan dosya, elle başka ek seçilmediyse fiş eki olarak gönderilir. VIEWER'da modal yoktur.

**B2 · Banka ekstresi içe aktarma** — `POST /api/v1/accounts/:id/import-statement`
- İki adımlı ve durumsuzdur:
  - multipart `file` (+ isteğe bağlı `mapping`) → önizleme; veritabanına yazmaz.
  - JSON `{ rows }` → onay.
- Desteklenen biçimler: `.xlsx` (exceljs, en çok satırlı sayfa) ve `.csv` (UTF-8 / Windows-1254, `;` `,` `	` `|` otomatik).
- Desteklenmeyenler: eski `.xls` ve PDF ekstre; bunlarda 422 ile birlikte yönlendirme mesajı döner.
- `lib/bank/statement-parser` (saf):
  - İlk 40 satırda başlık arar; Türkçe başlık sözlüğü (Tarih/İşlem Tarihi, Açıklama, Tutar, Borç/Alacak, Bakiye, Dekont No) kullanır.
  - Tutar biçimleri: TR/EN sayı, `( )`, sonda `-`, B/A ekleri, Excel Date veya seri numarası.
  - Banka adını tanır; devreden ve toplam satırlarını gerekçesiyle atlar.
  - Kullanıcı başlık satırını, sütun eşlemesini ve işaret ters çevirmeyi değiştirebilir.
- **Mükerrer koruması:**
  - `importHash = sha256(hesap | tarih | tutar | referans-veya-normalize-açıklama | #tekrar)` olarak hesaplanır.
  - Aynı dosya tekrar yüklenirse satırlar "Zaten içe aktarılmış" görünür.
  - Onay hash'leri sunucuda yeniden hesaplar; DB benzersiz kısıtı çift kaydı engeller.
  - Aynı gün ve aynı tutarda elle girilmiş hareket varsa satır "olası çift kayıt" diye işaretlenir.
- **Öneriler:**
  - Puanlama: tutar = kalan (60), belge no açıklamada (40), unvanın ayırt edici kelimeleri (35/25/15), kısmi ödeme (+10). Eşik 50.
  - Giriş hareketleri açık satış faturalarıyla, çıkış hareketleri açık alış faturaları ve ödenmemiş giderlerle eşleşir; eşleşme yoksa kategori tahmini yapılır.
- Satır aksiyonları:
  - `INVOICE` / `EXPENSE` → `payInvoiceTx` / `payExpenseTx`.
  - `NEW_EXPENSE` → peşin ödenmiş gider. Net = tutar / (1 + KDV) olarak hesaplanır, kuruş farkı olmaz. Varsayılan KDV %0'dır (belgesiz harcamada KDV indirilmez).
  - `SKIP`.
- Her satır kendi transaction'ında işlenir; satır hatası diğer satırları etkilemez.
- UI: `/kasa-banka`'da banka, kart ve POS kartlarında "Ekstre İçe Aktar" (`ImportStatementDialog`) bulunur.

**B3 · Tekrarlayan faturalar** — `/api/v1/recurring-invoices` (GET/POST), `/:id` (GET/PATCH `{isActive}`/DELETE), `/:id/generate` (POST, "Şimdi Üret"), `/run` (POST)
- Model `RecurringInvoice`:
  - `direction`: mevcut `InvoiceDirection` (SATIS/ALIS) kullanılır; API `SALE`/`PURCHASE` da kabul eder.
  - `anchorDay` = kesim günü.
  - `itemsJson` = `invoiceLineSchema` girdileri.
  - Diğer alanlar: `dueDays`, `autoApprove`, `endDate`, `generatedCount`, `lastInvoiceId`.
- `lib/recurring/schedule` (saf):
  - `advanceRunDate`: kesim günü korunur, kısa ayda ay sonuna kayar (31 Oca → 28 Şub → 31 Mar).
  - `dueRuns`: kaçırılan dönemleri bulur, tek seferde en fazla 12.
  - `resumeRunDate`: duraklatmadan dönüşte geçmiş dönemler üretilmez.
  - Alış faturası için deterministik belge no: `TK` + YYYYMMDD + şablon kimliği.
- Üretim (`recurring-invoice.service`):
  - Dönem `nextRunDate` üzerinde koşullu güncellemeyle (compare-and-set) sahiplenilir, ardından `createInvoice` çağrılır; `autoApprove` ise `updateInvoiceStatus` da çağrılır.
  - Hata olursa `nextRunDate` geri alınır. Eşzamanlı istekler aynı dönemi iki kez üretemez.
  - Şablon oluşturulurken fatura kuralları önceden doğrulanır: e-Fatura/e-Arşiv uyumu, cari tipi, kalemler.
- **Açılışta otomatik üretim:** `/satislar` ve Genel Bakış'taki `RecurringAutoRun` (istemci bileşeni) `POST /run` çağırır, bir şey üretilirse sayfayı yeniler; VIEWER'da çalışmaz.
  - Üretim bilinçli olarak RSC render'ında yapılmaz: Cache Components ön-render'ı `crypto.randomUUID()` gibi çağrılarda askıya alınabilir, veri yazan bir işlem orada yarıda kalabilir.
- UI: `/satislar?yon=tekrarlayan` sekmesi. Özet kartları, şablon tablosu (sonraki kesim, tutar, durum Aktif/Duraklatıldı/Tamamlandı) ve "Şimdi Üret" / "Duraklat · Devam Et" / "Sil" aksiyonları; ayrıca "Yeni Tekrarlayan Fatura" diyaloğu.

### 11.8 V3.0 Faz 1 · İş & Operasyon (Business Operating System)
Migration: `20261206180000_v3_proposals_projects_documents` (yalnızca ekleme). Yeni tablolar: `Proposal`, `ProposalItem`, `Project`, `CompanyDocument`; yeni enum'lar: `ProposalStatus`, `ProjectStatus`, `DocumentCategory`. `Invoice.projectId` ve `Expense.projectId` boş bırakılabilir, `onDelete: SetNull` ile bağlıdır; mevcut kayıtlar etkilenmez.
Menüde yeni grup **"İş & Operasyon"** (`NAV_OPS`) var: Teklifler (CRM), Projeler, Evrak Kasası.

**V3-1 · CRM & teklifler** — `/api/v1/proposals` (GET `?status=` → `{ items, funnel }`, POST), `/:id` (GET, PATCH `{status: SENT|ACCEPTED|REJECTED}`, DELETE), `/:id/convert-to-invoice` (POST)
- Kalemler `invoiceLineSchema` ile doğrulanır ve `calculateInvoice` ile hesaplanır; tevkifat/istisna kodları da saklanır, böylece faturaya dönüşüm kayıpsızdır.
- Numara: `TKL-YYYY-NNNN`, şirket + yıl bazında sıralıdır; benzersizlik ihlalinde yeniden denenir.
- `lib/proposals/rules` (saf):
  - `effectiveProposalStatus`: geçerliliği geçen DRAFT/SENT teklif **EXPIRED** sayılır. Bu durum türetilir, saklanmaz.
  - `transitionError`: DRAFT → SENT/ACCEPTED/REJECTED; SENT → ACCEPTED/REJECTED; ACCEPTED → REJECTED; REJECTED → SENT. Süresi dolan teklif kabul edilemez; dönüştürülmüş teklif kilitlidir.
  - `proposalFunnel`: açık tutar (TL) ve kazanma oranı = kabul / (kabul + ret + süresi dolan).
- **Tek tıkla dönüşüm:**
  - Yalnızca ACCEPTED teklif dönüşür. Önce `convertedAt` alanı koşullu güncellemeyle kilitlenir (compare-and-set); eşzamanlı ikinci istek 409 alır.
  - Ardından `createInvoice` çalışır ve **TASLAK** satış faturası oluşur: tür alıcıya göre e-Fatura/e-Arşiv, kur TCMB alış, proje bağlantısı taşınır, notta teklif no yer alır.
  - Fatura oluşturma hata verirse kilit geri alınır.
  - Bağlı taslak fatura silinirse (`deleteInvoice`) bağlantı ve kilit temizlenir; teklif yeniden dönüştürülebilir.
- UI `/teklifler`:
  - Huni kartları: açık tutar, kazanma oranı, kabul edilen, toplam. Durum sekmeleri ve "Yeni Teklif" diyaloğu (kalem, iskonto, KDV, döviz + kur, proje).
  - `/teklifler/[id]`: A4 yazdırılabilir teklif (`ProposalDocument`: imza alanları, yazıyla tutar) ile Gönderildi / Kabul / Ret / **Tek Tıkla Faturaya Dönüştür** / Yazdır / Sil.
  - VIEWER salt okunur; yalnızca önizleme ve yazdırma görür.
- Fatura detayında "Bağlantılar" kartı proje ve kaynak teklifi gösterir.

**V3-2 · Proje & iş kârlılığı** — `/api/v1/projects` (GET → `{ items, summary }`, POST), `/:id` (GET kırılımlı, PATCH `{status}`, DELETE)
- `lib/projects/profitability` (saf):
  - Gelir: onaylı satış faturalarının KDV hariç matrahı, `(subtotal − discountTotal) × kur`.
  - Maliyet: onaylı alış faturalarının matrahı + giderlerin neti (KKEG dahil).
  - Taslak, iptal ve proforma faturalar ile iptal giderler hesaba katılmaz; taslak sayısı ayrıca bildirilir.
  - Kâr marjı = net kâr / gelir (1 ondalık); gelir yoksa null.
  - Bütçe gerçekleşmesi = maliyet / bütçe; aşım işaretlenir. Döviz bütçe güncel TCMB satış kuruyla TL'ye çevrilir.
- Bağlantı: fatura ve gider formlarında opsiyonel "Proje" seçimi var (`projectId`, `resolveProjectId` ile şirket kontrolü yapılır).
  - Proje sayfasındaki kısayollar `/satislar/yeni?proje=` adresini açar, gider diyaloğu da proje seçili gelir.
  - Proje silinince belgeler kalır, yalnızca bağlantı kalkar.
- UI `/projeler`: özet kartları ve proje kartları (gelir/maliyet/net kâr, marj, bütçe çubuğu). `/projeler/[id]`: satış, alış ve gider kırılımı, teklifler, durum değişikliği.

**V3-3 · Evrak & sözleşme kasası** — `/api/v1/documents` (GET `?category=&durum=yaklasan|dolmus`, POST multipart `file` veya JSON `fileUrl` https), `/:id` (GET, DELETE), `/:id/file` (yetki kontrollü dosya)
- Kategoriler: Kuruluş evrakı, Vergi levhası, İmza sirküleri, Müşteri sözleşmesi, Kira kontratı, Diğer.
- Dosyalar: `lib/storage.saveStoredFile` (`storage/documents/<şirket>/`), içerik imzasıyla JPG/PNG/WEBP/PDF, en fazla 10 MB.
  - `/api` proxy'den geçmediği için yükleme doğrudan route handler'a yapılır; server action sınırı (6 MB) uygulanmaz.
  - Kayıt silinince dosya da silinir.
- `lib/documents/expiry`: bitiş günü dahil geçerlidir. ≤30 gün kalmışsa `EXPIRING`, geçmişse `EXPIRED`; son 30 günde dolanlar da bildirimde kalır.
- **Hatırlatma entegrasyonu:**
  - `getExpiringDocuments` → bildirim zilinde `kind: "DOCUMENT"` (≤7 gün veya dolmuşsa kritik), `/evrak-kasasi?durum=yaklasan` bağlantısıyla.
  - YERNEX AI canlı bağlamına süresi dolacak evrak listesi ve açık teklif / kazanma oranı satırları eklendi (§11.4).
- UI `/evrak-kasasi`: istatistik kartları, durum sekmeleri, kategori filtresi, bitiş rozetleri (ikon + metin), "Evrak Yükle" diyaloğu (dosya veya https bağlantısı); VIEWER yükleyemez ve silemez.

### 11.9 V3.0 Faz 2 · Ekip, Hedefler & What-If, kayıtları projeye bağlama
Migration: `20261206200000_v3_team_goals_payroll` (yalnızca ekleme). Yeni tablolar: `Employee`, `LeaveRequest`, `CompanyGoal`; yeni enum'lar: `EmploymentType`, `LeaveType`, `LeaveStatus`, `GoalMetricType`. `Expense.payrollPeriod` ("YYYY-MM", boş bırakılabilir) + `@@unique([companyId, payrollPeriod])` mükerrer bordroyu veritabanında engeller (NULL değerler çakışmaz; normal giderler etkilenmez).
Menü: "İş & Operasyon" → **Ekip & Maliyet** (`/ekip`); "Strateji & Karar Destek" → **Hedefler & Simülatör** (`/simulasyon`).

**V3-4 · Ekip, izin & personel maliyeti** — `/api/v1/employees` (GET → `{ items, leaves, summary }`, POST), `/:id` (GET, PATCH, DELETE = pasife alma), `/calculate` (POST), `/generate-payroll-expense` (POST `{period?}`), `/leaves` (GET, POST), `/leaves/:id` (PATCH `{status: APPROVED|REJECTED}`, DELETE)
- `lib/team/payroll` (saf, istemcide de çalışır):
  - `estimateNetSalary`: brüt → **tahmini** net. Kesintiler: SGK işçi %14 + işsizlik %1 (tavan asgari ücretin 9 katı), ücret gelir vergisi tarifesi (190 bin / 400 bin / 1,5 M / 5,3 M; %15–40) yıllık ortalama matrahla, asgari ücret GV + damga istisnası ve damga vergisi ‰7,59. 2026 parametreleri `PAYROLL_PARAMS` içindedir (asgari ücret brüt 33.030 TL → net 28.075,50 TL) ve her yıl güncellenmelidir.
  - `employerCost`: standart brüt × 1,225, teşvikli (5 puan) brüt × 1,175; serbest çalışanda maliyet brüte eşittir.
  - `businessDaysBetween` (hafta sonu hariç), `leaveBalanceError`, `isOnLeave`.
- Net ve işveren maliyeti boş bırakılırsa personel kaydında brütten hesaplanır; brüt değişince yeniden hesaplanır.
- İzin: onaylı yıllık izin `usedLeaveDays`'ten koşullu SQL güncellemesiyle düşülür (`usedLeaveDays + gün <= annualLeaveDays`); hak yetmezse 422. Bekleyen izin onaylanınca düşülür; ikinci karar 409 alır. Onaylı yıllık izin silinirse günler iade edilir.
- **Bordro gideri:** aktif personelin işveren maliyeti toplamı "Personel & Maaş Giderleri" kategorisine (yoksa oluşturulur) dönem sonu tarihli, %0 KDV'li, ödenmemiş tek gider olarak yazılır. Aynı dönem için önce kontrol edilir, ardından benzersiz anahtar uygulanır (P2002 → 409); eşzamanlı isteklerden yalnızca biri başarılı olur.
- UI `/ekip`: KPI'lar (aylık toplam ekip maliyeti, aktif personel, izindekiler, bu ayın bordro gideri), personel tablosu, izin tablosu (onay / ret / sil), "Personel Ekle" (canlı brüt → net hesaplayıcı), "İzin Ekle", "Bu Ayın Maaş Giderini Oluştur". VIEWER salt okunur.
- YERNEX AI canlı bağlamına ekip satırı eklendi (aktif personel + aylık işveren maliyeti).

**V3-5 · Hedefler (OKR) & What-If simülatörü** — `/api/v1/simulation` (GET → `{ baseline, result, goals }`, POST parametreler + `withComment`), `/simulation/goals` (GET, POST), `/simulation/goals/:id` (DELETE)
- Taban (`simulation.service.buildBaseline`): net nakit (`getCashPosition`, pano ile aynı kaynak) ve son 3 tam ayın onaylı satış ve alış faturaları ile giderlerinden ortalama aylık gelir/gider (KDV hariç, TL). Döviz cinsi gelir ve gider payları da hesaplanır. Bordro giderleri (`payrollPeriod`) tabandan çıkarılır; yerine aktif ekibin aylık işveren maliyeti eklenir, böylece maaş iki kez sayılmaz.
- `lib/simulation/whatif.simulate` (saf, kaydırıcılar istemcide anlık):
  - gelir = ort. gelir × (1 + gelir değişimi) × (1 + döviz geliri payı × kur artışı)
  - gider = ort. gider × (1 + döviz gideri payı × kur artışı) + ekip maliyeti + yeni kişi × kişi başı maliyet
  - yakım = gider − gelir; nakit = net nakit − tek seferlik harcama; runway = nakit / yakım (1 ondalık, aşağı yuvarlanır); nakit bitiş tarihi; 12 aylık projeksiyon.
  - Sınırlar: yeni kişi 0–50, gelir değişimi −%50…+%100, kur artışı %0…+%50.
- Senaryo yorumu: `commentScenarioWithClaude` (`ai-strategy`, yapılandırılmış çıktı). LLM kapalıysa veya hata verirse kural tabanlı Türkçe yorum (`scenarioCommentRules`: en büyük kaldıraç ve 6/12 ay eşikleri) kullanılır.
- `lib/goals/progress`: dönem etiketleri "2026 Q4", "Q4 2026", "2026 H1", "2026", "2026-11". İlerleme canlı veriden hesaplanır:
  - ciro: onaylı satış matrahı
  - net kâr: ciro − alış − gider − bordro
  - yeni müşteri: ilk onaylı satış faturası dönemde olan cariler
  - nakit ömrü: mevcut runway; sürdürülebilirse hedefe ulaşılmış sayılır
  - Durum: Ulaşıldı / Yolunda (geçen süre oranının ≥ %90'ı) / Geride / Başlamadı / Kaçırıldı.
- UI `/simulasyon`: hedef kartları (ilerleme çubuğu, `role=progressbar`, durum rozeti), "Yeni Hedef" diyaloğu, What-If kartı (4 kaydırıcı + kişi başı maliyet, yakım / runway / bitiş tarihi, projeksiyon çubukları, "Yorumla").

**V3-6 · Mevcut kayıtları projeye bağlama** — `PATCH /api/v1/invoices/:id/project`, `PATCH /api/v1/expenses/:id/project` (`{ projectId: string | null }`)
- `project-link.linkRecordToProject`: yazma yetkisi gerekir; proje şirket içinde doğrulanır (`resolveProjectId`, aksi halde 404). Kayıt bulunamazsa 404. Bağlantı analitik bir etikettir; onaylı veya ödenmiş belgelerde de değiştirilebilir ve muhasebe tutarlarına dokunmaz.
- UI: `ProjectLinkSelect`. Fatura detayındaki "Bağlantılar" kartı yazma yetkisi olanlara her zaman gösterilir. Gider tablosunda "Proje" sütunu var (VIEWER için salt metin).

### 11.10 V3.0 özeti (Faz 1 & Faz 2)
YERNEX, ön muhasebe çekirdeğinin üzerine bir **Business OS** katmanı ekler. Tüm modüller aynı kurallarla çalışır: servis katmanı (`authorize` + Zod), `/api/v1` REST, VIEWER için salt okuma, Obsidian & Emerald teması.
| Faz | Modül | Sayfa | Çekirdek kural |
|---|---|---|---|
| 1 | CRM teklifleri | `/teklifler` | Kabul edilen teklif tek tıkla taslak faturaya dönüşür (CAS kilidi, mükerrer fatura yok) |
| 1 | Proje kârlılığı | `/projeler` | Onaylı satış − (alış + gider) = net kâr, marj, bütçe gerçekleşmesi |
| 1 | Evrak kasası | `/evrak-kasasi` | 30 gün içinde dolacak evraklar bildirim zilinde ve AI bağlamında |
| 2 | Ekip & maliyet | `/ekip` | İşveren maliyeti ×1,225 / ×1,175; dönem başına tek bordro gideri (DB benzersiz anahtarı) |
| 2 | Hedefler & What-If | `/simulasyon` | Gerçek veriden taban; işe alım, gelir, kur ve yatırım senaryosunda runway ve nakit bitiş tarihi |
| 2 | Geçmiş kaydı projeye bağlama | fatura detayı, giderler | `PATCH …/:id/project`, tutarlara dokunmaz |

---

## 12. Yol Haritası
- [x] Adım 1–6: çekirdek ön muhasebe, raporlar, YERNEX marka, AI asistan
- [x] Adım 7: **Obsidian & Emerald** teması — OKLCH token'ları (`globals.css`), varsayılan koyu + açık tema (`theme-provider`, `theme-toggle`), hareket sistemi (`--ease-spring`, `yx-page` / `yx-stagger` / `yx-lift` / `yx-edge`), KPI `CountUp`, sayfa geçişi (`(dashboard)/template.tsx`)
- [x] Adım 8: Electron masaüstü (hibrit: gömülü / uzak) — §10.6
- [x] **V2.0:** 4 şirket türü, Üstün Göz (`/admin`), vergi takvimi + bildirimler, YERNEX AI canlı bağlamı, framer-motion — §11
- [x] Çevrimdışı AI anahtarı (`YERNEX_AI_OFFLINE`) ve demo betikleri — §11.4, §11.5
- [x] **V2.1 Faz A:** Pazar & Rakip Analizi, Finansal Risk Raporları — §11.6
- [x] **V2.1 Faz B:** AI Vision fiş okuma, banka ekstresi içe aktarma + eşleştirme, tekrarlayan faturalar — §11.7
- [x] **V3.0 Faz 1:** CRM teklifleri (tek tıkla faturaya dönüşüm), proje kârlılığı, evrak & sözleşme kasası — §11.8
- [x] **V3.0 Faz 2:** Ekip & personel maliyeti (izinler, tek tıkla bordro gideri), Hedefler (OKR) & What-If nakit ömrü simülatörü, geçmiş fatura/gideri projeye bağlama — §11.9, özet §11.10
- [x] **Demo izolasyonu:** `YERNEX_DEMO_LOCK`, ayrı demo veritabanı, `dist/YERNEX-Demo-Setup.exe` — §10.7
- [ ] V3.0 sonraki fazlar: teklif revizyonu / e-posta ile gönderim, resmî tatillerin izin hesabına eklenmesi, bordro parametrelerinin yıllık güncellenmesi (ayarlar ekranı)
- [ ] Kod imzalama sertifikası (SmartScreen uyarısı) ve otomatik güncelleme (electron-updater)
- [ ] Üretim: fiş deposunu Supabase Storage/S3'e taşıma, GİB e-Fatura entegratörü

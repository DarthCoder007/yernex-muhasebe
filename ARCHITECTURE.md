# YERNEX · Mimari Harita (System Outline)

> Startup ve KOBİ'ler için akıllı ön muhasebe — *by Shevodesign*
> Son güncelleme: 01.12.2026 · `master` = `gelistirme` @ `26c2ba3` (Adım 1–6)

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

## 2. Teknoloji Yığını

| Katman | Seçim |
|---|---|
| Çatı | Next.js 16.4 (App Router, `cacheComponents`, `partialPrefetching`), React 19.3 |
| Dil | TypeScript 5 (strict) |
| UI | Tailwind CSS v4, shadcn/ui (Base UI tabanlı — `render` prop), lucide-react, sonner, next-themes |
| Veri | Prisma 6 + PostgreSQL (Supabase) |
| Auth | Kendi JWT oturumu (`jose`, HS256) + `bcryptjs` |
| Doğrulama | Zod 4 (`src/lib/validations`) |
| Rapor | ExcelJS (XLSX), CSV |
| AI | `@anthropic-ai/sdk` (yapılandırılmış çıktı) + kural tabanlı Türkçe çözümleyici |
| Test | Vitest (unit) + Node `.mjs` E2E betikleri |

## 3. Dizin Yapısı

```
on-muhasebe/
├─ prisma/
│  ├─ schema.prisma            # 10 model, 11 enum
│  └─ migrations/              # init, invoice_series
├─ src/
│  ├─ proxy.ts                 # Next 16 "proxy" (eski middleware)
│  ├─ app/
│  │  ├─ layout.tsx            # kök: fontlar (Geist), metadata (YERNEX), ThemeProvider
│  │  ├─ globals.css           # tema token'ları (OKLCH), yx-lift / yx-rise yardımcıları
│  │  ├─ (auth)/               # /giris, /kayit + actions.ts
│  │  ├─ (onboarding)/         # /sirket-olustur + actions.ts
│  │  ├─ (dashboard)/          # oturum + aktif şirket gerektiren uygulama kabuğu
│  │  │  ├─ layout.tsx         # Sidebar · Header · AiAssistantProvider · QuickDock
│  │  │  ├─ page.tsx           # Genel Bakış (KPI'lar, gelir-gider grafiği)
│  │  │  ├─ satislar/          # liste, /yeni, /[id] (fatura belgesi)
│  │  │  ├─ giderler/          # liste + gider dialog'u
│  │  │  ├─ cariler/           # liste, /[id] (ekstre)
│  │  │  ├─ kasa-banka/        # hesaplar, hareketler, virman
│  │  │  ├─ raporlar/          # mali müşavir raporu, dışa aktarım
│  │  │  └─ ayarlar/
│  │  └─ api/v1/**             # REST uç noktaları (bkz. §6)
│  ├─ services/                # iş mantığı (bkz. §5)
│  ├─ lib/
│  │  ├─ ai/                   # intent-parser, prefill-store, types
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
   ├─ unit/                    # 136 test (vergi motoru, rapor, AI çözümleyici…)
   └─ e2e/                     # step3–6: 258 kontrol, canlı sunucuya karşı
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
| `ai-llm.ts` | Claude çağrısı (`messages.parse` + Zod şeması), hata/ret → kural modu |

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
└─ reports/     # export-buttons, period-picker
```

**Tema:** Renkler `globals.css` içinde `:root` / `.dark` OKLCH token'ları olarak tanımlı (shadcn sözleşmesi: `--background`, `--primary`, `--card`, `--ring`…). Tema değişikliği bileşen koduna dokunmadan token + yardımcı sınıf (`yx-*`) katmanında yapılır.

**AI ön doldurma akışı:** `ai-assistant` → `POST /api/v1/ai-assistant` → `action` → `queuePrefill()` (`lib/ai/prefill-store`, 15 sn TTL) → `router.push(route)` → hedef dialog/form `useAiPrefill(kind)` ile açılır ve doldurulur.

## 8. Test & Kalite Kapıları

| Komut | Kapsam |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (next config) |
| `npm test` | Vitest — 136 unit test |
| `npm run test:e2e` | 258 kontrol (step3: 53 · step4: 92 · step5: 55 · step6: 58); `localhost:3123`'te çalışan `next start` gerektirir, kendi verisini temizler (`E2E_KEEP=1` hariç) |
| `npm run build` | üretim derlemesi (uyarısız) |

## 9. Ortam Değişkenleri

| Değişken | Zorunlu | Açıklama |
|---|---|---|
| `DATABASE_URL` | evet | PostgreSQL bağlantısı |
| `AUTH_SECRET` | evet | JWT imzalama anahtarı |
| `ANTHROPIC_API_KEY` | hayır | boşsa AI asistan kural modunda çalışır |
| `AI_MODEL` | hayır | varsayılan `claude-opus-5-5` |
| `STORAGE_DIR` | hayır | fiş dosyaları dizini (varsayılan `./storage`) |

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

---

## 11. Yol Haritası
- [x] Adım 1–6: çekirdek ön muhasebe, raporlar, YERNEX marka, AI asistan
- [x] Adım 7: **Obsidian & Emerald** teması — OKLCH token'ları (`globals.css`), varsayılan koyu + açık tema (`theme-provider`, `theme-toggle`), hareket sistemi (`--ease-spring`, `yx-page` / `yx-stagger` / `yx-lift` / `yx-edge`), KPI `CountUp`, sayfa geçişi (`(dashboard)/template.tsx`)
- [x] Adım 8: Electron masaüstü (hibrit: gömülü / uzak) — §10.6
- [ ] Kod imzalama sertifikası (SmartScreen uyarısı) ve otomatik güncelleme (electron-updater)
- [ ] Üretim: fiş deposunu Supabase Storage/S3'e taşıma, GİB e-Fatura entegratörü

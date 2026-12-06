# HANDOFF — YERNEX (on-muhasebe)

> Yeni oturumda önce bunu okuyun. Ayrıntı gerekirse `ARCHITECTURE.md` (bölüm numaraları aşağıda). Tarih: 2026-12-06.

## Sürüm & mimari
- **Son sürüm:** V3.0 Business OS (Faz 1 + Faz 2) + Demo izolasyonu. Son commit `ffa09e9` "Demo vitrin paketi" (öncesi `316fe08` V3.0 Faz 2).
- **Dallar:** çalışma dalı `gelistirme`; `master` buna eşit, ikisi de `origin`'de.
- **Stack:** Next.js 16.4 (App Router, `src/proxy.ts`), React 19.3, Prisma 6.19 (Postgres, şema `yernex`, Supabase pooler), Electron (gömülü standalone sunucu), Vitest, Claude API.
- **Katmanlar:** `src/app` (sayfa + `/api/v1` REST) → `src/services/*` (iş kuralı, `authorize(actor)`) → `src/lib/*` (saf hesaplama, zod). §3–§7.
- **Çalışma kuralları:** Dosyalar LF ile yazılır, prettier çalıştırılmaz. Yanıtlar Türkçe. `.env` değerleri ekrana basılmaz. Gerçek veriye dokunulmaz. E2E verisi temizlenir.

## Tamamlanan modüller (tek satır)
- Panel (KPI, nakit akışı) · Satışlar/Alışlar (fatura, tahsilat, dövizli fatura + TCMB kuru) · Cariler (VKN/TCKN doğrulama, ekstre)
- Giderler (KKEG, kategori) · Kasa & Banka (hesaplar, virman, banka ekstresi içe aktarma + eşleştirme)
- Raporlar (mali müşavir raporu, KDV pozisyonu, KKEG, vadesi geçen alacaklar, nakit tahmini, burn/runway) · Vergi takvimi + bildirim zili · 4 şirket türü (şahıs/LTD/AŞ/serbest meslek)
- Üstün Göz `/admin` (süper admin) · YERNEX AI asistan (canlı bağlam, `YERNEX_AI_OFFLINE` ile kural modu)
- V2.1-A: Pazar & Rakip Analizi, Finansal Risk Raporları · V2.1-B: AI Vision fiş okuma, tekrarlayan faturalar
- V3.0-1: CRM Teklifleri (→ faturaya dönüşüm), Projeler (kârlılık, bütçe), Evrak & Sözleşme Kasası (bitiş uyarıları)
- V3.0-2: Ekip (personel, izin, tek tıkla bordro gideri), Hedefler (OKR) + What-If nakit ömrü simülatörü, kayıtları projeye bağlama
- Sihirbaz (şirket oluşturma), tema (Obsidian & Emerald, koyu/açık), Electron masaüstü (gömülü / `YERNEX_REMOTE_URL` uzak)
- Demo kilidi `YERNEX_DEMO_LOCK` + hızlı demo girişi + ayrı demo veritabanı + demo paketi — §10.7

## Ortam & veritabanı
- **Migration:** 7 migration, son `20261206200000_v3_team_goals_payroll`; ana veritabanında `migrate status` = güncel.
- **Ana veritabanı:** Supabase (gerçek). Gerçek veri = **3 kullanıcı, 2 şirket**; test artığı yok (2026-12-06 kontrol edildi).
- **`.env` anahtar adları:** `DATABASE_URL`, `AUTH_SECRET`, `ANTHROPIC_API_KEY`, `AI_MODEL`, `SUPER_ADMIN_EMAIL`. Demo kilidi yok yani kapalı. İsteğe bağlı: `YERNEX_AI_OFFLINE`, `DATABASE_CONNECTION_LIMIT`, `STORAGE_DIR`, `YERNEX_REMOTE_URL`, `YERNEX_DEMO_LOCK` (§9).
- **Demo veritabanı:** ayrı Supabase projesi "YERNEX Demo" (`kfqlkpbksmnshpepesxy`, eu-central-1). `yernex_app` yalnız veri okuyup yazar (DML), `yernex_owner` migrasyon için. 1 kullanıcı (`demo@yernex.app`), 1 şirket (VKN 9876543217).
  - Bağlantılar `.demo/demo.env` (uygulama rolü, pakete girer) ve `.demo/owner.env` (migrasyon, **pakete girmez**) içinde; ikisi de gitignore'da.
  - Ücretsiz proje uzun süre kullanılmazsa duraklar; Supabase panelinden yeniden başlatılır.
- **Demo şeması güncelleme:** yeni migration eklenirse `.demo/owner.env` ile `npx prisma migrate deploy` çalıştırılır.
- **`dist/`:**
  - `YERNEX-Setup-0.1.0.exe` + `YERNEX-Portable-0.1.0.exe`: kişisel sürüm, `316fe08`. Ayarlar `%APPDATA%\YERNEX\.env` dosyasından okunur.
  - `YERNEX-Demo-Setup.exe` (163 MB): arkadaşlar için demo paketi, `ffa09e9`. Giriş `demo@yernex.app` / `Demo2026!`.
  - `dist/win-unpacked` şu an demo sürümünü içerir.
- **Komutlar:**
  - Kalite: `npm run typecheck` · `npx eslint src tests scripts electron` · `npm test` (274) · `npm run build`
  - E2E: `npm run test:e2e` (sunucu `:3123`'te, `YERNEX_AI_OFFLINE=1` ile; ~10+ dk) · `node tests/e2e/demo-lock.e2e.mjs` (demo sunucusu `:3124`'te, kilit açık)
  - Paket: `npm run electron:build` (kişisel) · `npm run electron:build:demo` (demo) · `npm run demo:showcase-seed` (demo verisini sıfırlar)

## Bilinen eksikler
- Yarım kalan iş **yok**; tüm değişiklikler commit'li ve push'lu.
- Exe'ler imzasız (SmartScreen uyarısı); otomatik güncelleme yok (electron-updater).
- Bordro parametreleri (asgari ücret, SGK tavanı, vergi dilimleri) koda gömülü; yıllık güncelleme için ayarlar ekranı yok.
- Resmî tatiller izin hesabına dahil değil. Teklif revizyonu ve e-postayla gönderim yok.
- Fiş/evrak dosyaları yerel `storage/` klasöründe; üretim için Supabase Storage/S3 gerekir. GİB e-Fatura entegrasyonu yok.
- Demo hesabı herkesçe paylaşılır; veri bozulursa kilit açık `:3124` sunucusu + `npm run demo:showcase-seed` ile sıfırlanır.

## Sıradaki adım (yeni oturumda ilk iş)
1. `git status` ve `git log -1` ile `ffa09e9` (veya bu HANDOFF commit'i) üzerinde temiz olduğunu doğrula.
2. Kullanıcıya V3.0 Faz 3 adaylarını sor: (a) bordro parametreleri ayarlar ekranı + resmî tatiller, (b) teklif revizyonu ve PDF/e-posta, (c) dosya deposunu Supabase Storage'a taşıma, (d) kod imzalama + otomatik güncelleme.

/**
 * Vitrin (demo) kilidi — `YERNEX_DEMO_LOCK=true`.
 *
 * Arkadaşlara dağıtılan demo paketinde açılır (ayrı, yalnızca demo verisi içeren veritabanıyla birlikte):
 *  - Yalnızca demo kullanıcısı giriş yapabilir; yalnızca demo şirketi (sabit VKN) görünür ve erişilebilir.
 *  - Kayıt, yeni şirket oluşturma ve şifre değişikliği kapalıdır.
 *  - Üstün Göz (`/admin`, `/api/v1/admin/*`) her koşulda 403; `isSuperAdmin` daima false.
 * Bu kilit uygulama düzeyindedir; asıl izolasyon demo paketinin ayrı veritabanına bağlanmasıdır.
 */
export const DEMO_EMAIL = "demo@yernex.app";
/** Paylaşılan vitrin şifresi (gizli değildir; demo kullanıcılarına iletilir). */
export const DEMO_PASSWORD = "Demo2026!";
export const DEMO_USER_NAME = "Demo Kullanıcı";
export const DEMO_COMPANY_NAME = "YERNEX Demo Teknoloji A.Ş.";
/** Demo şirketinin VKN'si (10 hane, sağlama haneli). Şirket VKN'si sonradan değiştirilemez. */
export const DEMO_COMPANY_TAX_NUMBER = "9876543217";

export function isDemoLock() {
  const v = (process.env.YERNEX_DEMO_LOCK ?? "").trim().toLowerCase();
  return v === "true" || v === "1" || v === "yes";
}

export const DEMO_LOCKED_MESSAGE = "Bu işlem demo sürümünde kapalıdır.";

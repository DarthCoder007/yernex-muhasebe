import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth/jwt";
import { prisma } from "@/lib/prisma";
import { isDemoLock } from "@/lib/demo";

/**
 * İyimser oturum kontrolü (yalnızca sayfa rotaları).
 * Kesin yetki kontrolü layout/servis katmanında tekrar yapılır;
 * /api/v1 rotaları kendi 401 JSON yanıtlarını döndürür.
 */
const AUTH_PAGES = ["/giris", "/kayit"];

/**
 * Üstün Göz (/admin): sayfa içeriği Suspense ile stream edildiğinden sayfadaki forbidden()
 * HTTP 200 ile döner. Gerçek 403 durum kodu için yetki burada, akış başlamadan doğrulanır
 * (Proxy Node.js runtime'ında çalışır; tek indeksli sorgu).
 */
async function isSuperAdmin(userId: string) {
  if (isDemoLock()) return false;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { isSuperAdmin: true, isActive: true } });
  return !!u?.isSuperAdmin && u.isActive;
}

const FORBIDDEN_HTML = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>403 · YERNEX</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a}@media(prefers-color-scheme:dark){body{background:#0b0f0e;color:#e2e8f0}}main{max-width:28rem;padding:2rem;text-align:center}p{color:#64748b;line-height:1.6}a{display:inline-block;margin-top:1rem;padding:.6rem 1rem;border-radius:.6rem;background:#059669;color:#fff;text-decoration:none;font-weight:600}</style></head>
<body><main><h1>403 · Erişim engellendi</h1><p>Sistem Yönetimi (Üstün Göz) yalnızca süper admin yetkisine sahip kullanıcılara açıktır.</p><a href="/">Genel Bakış'a dön</a></main></body></html>`;

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const session = await verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  const isAuthPage = AUTH_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const under = (p: string) => pathname === p || pathname.startsWith(`${p}/`);

  // Demo kilidi: kayıt, yeni şirket ve şifre değişikliği sayfaları kapalı.
  if (isDemoLock() && (req.method === "GET" || req.method === "HEAD")) {
    if (under("/kayit")) return NextResponse.redirect(new URL("/giris", req.url));
    if (under("/sirket-olustur") || under("/sifre-degistir")) return NextResponse.redirect(new URL(session ? "/" : "/giris", req.url));
  }

  // Sunucu oturumu geçersiz saydı (askıya alma, şifre değişimi, silinen kullanıcı): çerezi temizle.
  if (isAuthPage && req.nextUrl.searchParams.has("oturum")) {
    const res = NextResponse.next();
    res.cookies.delete(SESSION_COOKIE);
    res.cookies.delete("active_company");
    return res;
  }

  if (!session && !isAuthPage) {
    const url = new URL("/giris", req.url);
    if (pathname !== "/") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  // Yalnızca sayfa görüntülemeleri yönlendirilir. Giriş/kayıt server action'ları (POST) geçer:
  // eski bir /giris sekmesinden ya da çift tıklamayla gelen giriş, yönlendirme yerine yeni
  // oturumu başlatır (aksi halde istemci "unexpected response" hatası verir ve kullanıcı kilitlenir).
  if (session && isAuthPage && (req.method === "GET" || req.method === "HEAD")) {
    return NextResponse.redirect(new URL("/", req.url));
  }
  if (under("/admin") && (isDemoLock() || (session && !(await isSuperAdmin(session.sub))))) {
    return new NextResponse(FORBIDDEN_HTML, { status: 403, headers: { "content-type": "text/html; charset=utf-8" } });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
};

import { NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { ServiceError } from "@/lib/errors";
import { headers } from "next/headers";
import { getActiveCompanyCookie, getCurrentUser, getSession } from "@/lib/auth/session";
import type { Actor } from "@/services/context";
import type { SessionPayload } from "@/lib/auth/jwt";
import { isDemoLock } from "@/lib/demo";

/**
 * REST v1 yanıt zarfı — web ve mobil istemciler aynı formatı alır:
 *   başarılı: { data: ... }
 *   hata:     { error: { code, message, fieldErrors? } }
 */
export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ data }, init);
}

export function fail(err: unknown) {
  // Next.js'in dahili kontrol akışı hatalarını (redirect, prerender iptali vb.) yutma.
  unstable_rethrow(err);
  if (err instanceof ServiceError) {
    return NextResponse.json(
      { error: { code: err.code, message: err.message, fieldErrors: err.fieldErrors } },
      { status: err.status },
    );
  }
  if (err instanceof SyntaxError) {
    return NextResponse.json({ error: { code: "BAD_REQUEST", message: "Geçersiz JSON gövdesi." } }, { status: 400 });
  }
  console.error("[api] beklenmeyen hata", err);
  return NextResponse.json({ error: { code: "INTERNAL", message: "Beklenmeyen bir hata oluştu." } }, { status: 500 });
}

/**
 * Şirket bağlamı gerektiren endpoint'ler için sarmalayıcı.
 * Aktif şirket `X-Company-Id` başlığından (mobil) ya da aktif şirket cookie'sinden (web) okunur.
 * Üyelik ve rol kontrolü servis katmanında (`authorize`) yapılır.
 */
export async function withActor<T>(fn: (actor: Actor) => Promise<T>, init?: ResponseInit) {
  try {
    return ok(await fn(await resolveActor()), init);
  } catch (err) {
    return fail(err);
  }
}

/** Oturum + aktif şirketi çözer; JSON dışı yanıt veren endpoint'ler (dosya vb.) doğrudan kullanır. */
export async function resolveActor(): Promise<Actor> {
  const user = await getCurrentUser();
  if (!user) throw new ServiceError("UNAUTHORIZED", "Oturum açmanız gerekiyor.");
  if (user.mustChangePassword) {
    throw new ServiceError("FORBIDDEN", "Devam etmeden önce geçici şifrenizi değiştirmelisiniz (POST /api/v1/auth/change-password).");
  }
  const companyId = (await headers()).get("x-company-id") ?? (await getActiveCompanyCookie());
  if (!companyId) {
    throw new ServiceError("VALIDATION", "Şirket seçilmedi. İstekte 'X-Company-Id' başlığını gönderin.");
  }
  return { userId: user.id, companyId };
}

/** URL sorgu parametrelerini düz nesneye çevirir. */
export function searchParamsOf(req: Request) {
  return Object.fromEntries(new URL(req.url).searchParams);
}

/**
 * İstek gövdesini okur: JSON ya da multipart/form-data (dosya yüklemeli formlar).
 * multipart'ta File alanları `files` içinde, diğerleri `body` içinde döner.
 */
export async function readBody(req: Request): Promise<{ body: Record<string, unknown>; files: Record<string, File> }> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("multipart/form-data")) {
    const form = await req.formData();
    const body: Record<string, unknown> = {};
    const files: Record<string, File> = {};
    for (const [k, v] of form.entries()) {
      if (typeof v === "string") body[k] = v;
      else files[k] = v;
    }
    return { body, files };
  }
  return { body: await req.json(), files: {} };
}

/** Oturum gerektiren endpoint'ler için sarmalayıcı. */
export async function withSession<T>(fn: (session: SessionPayload) => Promise<T>, init?: ResponseInit) {
  try {
    const session = await getSession();
    // Token'ın yanında kullanıcının hâlâ aktif olduğu ve şifresinin değişmediği doğrulanır.
    if (!session || !(await getCurrentUser())) throw new ServiceError("UNAUTHORIZED", "Oturum açmanız gerekiyor.");
    return ok(await fn(session), init);
  } catch (err) {
    return fail(err);
  }
}


/**
 * Üstün Göz (süper admin) uç noktaları için sarmalayıcı: oturum + aktif kullanıcı zorunlu;
 * süper admin kontrolü servis katmanında (requireSuperAdmin) veritabanından yapılır → aksi 403.
 */
export async function withAdmin<T>(fn: (userId: string) => Promise<T>, init?: ResponseInit) {
  try {
    if (isDemoLock()) throw new ServiceError("FORBIDDEN", "Üstün Göz demo sürümünde kapalıdır.");
    const user = await getCurrentUser();
    if (!user) throw new ServiceError("UNAUTHORIZED", "Oturum açmanız gerekiyor.");
    return ok(await fn(user.id), init);
  } catch (err) {
    return fail(err);
  }
}

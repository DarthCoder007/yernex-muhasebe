import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  signSessionToken,
  verifySessionToken,
  type SessionPayload,
} from "./jwt";
import { prisma } from "@/lib/prisma";
import { isDemoLock } from "@/lib/demo";

export const ACTIVE_COMPANY_COOKIE = "active_company";

/**
 * Oturumu çözer. Önce `Authorization: Bearer <token>` (mobil istemci),
 * yoksa httpOnly cookie (web) okunur.
 */
export const getSession = cache(async (): Promise<SessionPayload | null> => {
  const auth = (await headers()).get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) {
    return verifySessionToken(auth.slice(7).trim());
  }
  return verifySessionToken((await cookies()).get(SESSION_COOKIE)?.value);
});

export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  isSuperAdmin: boolean;
  mustChangePassword: boolean;
};

const LAST_SEEN_THROTTLE_MS = 5 * 60_000;

/**
 * Oturumu doğrular ve kullanıcının güncel durumunu kontrol eder:
 *  - kullanıcı silinmiş veya askıya alınmışsa (isActive=false) → null
 *  - token, son şifre değişiminden (passwordChangedAt) önce imzalanmışsa → null
 * Ayrıca "son etkinlik" zamanını en fazla 5 dakikada bir günceller (Üstün Göz: aktif oturumlar).
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await getSession();
  if (!session) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.sub },
    select: {
      id: true,
      email: true,
      name: true,
      isActive: true,
      isSuperAdmin: true,
      mustChangePassword: true,
      passwordChangedAt: true,
      lastSeenAt: true,
    },
  });
  if (!user || !user.isActive) return null;
  if (user.passwordChangedAt && (session.iat ?? 0) < Math.floor(user.passwordChangedAt.getTime() / 1000)) return null;

  const now = Date.now();
  if (!user.lastSeenAt || now - user.lastSeenAt.getTime() > LAST_SEEN_THROTTLE_MS) {
    // Yanıtı bekletmez; hata olursa yalnızca loglanır.
    prisma.user
      .update({ where: { id: user.id }, data: { lastSeenAt: new Date(now) } })
      .catch((e) => console.warn("[auth] lastSeenAt güncellenemedi", e?.message));
  }
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    // Demo kilidinde Üstün Göz yetkisi hiçbir koşulda verilmez.
    isSuperAdmin: user.isSuperAdmin && !isDemoLock(),
    mustChangePassword: user.mustChangePassword && !isDemoLock(),
  };
});

/**
 * Sayfalar ve server action'lar için: oturum yoksa giriş sayfasına yönlendirir.
 * Token geçerli ama kullanıcı askıda/silinmiş/şifresi değişmişse "?oturum=sonlandi" ile
 * gider; proxy bu durumda çerezi siler (aksi halde /giris ↔ / döngüsü oluşurdu).
 */
export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect((await getSession()) ? "/giris?oturum=sonlandi" : "/giris");
  return user;
}

/** Web oturumu için token üretir ve cookie'ye yazar. Token'ı mobil için de döndürür. */
export async function startSession(payload: SessionPayload): Promise<string> {
  const token = await signSessionToken(payload);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return token;
}

export async function endSession() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
  store.delete(ACTIVE_COMPANY_COOKIE);
}

export async function getActiveCompanyCookie() {
  return (await cookies()).get(ACTIVE_COMPANY_COOKIE)?.value ?? null;
}

export async function setActiveCompanyCookie(companyId: string) {
  (await cookies()).set(ACTIVE_COMPANY_COOKIE, companyId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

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

/** Oturum + kullanıcının veritabanında hâlâ var olduğunu doğrular. */
export const getCurrentUser = cache(async () => {
  const session = await getSession();
  if (!session) return null;
  return prisma.user.findUnique({
    where: { id: session.sub },
    select: { id: true, email: true, name: true },
  });
});

/** Sayfalar ve server action'lar için: oturum yoksa giriş sayfasına yönlendirir. */
export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/giris");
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

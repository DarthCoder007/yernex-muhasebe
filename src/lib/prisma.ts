import { PrismaClient } from "@prisma/client";

/**
 * Bağlantı havuzu sınırı. Prisma varsayılanı (CPU × 2 + 1) çok çekirdekli makinede
 * Supabase session pooler'ın istemci sınırını aşabiliyor ve paralel sorgularda
 * "Can't reach database server" (P1001) hatasına yol açıyordu. URL'de
 * `connection_limit` yoksa `DATABASE_CONNECTION_LIMIT` (varsayılan 5) eklenir;
 * fazla istekler havuzda sıraya girer.
 */
function datasourceUrl() {
  const raw = process.env.DATABASE_URL;
  if (!raw || /[?&]connection_limit=/.test(raw)) return undefined;
  const limit = Number(process.env.DATABASE_CONNECTION_LIMIT) || 5;
  return `${raw}${raw.includes("?") ? "&" : "?"}connection_limit=${limit}`;
}

// Geliştirmede hot-reload sırasında birden fazla istemci (ve havuz) açılmasını önler.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasourceUrl: datasourceUrl(),
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

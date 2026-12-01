import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Masaüstü (Electron) ve Docker için izole sunucu çıktısı: .next/standalone/server.js
  // `next dev` / `next start` bundan etkilenmez; paketleme betiği static + public'i kopyalar.
  output: "standalone",
  // Fiş/fatura görseli yüklemeleri (en fazla 5 MB) + multipart ek yükü.
  experimental: {
    serverActions: { bodySizeLimit: "6mb" },
    // forbidden() → app/forbidden.tsx (Üstün Göz yetki sınırı)
    authInterrupts: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

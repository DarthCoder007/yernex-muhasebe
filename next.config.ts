import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Fiş/fatura görseli yüklemeleri (en fazla 5 MB) + multipart ek yükü.
  experimental: {
    serverActions: { bodySizeLimit: "6mb" },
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

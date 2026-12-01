"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";

/** Obsidian & Emerald: varsayılan koyu tema; kullanıcı açık temaya geçebilir (tercih localStorage'da). */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange>
      {children}
    </NextThemesProvider>
  );
}

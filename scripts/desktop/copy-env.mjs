#!/usr/bin/env node
/**
 * npm run electron:env — proje kökündeki .env'i masaüstü uygulamasının ayar klasörüne kopyalar:
 *   %APPDATA%\YERNEX\.env
 * Kurulu .exe gizli anahtarları pakette taşımaz; bu dosyadan okur. Var olan dosyanın üzerine
 * yalnızca --force ile yazılır. Değerler ekrana basılmaz.
 */
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const src = path.join(process.cwd(), ".env");
const base = process.env.APPDATA ?? path.join(os.homedir(), process.platform === "darwin" ? "Library/Application Support" : ".config");
const dest = path.join(base, "YERNEX", ".env");

if (!existsSync(src)) {
  console.error("✗ Proje kökünde .env yok (.env.example'dan oluşturun).");
  process.exit(1);
}
if (existsSync(dest) && !process.argv.includes("--force")) {
  console.log(`• Zaten var: ${dest}\n  Üzerine yazmak için: npm run electron:env -- --force`);
  process.exit(0);
}
mkdirSync(path.dirname(dest), { recursive: true });
copyFileSync(src, dest);
console.log(`✓ Ayarlar kopyalandı → ${dest}`);

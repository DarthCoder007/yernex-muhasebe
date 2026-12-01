#!/usr/bin/env node
/**
 * `next build` (output: "standalone") çıktısını Electron paketine hazırlar → .desktop-server/
 *
 *  - Turbopack'in .next/node_modules altındaki junction/symlink'leri MUTLAK yol taşır;
 *    klasör taşınınca kırılırlar. Bu yüzden her şey dereference edilerek gerçek kopya yapılır.
 *  - GÜVENLİK: Next standalone çıktısı proje kökündeki `.env` dosyasını da kopyalar.
 *    Gizli anahtarlar (.env*) ASLA pakete girmez; masaüstü uygulaması bunları kullanıcının
 *    %APPDATA%\YERNEX\.env dosyasından okur (bkz. electron/main.mjs).
 *  - Çalışma zamanında gerekmeyen kaynak (src/) ve yerel fiş deposu (storage/) atlanır.
 *  - public/ ve .next/static/ standalone'a varsayılan olarak kopyalanmaz; burada eklenir.
 */
import { cpSync, existsSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const standalone = path.join(root, ".next", "standalone");
const out = path.join(root, ".desktop-server");

if (!existsSync(path.join(standalone, "server.js"))) {
  console.error('✗ .next/standalone/server.js yok. Önce `next build` çalıştırın (next.config.ts → output: "standalone").');
  process.exit(1);
}

const SKIP_TOP = new Set(["src", "storage"]);
const isSecret = (name) => name === ".env" || name.startsWith(".env.");

rmSync(out, { recursive: true, force: true });

cpSync(standalone, out, {
  recursive: true,
  dereference: true,
  filter: (src) => {
    const rel = path.relative(standalone, src);
    if (!rel) return true;
    const parts = rel.split(path.sep);
    if (parts.length === 1 && SKIP_TOP.has(parts[0])) return false;
    return !isSecret(path.basename(src));
  },
});
cpSync(path.join(root, ".next", "static"), path.join(out, ".next", "static"), { recursive: true });
if (existsSync(path.join(root, "public"))) cpSync(path.join(root, "public"), path.join(out, "public"), { recursive: true });

// --- Doğrulamalar -----------------------------------------------------------
const problems = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (isSecret(name)) problems.push(`gizli dosya pakette: ${path.relative(out, p)}`);
    if (statSync(p).isDirectory()) walk(p);
  }
};
walk(out);
for (const must of ["server.js", ".next/static", "node_modules/next", "node_modules/.prisma/client"]) {
  if (!existsSync(path.join(out, must))) problems.push(`eksik: ${must}`);
}
const engines = readdirSync(path.join(out, "node_modules/.prisma/client")).filter((f) => f.startsWith("query_engine-windows"));
if (process.platform === "win32" && engines.length === 0) problems.push("eksik: Prisma Windows query engine");

if (problems.length) {
  console.error("✗ Masaüstü sunucu paketi hatalı:\n  - " + problems.join("\n  - "));
  process.exit(1);
}
console.log(`✓ .desktop-server hazır (.env yok, junction'lar çözüldü, static + public eklendi)`);

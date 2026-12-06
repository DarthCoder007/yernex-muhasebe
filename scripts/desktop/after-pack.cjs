/**
 * electron-builder afterPack kancası.
 * electron-builder, extraResources içindeki üst düzey `node_modules` klasörünü sessizce atlar.
 * Next.js standalone sunucusunun bağımlılıklarını (Prisma motoru dahil) burada elle kopyalar ve
 * kurulum dosyaları (NSIS/portable) üretilmeden önce paketi doğrularız.
 */
const { cpSync, existsSync, readdirSync } = require("node:fs");
const path = require("node:path");

/** @param {{ appOutDir: string, packager: { projectDir?: string, info?: { projectDir: string } } }} context */
exports.default = async function afterPack(context) {
  const projectDir = context.packager.projectDir ?? context.packager.info.projectDir;
  const src = path.join(projectDir, ".desktop-server", "node_modules");
  const serverDir = path.join(context.appOutDir, "resources", "server");
  const dest = path.join(serverDir, "node_modules");

  if (!existsSync(src)) throw new Error(`afterPack: ${src} yok — önce "npm run electron:prepare" çalıştırın.`);
  cpSync(src, dest, { recursive: true, dereference: true });

  const problems = [];
  for (const must of ["server.js", ".next/static", "node_modules/next", "node_modules/.prisma/client"]) {
    if (!existsSync(path.join(serverDir, must))) problems.push(`eksik: ${must}`);
  }
  const prismaDir = path.join(serverDir, "node_modules/.prisma/client");
  if (existsSync(prismaDir) && !readdirSync(prismaDir).some((f) => f.startsWith("query_engine-windows"))) {
    problems.push("eksik: Prisma Windows query engine");
  }
  const walk = (dir) => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      if (name.name === ".env" || name.name.startsWith(".env.")) problems.push(`gizli dosya pakette: ${path.join(dir, name.name)}`);
      if (name.isDirectory()) walk(path.join(dir, name.name));
    }
  };
  walk(context.appOutDir);

  // Demo (vitrin) paketi: demo.env yalnızca demo veritabanı + kilit ayarlarını içermelidir.
  const demoEnv = path.join(context.appOutDir, "resources", "demo.env");
  if (existsSync(demoEnv)) {
    const text = require("node:fs").readFileSync(demoEnv, "utf8");
    const keys = [...text.matchAll(/^\s*([A-Z_][A-Z0-9_]*)\s*=/gm)].map((m) => m[1]);
    const allowed = new Set(["DATABASE_URL", "AUTH_SECRET", "YERNEX_DEMO_LOCK", "YERNEX_AI_OFFLINE"]);
    for (const k of keys) if (!allowed.has(k)) problems.push(`demo.env izin verilmeyen anahtar: ${k}`);
    if (!/^YERNEX_DEMO_LOCK\s*=\s*"?true"?\s*$/m.test(text)) problems.push("demo.env: YERNEX_DEMO_LOCK=true değil");
    if (!/^YERNEX_AI_OFFLINE\s*=\s*"?true"?\s*$/m.test(text)) problems.push("demo.env: YERNEX_AI_OFFLINE=true değil");
    if (/postgres\.[a-z0-9]+:|yernex_owner|sk-ant-/i.test(text)) problems.push("demo.env: yetkili veritabanı rolü veya Anthropic anahtarı içeriyor");
    if (!problems.length) console.log("  • afterPack: demo.env doğrulandı (kilit açık, AI çevrimdışı, kısıtlı demo rolü)");
  }
  if (problems.length) throw new Error("afterPack doğrulaması başarısız:\n - " + problems.join("\n - "));
  console.log("  • afterPack: sunucu node_modules kopyalandı, paket doğrulandı (.env yok)");
};

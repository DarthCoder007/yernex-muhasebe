#!/usr/bin/env node
/**
 * npm run electron:build:demo — arkadaşlara dağıtılacak vitrin paketi: dist/YERNEX-Demo-Setup.exe
 *
 * Gereken: .demo/demo.env (gitignore'da) → AYRI demo veritabanı (kısıtlı yernex_app rolü), demoya özel
 * AUTH_SECRET, YERNEX_DEMO_LOCK=true, YERNEX_AI_OFFLINE=true. Projenin kendi .env dosyasına dokunulmaz;
 * derleme demo kilidi açık ortamla yapılır, paket yalnızca demo.env'i okur.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const demoEnv = path.join(root, ".demo", "demo.env");
if (!existsSync(demoEnv)) {
  console.error("✗ .demo/demo.env yok. Demo veritabanı bağlantısını bu dosyaya yazın (bkz. ARCHITECTURE.md §10.7).");
  process.exit(1);
}
const text = readFileSync(demoEnv, "utf8");
for (const k of ["DATABASE_URL", "AUTH_SECRET"]) {
  if (!new RegExp(`^${k}=`, "m").test(text)) {
    console.error(`✗ .demo/demo.env içinde ${k} yok.`);
    process.exit(1);
  }
}

const env = { ...process.env, YERNEX_DEMO_LOCK: "true", YERNEX_AI_OFFLINE: "true", SUPER_ADMIN_EMAIL: "", ANTHROPIC_API_KEY: "" };
const run = (cmd) => {
  console.log(`\n› ${cmd}`);
  const r = spawnSync(cmd, { stdio: "inherit", shell: true, env });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
run("npm run electron:prepare");
run("npx electron-builder --win --x64 --config electron-builder-demo.yml");
console.log("\n✓ dist/YERNEX-Demo-Setup.exe hazır");

#!/usr/bin/env node
/**
 * npm run electron:dev — `next dev`'i başlatır, hazır olunca Electron penceresini ona bağlar.
 * Pencere kapanınca Next sürecini (alt süreçleriyle birlikte) sonlandırır.
 * Port: DEV_PORT (varsayılan 3000).
 */
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const port = process.env.DEV_PORT ?? "3000";
const url = `http://localhost:${port}`;

const nextBin = require.resolve("next/dist/bin/next");
const electronExe = require("electron"); // Node'dan require edilince Electron yürütülebilir dosyasının yolunu döndürür

const next = spawn(process.execPath, [nextBin, "dev", "-p", port], { stdio: "inherit", env: process.env });

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}

async function waitForNext() {
  for (let i = 0; i < 240; i++) {
    if (next.exitCode !== null) throw new Error("next dev kapandı");
    try {
      await fetch(`${url}/giris`, { redirect: "manual", signal: AbortSignal.timeout(2000) });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error(`${url} 120 sn içinde yanıt vermedi`);
}

try {
  await waitForNext();
} catch (e) {
  console.error(`✗ ${e.message}`);
  killTree(next);
  process.exit(1);
}

console.log(`\n▶ Electron → ${url}\n`);
const env = { ...process.env, YERNEX_DEV_URL: url };
delete env.ELECTRON_RUN_AS_NODE;
const electron = spawn(electronExe, ["."], { stdio: "inherit", env });

const shutdown = (code = 0) => {
  killTree(electron);
  killTree(next);
  process.exit(code);
};
electron.on("exit", (code) => shutdown(code ?? 0));
next.on("exit", () => shutdown(1));
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

/**
 * YERNEX · by Shevodesign — Electron ana süreci (Windows masaüstü kabuğu)
 *
 * Hibrit başlatma (öncelik sırasıyla):
 *   1. YERNEX_REMOTE_URL   → uzak (SaaS) sunucuyu açar; yerel sunucu/gizli anahtar gerekmez.
 *   2. YERNEX_DEV_URL      → yalnızca paketlenmemiş geliştirmede (`npm run electron:dev`): `next dev`'e bağlanır.
 *   3. Gömülü (varsayılan) → boş bir yerel port bulur, Next.js standalone sunucusunu
 *                            Electron'un kendi Node'u ile (utilityProcess) başlatır ve pencereyi ona bağlar.
 *
 * Ayar dosyası (.env) — pakete GİRMEZ:
 *   - Paketli uygulama : %APPDATA%\YERNEX\.env
 *   - Geliştirme       : proje kökündeki .env
 *   - Her ikisi de YERNEX_ENV_FILE ile değiştirilebilir.
 *   YERNEX_REMOTE_URL hem ortamdan hem bu dosyadan okunur → SaaS'a geçiş tek satırdır.
 *
 * Demo (vitrin) paketi: `npm run electron:build:demo` resources/demo.env ekler. Bu dosya varsa uygulama
 * "YERNEX Demo" adıyla ayrı bir ayar klasörü (%APPDATA%\YERNEX Demo) kullanır ve YALNIZCA demo.env'i okur —
 * aynı bilgisayardaki gerçek YERNEX kurulumunun .env dosyası hiçbir koşulda yüklenmez.
 */
import { app, BrowserWindow, dialog, Menu, session, shell, utilityProcess } from "electron";
import { createWriteStream, existsSync, mkdirSync, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");

const DEMO_ENV_FILE = app.isPackaged ? path.join(process.resourcesPath, "demo.env") : null;
const IS_DEMO = !!DEMO_ENV_FILE && existsSync(DEMO_ENV_FILE);
const WINDOW_TITLE = IS_DEMO ? "YERNEX Demo · by Shevodesign" : "YERNEX · by Shevodesign";
const BG = "#0B0F14";
const SERVER_HOST = "127.0.0.1";
const BOOT_TIMEOUT_MS = 60_000;

// userData yolu uygulama adından türetilir: %APPDATA%\YERNEX (dev'de de aynı klasör).
app.setName(IS_DEMO ? "YERNEX Demo" : "YERNEX");
app.setAppUserModelId(IS_DEMO ? "com.shevodesign.yernex.demo" : "com.shevodesign.yernex");

/** @type {Electron.UtilityProcess | null} */
let server = null;
/** @type {BrowserWindow | null} */
let win = null;
let quitting = false;

// ---------------------------------------------------------------------------
// Ayarlar
// ---------------------------------------------------------------------------

/** Basit .env ayrıştırıcı: KEY=VALUE, tırnaklar, # yorum satırları. Değerler loglanmaz. */
function parseEnvFile(file) {
  const out = {};
  if (!existsSync(file)) return out;
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, "");
    out[m[1]] = v;
  }
  return out;
}

function envFilePath() {
  if (IS_DEMO) return /** @type {string} */ (DEMO_ENV_FILE);
  if (process.env.YERNEX_ENV_FILE) return path.resolve(process.env.YERNEX_ENV_FILE);
  return app.isPackaged ? path.join(app.getPath("userData"), ".env") : path.join(PROJECT_ROOT, ".env");
}

/** Yalnızca http(s) URL'lerini kabul eder; sondaki / atılır. */
function normalizeUrl(value) {
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href.replace(/\/$/, "") : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Günlük (log) — %APPDATA%\YERNEX\logs\server.log
// ---------------------------------------------------------------------------

function openLog() {
  const dir = path.join(app.getPath("userData"), "logs");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "server.log");
  const stream = createWriteStream(file, { flags: "a" });
  stream.write(`\n=== ${new Date().toISOString()} · YERNEX ${app.getVersion()} ===\n`);
  return { file, stream };
}

// ---------------------------------------------------------------------------
// Gömülü Next.js sunucusu
// ---------------------------------------------------------------------------

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, SERVER_HOST, () => {
      const { port } = /** @type {net.AddressInfo} */ (srv.address());
      srv.close(() => resolve(port));
    });
  });
}

function serverDir() {
  // Paketli: resources/server (extraResources) · Geliştirme: npm run electron:prepare çıktısı
  return app.isPackaged ? path.join(process.resourcesPath, "server") : path.join(PROJECT_ROOT, ".desktop-server");
}

async function waitForServer(url, child) {
  const started = Date.now();
  let exited = null;
  child.once("exit", (code) => (exited = code));
  while (Date.now() - started < BOOT_TIMEOUT_MS) {
    if (exited !== null) throw new Error(`Yerel sunucu başlatılamadı (çıkış kodu ${exited}).`);
    try {
      const res = await fetch(`${url}/giris`, { redirect: "manual", signal: AbortSignal.timeout(2000) });
      if (res.status > 0) return;
    } catch {
      // henüz hazır değil
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Yerel sunucu zamanında yanıt vermedi.");
}

async function startEmbeddedServer(fileEnv, log) {
  const dir = serverDir();
  const entry = path.join(dir, "server.js");
  if (!existsSync(entry)) {
    throw new Error(`Sunucu paketi bulunamadı: ${entry}\nGeliştirmede önce "npm run electron:prepare" çalıştırın.`);
  }
  const missing = ["DATABASE_URL", "AUTH_SECRET"].filter((k) => !fileEnv[k] && !process.env[k]);
  if (missing.length) {
    const err = new Error(`Eksik ayar: ${missing.join(", ")}`);
    err.code = "MISSING_ENV";
    throw err;
  }

  const port = await freePort();
  const storageDir = path.join(app.getPath("userData"), "storage");
  mkdirSync(storageDir, { recursive: true });

  server = utilityProcess.fork(entry, [], {
    cwd: dir,
    serviceName: "YERNEX Sunucu",
    stdio: "pipe",
    env: {
      ...process.env,
      ...fileEnv,
      NODE_ENV: "production",
      PORT: String(port),
      HOSTNAME: SERVER_HOST,
      // Fiş dosyaları kurulum klasörüne değil kullanıcı klasörüne yazılır.
      STORAGE_DIR: fileEnv.STORAGE_DIR || storageDir,
      NEXT_TELEMETRY_DISABLED: "1",
    },
  });
  server.stdout?.on("data", (d) => log.stream.write(d));
  server.stderr?.on("data", (d) => log.stream.write(d));
  server.once("exit", (code) => {
    log.stream.write(`[sunucu kapandı: ${code}]\n`);
    server = null;
    if (!quitting) {
      dialog.showErrorBox("YERNEX", `Yerel sunucu beklenmedik şekilde kapandı.\nAyrıntılar: ${log.file}`);
      app.quit();
    }
  });

  // Oturum çerezi üretimde `Secure`; Chromium http://localhost'u güvenli bağlam saydığı için
  // pencere "localhost" adıyla açılır (sunucu 127.0.0.1'e bağlı).
  await waitForServer(`http://${SERVER_HOST}:${port}`, server);
  return `http://localhost:${port}`;
}

function stopServer() {
  if (server) {
    server.kill();
    server = null;
  }
}

// ---------------------------------------------------------------------------
// Pencere
// ---------------------------------------------------------------------------

const LOADING_HTML = `<!doctype html><meta charset="utf-8"><title>${WINDOW_TITLE}</title>
<style>
  html,body{margin:0;height:100%;background:${BG};color:#e6edf3;font:500 14px/1.5 system-ui,"Segoe UI",sans-serif}
  body{display:grid;place-items:center}
  .c{display:grid;justify-items:center;gap:18px}
  .m{width:56px;height:56px;border-radius:16px;display:grid;place-items:center;font:900 26px system-ui;color:#fff;
     background:linear-gradient(135deg,#34d399,#059669 55%,#0f766e);box-shadow:0 10px 40px -10px #10b98199;
     animation:p 1.4s ease-in-out infinite}
  .w{letter-spacing:.32em;font-weight:800;font-size:15px}
  .s{color:#8b98a5;font-size:12px}
  @keyframes p{50%{transform:scale(.94);opacity:.85}}
  @media (prefers-reduced-motion:reduce){.m{animation:none}}
</style>
<div class="c"><div class="m">Y</div><div class="w">YERNEX</div><div class="s">Başlatılıyor…</div></div>`;

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: WINDOW_TITLE,
    backgroundColor: BG,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  // Sayfa başlıkları ("Genel Bakış · YERNEX") pencere başlığını değiştirmesin.
  win.on("page-title-updated", (e) => e.preventDefault());
  win.once("ready-to-show", () => win?.show());
  win.on("closed", () => (win = null));
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(LOADING_HTML)}`);
  return win;
}

/** Uygulama kökeni dışındaki her bağlantı sistem tarayıcısında açılır. */
function lockNavigation(appOrigin) {
  const isApp = (url) => {
    try {
      return new URL(url).origin === appOrigin;
    } catch {
      return false;
    }
  };
  const openExternal = (url) => {
    if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url);
  };

  /** @param {Electron.WebContents} contents */
  const guard = (contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      // Aynı köken (ör. fiş görseli target=_blank) → güvenli alt pencere; diğerleri → tarayıcı.
      if (isApp(url)) {
        return {
          action: "allow",
          overrideBrowserWindowOptions: {
            backgroundColor: BG,
            autoHideMenuBar: true,
            webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
          },
        };
      }
      openExternal(url);
      return { action: "deny" };
    });
    contents.on("will-navigate", (e, url) => {
      if (url.startsWith("data:")) return;
      if (!isApp(url)) {
        e.preventDefault();
        openExternal(url);
      }
    });
  };

  // Ana pencere zaten oluşturuldu → doğrudan; sonradan açılan alt pencereler → olayla.
  for (const w of BrowserWindow.getAllWindows()) guard(w.webContents);
  app.on("web-contents-created", (_e, contents) => guard(contents));
}

// ---------------------------------------------------------------------------
// Yaşam döngüsü
// ---------------------------------------------------------------------------

async function boot() {
  const envFile = envFilePath();
  const fileEnv = parseEnvFile(envFile);
  const remote = normalizeUrl((IS_DEMO ? null : process.env.YERNEX_REMOTE_URL) || fileEnv.YERNEX_REMOTE_URL);
  const devUrl = !app.isPackaged ? normalizeUrl(process.env.YERNEX_DEV_URL) : null;

  if (app.isPackaged && !devUrl) Menu.setApplicationMenu(null);
  // Web sayfasının kamera/mikrofon/konum vb. izin istekleri reddedilir.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === "clipboard-sanitized-write" || permission === "notifications"));

  const window = createWindow();
  let target;
  try {
    if (remote) target = remote;
    else if (devUrl) target = devUrl;
    else target = await startEmbeddedServer(fileEnv, openLog());
  } catch (err) {
    if (err?.code === "MISSING_ENV") {
      const folder = path.dirname(envFile);
      const { response } = await dialog.showMessageBox(window, {
        type: "warning",
        title: "YERNEX · Kurulum gerekli",
        message: "Veritabanı ayarları bulunamadı.",
        detail:
          `${err.message}\n\nDATABASE_URL ve AUTH_SECRET içeren .env dosyasını şuraya kaydedin:\n${envFile}\n\n` +
          "Uzak sunucu kullanacaksanız bunun yerine YERNEX_REMOTE_URL=https://… satırı yeterlidir.",
        buttons: ["Klasörü Aç", "Kapat"],
        defaultId: 0,
      });
      if (response === 0) {
        mkdirSync(folder, { recursive: true });
        await shell.openPath(folder);
      }
    } else {
      dialog.showErrorBox("YERNEX başlatılamadı", String(err?.message ?? err));
    }
    app.quit();
    return;
  }

  lockNavigation(new URL(target).origin);
  await window.loadURL(target);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(boot);
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    quitting = true;
    stopServer();
  });
  app.on("will-quit", stopServer);
  process.on("exit", stopServer);
}

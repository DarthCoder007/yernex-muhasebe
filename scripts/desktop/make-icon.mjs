/**
 * YERNEX uygulama ikonunu (512×512 PNG) BrandLogo monogramından üretir → electron/resources/icon.png
 * Çalıştırma: npx electron scripts/desktop/make-icon.mjs   (electron-builder .ico'ya kendisi dönüştürür)
 */
import { app, BrowserWindow } from "electron";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const SIZE = 512;
const html = `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;width:${SIZE}px;height:${SIZE}px;background:transparent;overflow:hidden}
.m{position:absolute;inset:24px;border-radius:112px;display:grid;place-items:center;
   background:linear-gradient(135deg,#34d399 0%,#059669 52%,#0f766e 100%);
   box-shadow:inset 0 0 0 6px rgba(255,255,255,.14)}
.y{font:900 300px/1 "Segoe UI",system-ui,sans-serif;color:#fff;transform:translateY(-6px);
   text-shadow:0 10px 30px rgba(0,0,0,.18)}
.d{position:absolute;right:62px;bottom:62px;width:64px;height:64px;border-radius:50%;background:#fcd34d;
   box-shadow:0 0 0 14px #0b0f14}
</style><div class="m"><span class="y">Y</span></div><div class="d"></div>`;

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: SIZE,
    height: SIZE,
    show: false,
    frame: false,
    transparent: true,
    useContentSize: true,
    webPreferences: { offscreen: true },
  });
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await new Promise((r) => setTimeout(r, 300));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: SIZE, height: SIZE });
  const out = path.join(process.cwd(), "electron", "resources", "icon.png");
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, img.resize({ width: SIZE, height: SIZE }).toPNG());
  console.log(`✓ ${out}`);
  app.quit();
});

// Demo/test sunucusu: http://localhost:3000, YERNEX AI çevrimdışı (Anthropic'e istek atılmaz,
// kural tabanlı yanıt). Çalıştırma: npm run dev:demo
import { spawn } from "node:child_process";

const child = spawn("npx", ["next", "dev", "-p", process.env.PORT ?? "3000"], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, YERNEX_AI_OFFLINE: "true" },
});
child.on("exit", (code) => process.exit(code ?? 0));

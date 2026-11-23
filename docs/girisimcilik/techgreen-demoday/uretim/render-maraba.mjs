// Renders the representative MARABA-I images (stand/maraba-3d/sahne.html, three.js)
// to stand/maraba-3d/: maraba-<scene>.jpg (studio: .png with transparency) and
// maraba-<scene>.json (screen positions of the parts, 0..1, for callouts).
// Usage: node uretim/render-maraba.mjs [orchard studio twin] [--w 3600 --h 2250]
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, extname } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(new URL("../../../../apps/web/package.json", import.meta.url));
const { chromium } = require("@playwright/test");

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../../..");
const OUT = join(HERE, "../stand/maraba-3d");
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? +args[i + 1] : d; };
const W = opt("--w", 3600), H = opt("--h", 2250);
const scenes = args.filter((a, i) => !a.startsWith("--") && !(args[i - 1] || "").startsWith("--"));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript" };

const server = createServer(async (req, res) => {
  try {
    const p = join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (!p.startsWith(ROOT)) throw new Error("outside");
    res.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream" });
    res.end(await readFile(p));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
for (const scene of scenes.length ? scenes : ["orchard", "studio", "twin"]) {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  page.on("console", (m) => m.type() === "error" && console.log("console", m.text()));
  const t0 = Date.now();
  await page.goto(`http://127.0.0.1:${port}/docs/girisimcilik/techgreen-demoday/stand/maraba-3d/sahne.html?scene=${scene}&w=${W}&h=${H}`);
  await page.waitForFunction(() => window.__done === true, null, { timeout: 600000, polling: 1000 });
  const alpha = scene === "studio";
  const file = join(OUT, `maraba-${scene}.${alpha ? "png" : "jpg"}`);
  // read the canvas itself (preserveDrawingBuffer); element screenshots time out on large software-rendered frames
  const data = await page.evaluate((alpha) => document.querySelector("canvas").toDataURL(alpha ? "image/png" : "image/jpeg", 0.92), alpha);
  await writeFile(file, Buffer.from(data.split(",")[1], "base64"));
  await writeFile(join(OUT, `maraba-${scene}.json`), JSON.stringify(await page.evaluate(() => window.__anchors), null, 1) + "\n");
  console.log("wrote", file, ((Date.now() - t0) / 1000).toFixed(0) + "s");
  await page.close();
}
await browser.close(); server.close();

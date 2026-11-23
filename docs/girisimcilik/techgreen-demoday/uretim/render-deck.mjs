import { createRequire } from "node:module";
const require = createRequire(new URL("../../../../apps/web/package.json", import.meta.url));
const { chromium } = require("@playwright/test");
const [, , html, out, pdf] = process.argv;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.goto("file://" + html); await p.evaluate(() => document.fonts.ready);
const n = await p.locator(".slide").count();
for (let k = 1; k <= n; k++) {
  await p.goto("file://" + html + "#" + k); await p.reload(); await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(k === 4 ? 6500 : 300);
  await p.screenshot({ path: `${out}/s${String(k).padStart(2, "0")}.png` });
}
if (pdf) { await p.goto("file://" + html); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(500); await p.pdf({ path: pdf, width: "1920px", height: "1080px", printBackground: true }); }
console.log("slides", n);
await b.close();

import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
const require = createRequire(new URL("../../../../apps/web/package.json", import.meta.url));
const { chromium } = require("@playwright/test");
import { demoLogin } from "./demo-login.mjs";
const OUT = process.argv[2]; const BASE = "http://127.0.0.1:3400";
const P = "/portal/parsel/de100000-0000-4000-8000-000000000001";
const b = await chromium.launch(); const ctx = await b.newContext(); const page = await ctx.newPage();
await demoLogin(ctx);
for (const [path, tid, name] of [[P, "report-pdf", "ornek-parsel-karnesi.pdf"], [P + "/envanter", "inventory-pdf", "ornek-envanter-raporu.pdf"]]) {
  await page.goto(BASE + path);
  const links = await page.locator('a[href*="pdf"], a[download]').evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  console.log(path, links);
  const href = links.find(Boolean); if (!href) continue;
  const res = await ctx.request.get(new URL(href, BASE).toString());
  console.log(res.status(), res.headers()["content-type"]);
  if (res.ok()) writeFileSync(`${OUT}/${name}`, await res.body());
}
await b.close();

// Renders the booth print files (stand/*.html) to print-ready PDFs in stand/baski/.
// Usage: node uretim/render-stand.mjs [name ...]   (default: all)
// STAND_CONTACT="phone · e-mail" fills the contact line; contact details stay out of the repo.
import { createRequire } from "node:module";
import { readFileSync, mkdirSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(new URL("../../../../apps/web/package.json", import.meta.url));
const { chromium } = require("@playwright/test");

const STAND = join(dirname(fileURLToPath(import.meta.url)), "..", "stand");
const OUT = join(STAND, "baski");
const JOBS = {
  rollup: { html: "rollup.html", pdf: "oba-rollup-85x200.pdf" },
  "afis-orchados": { html: "afis-orchados.html", pdf: "oba-afis-orchados-A2.pdf" },
  "afis-maraba": { html: "afis-maraba.html", pdf: "oba-afis-maraba-A2.pdf" },
  brosur: { html: "brosur.html", pdf: "oba-brosur-A4.pdf" },
  "masa-karti": { html: "masa-karti.html", pdf: "oba-masa-karti-A4.pdf" },
  logo: { html: "logo.html", pdf: "oba-logo.pdf" },
};
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(JOBS);
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const name of names) {
  const job = JOBS[name];
  if (!job) throw new Error("unknown job " + name);
  await page.goto("file://" + join(STAND, job.html));
  const svgs = {};
  for (const f of await page.$$eval("[data-svg]", (els) => els.map((e) => e.dataset.svg)))
    svgs[f] = readFileSync(join(STAND, f), "utf8").replace(/^<\?xml[^>]*>/, "");
  await page.evaluate(({ svgs, contact }) => {
    document.querySelectorAll("[data-svg]").forEach((e) => {
      e.innerHTML = svgs[e.dataset.svg];
      const s = e.querySelector("svg");
      s.removeAttribute("width"); s.removeAttribute("height");
      if (e.dataset.viewbox) s.setAttribute("viewBox", e.dataset.viewbox);
      s.setAttribute("preserveAspectRatio", e.dataset.par || "xMidYMid meet");
    });
    document.querySelectorAll("[data-contact]").forEach((e) => { if (contact) e.textContent = contact; else e.remove(); });
  }, { svgs, contact: process.env.STAND_CONTACT || "" });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
  // Chrome embeds the variable web fonts as Type 3; Ghostscript turns all text into outlines
  // so the print shop needs no fonts and no RIP trips over Type 3 glyphs.
  const raw = join(OUT, "." + job.pdf);
  await page.pdf({ path: raw, preferCSSPageSize: true, printBackground: true });
  execFileSync("gs", ["-q", "-o", join(OUT, job.pdf), "-sDEVICE=pdfwrite", "-dNoOutputFonts",
    "-dPDFSETTINGS=/prepress", "-dPassThroughJPEGImages=true", "-dDetectDuplicateImages=true", raw]);
  rmSync(raw);
  console.log("wrote", job.pdf);
}
await browser.close();

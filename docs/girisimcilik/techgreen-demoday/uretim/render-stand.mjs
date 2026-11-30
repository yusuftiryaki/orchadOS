// Renders the booth print files (stand/*.html) to print-ready PDFs in stand/baski/.
// Usage: node uretim/render-stand.mjs [name ...]   (default: all)
// STAND_CONTACT="phone · e-mail" fills the contact line of pages that have one and writes them as
// *-iletisim.pdf, which .gitignore keeps out of the repo (contact details never enter it).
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
  "afis-oba": { html: "afis-oba.html", pdf: "oba-afis-A2.pdf", trim: [420, 594] },
  "afis-orchados": { html: "afis-orchados.html", pdf: "oba-afis-orchados-A2.pdf" },
  "afis-maraba": { html: "afis-maraba.html", pdf: "oba-afis-maraba-A2.pdf" },
  brosur: { html: "brosur.html", pdf: "oba-brosur-A4.pdf", trim: [210, 297] },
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
  const contact = process.env.STAND_CONTACT || "";
  const hasContact = contact && (await page.locator("[data-contact]").count()) > 0;
  const pdfName = hasContact ? job.pdf.replace(".pdf", "-iletisim.pdf") : job.pdf;
  await page.evaluate(({ svgs, contact }) => {
    document.querySelectorAll("[data-svg]").forEach((e) => {
      e.innerHTML = svgs[e.dataset.svg];
      const s = e.querySelector("svg");
      s.removeAttribute("width"); s.removeAttribute("height");
      if (e.dataset.viewbox) s.setAttribute("viewBox", e.dataset.viewbox);
      s.setAttribute("preserveAspectRatio", e.dataset.par || "xMidYMid meet");
    });
    document.querySelectorAll("[data-contact]").forEach((e) => { if (contact) e.textContent = contact; else e.remove(); });
  }, { svgs, contact });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
  // Chrome embeds the variable web fonts as Type 3; Ghostscript turns all text into outlines
  // so the print shop needs no fonts and no RIP trips over Type 3 glyphs.
  const raw = join(OUT, "." + pdfName);
  await page.pdf({ path: raw, preferCSSPageSize: true, printBackground: true });
  execFileSync("gs", ["-q", "-o", join(OUT, pdfName), "-sDEVICE=pdfwrite", "-dNoOutputFonts",
    "-dPDFSETTINGS=/prepress", "-dPassThroughJPEGImages=true", "-dDetectDuplicateImages=true", raw]);
  rmSync(raw);
  // trim: an extra copy cut to the final size (no bleed) for copy shops that print as-is
  if (job.trim) {
    const pt = (mm) => (mm * 72 / 25.4).toFixed(2), bleed = pt(3);
    execFileSync("gs", ["-q", "-o", join(OUT, pdfName.replace(".pdf", "-kesimsiz.pdf")), "-sDEVICE=pdfwrite",
      `-dDEVICEWIDTHPOINTS=${pt(job.trim[0])}`, `-dDEVICEHEIGHTPOINTS=${pt(job.trim[1])}`, "-dFIXEDMEDIA",
      "-dPassThroughJPEGImages=true", "-c", `<</PageOffset [-${bleed} -${bleed}]>> setpagedevice`, "-f", join(OUT, pdfName)]);
  }
  console.log("wrote", pdfName);
}
await browser.close();

// Records the portal tour for the TechGreen DemoDay deck from the local demo
// dataset: CDP screencast frames per segment + stills. Output: <out>/frames,
// <out>/segments.json, <out>/stills/*.png.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
const require = createRequire(new URL("../../../../apps/web/package.json", import.meta.url));
const { chromium } = require("@playwright/test");
import { demoLogin } from "./demo-login.mjs";

const OUT = process.argv[2]; const BASE = "http://127.0.0.1:3400";
const P = "/portal/parsel/de100000-0000-4000-8000-000000000001";
const TREE = P + "/agac/f74a9533-097c-5c85-829e-8f37c63f662a";
const JOB = "/portal/hizmetler/de300000-0000-4000-8000-000000000001";
// A viewpoint in the middle of the orchard (lane between rows 4 and 5, July 2026);
// the tour's default first panorama sits on the parcel edge.
const INNER_PANORAMA = "ec6d4ae7-7bfc-550c-b491-6a55c4132158";
mkdirSync(OUT + "/frames", { recursive: true }); mkdirSync(OUT + "/stills", { recursive: true });

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.2, locale: "tr-TR", timezoneId: "Europe/Istanbul" });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
await demoLogin(ctx);
await page.addInitScript(() => {
  try { sessionStorage.setItem("orchados-demo-tour-closed", "1"); } catch {}
  addEventListener("DOMContentLoaded", () => {
    const st = document.createElement("style");
    st.textContent = `[data-testid="world-caption"]{display:none!important}
      #__cur{position:fixed;z-index:2147483647;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;
      background:rgba(255,255,255,.55);border:3px solid #11261F;pointer-events:none;transition:transform .15s}
      #__cur.down{transform:scale(.7);background:rgba(168,194,86,.9)}`;
    document.head.appendChild(st);
    const c = document.createElement("div"); c.id = "__cur"; c.style.left = "-50px"; document.body.appendChild(c);
    addEventListener("mousemove", (e) => { c.style.left = e.clientX + "px"; c.style.top = e.clientY + "px"; }, true);
    addEventListener("mousedown", () => c.classList.add("down"), true);
    addEventListener("mouseup", () => c.classList.remove("down"), true);
    document.addEventListener("fullscreenchange", () => (document.fullscreenElement || document.body).appendChild(c));
  });
});

const cdp = await ctx.newCDPSession(page);
let rec = null; const segments = []; let fn = 0;
cdp.on("Page.screencastFrame", async (f) => {
  cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  if (!rec) return;
  const name = `f${String(++fn).padStart(6, "0")}.jpg`;
  writeFileSync(`${OUT}/frames/${name}`, Buffer.from(f.data, "base64"));
  rec.frames.push({ name, t: f.metadata.timestamp });
});
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });

async function keyframe() {
  const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 92 });
  const name = `f${String(++fn).padStart(6, "0")}.jpg`;
  writeFileSync(`${OUT}/frames/${name}`, Buffer.from(data, "base64"));
  rec.frames.push({ name, t: Date.now() / 1000 });
}
async function start(title) { rec = { title, start: Date.now() / 1000, frames: [] }; await keyframe(); console.log("seg", title); }
async function stop() { await keyframe(); rec.end = Date.now() / 1000; segments.push(rec); rec = null; }
const wait = (ms) => page.waitForTimeout(ms);
const still = async (name, el) => {
  await page.evaluate(() => { const c = document.getElementById("__cur"); if (c) c.style.visibility = "hidden"; });
  await (el ? el.screenshot({ path: `${OUT}/stills/${name}.png` }) : page.screenshot({ path: `${OUT}/stills/${name}.png` }));
  await page.evaluate(() => { const c = document.getElementById("__cur"); if (c) c.style.visibility = ""; });
};
async function glide(x0, y0, x1, y1, ms, drag = false, button = "left") {
  await page.mouse.move(x0, y0); if (drag) await page.mouse.down({ button });
  const n = Math.max(10, Math.round(ms / 40));
  for (let i = 1; i <= n; i++) { const k = i / n, e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; await page.mouse.move(x0 + (x1 - x0) * e, y0 + (y1 - y0) * e); await wait(ms / n); }
  if (drag) await page.mouse.up({ button });
}
async function smoothScroll(y, ms) { await page.evaluate(([y, ms]) => { const s = scrollY, t0 = performance.now(); return new Promise((r) => { const f = (t) => { const k = Math.min(1, (t - t0) / ms), e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; scrollTo(0, s + (y - s) * e); k < 1 ? requestAnimationFrame(f) : r(); }; requestAnimationFrame(f); }); }, [y, ms]); }
async function setSelect(testid, value) {
  await page.getByTestId(testid).evaluate((s, v) => { const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set; set.call(s, v); s.dispatchEvent(new Event("change", { bubbles: true })); }, value);
}

// 1 Parsel karnesi
await page.goto(BASE + P); await page.getByTestId("health-score").first().waitFor(); await wait(1500);
await page.mouse.move(800, 450);
await start("Parsel karnesi");
await wait(2200); await glide(800, 450, 520, 600, 900); await wait(600);
await smoothScroll(330, 1600); await wait(1500);
await stop();

// 2 Sağlık haritası
await page.goto(BASE + P + "?katman=isi"); await page.getByTestId("parcel-map").waitFor(); await wait(3500);
const map = page.getByTestId("parcel-map");
await map.scrollIntoViewIfNeeded(); await page.evaluate(() => { const r = document.querySelector('[data-testid="parcel-map"]').getBoundingClientRect(); scrollBy(0, r.top - 150); }); await wait(1500);
await start("Sağlık haritası");
await wait(1500); await glide(700, 450, 900, 560, 1400); await wait(2200);
await stop();
await still("harita", page.getByTestId("parcel-map"));

// 3 360° gezi + zaman yolculuğu
async function openTour(query) {
  await page.goto(BASE + P + "/gezi" + query); await page.getByTestId("tour-viewer").waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid="tour-viewer"]')?.getAttribute("data-loaded") === "true", null, { timeout: 60000 });
  await wait(2500); await page.locator(".psv-fullscreen-button").click(); await wait(2000);
}
await openTour("?panorama=" + INNER_PANORAMA);
await start("360° gezi");
await wait(1200); await glide(1100, 450, 600, 470, 2600, true); await wait(1200);
await still("gezi");
await glide(600, 470, 900, 440, 1500, true); await wait(800);
await stop();
await start("Aynı nokta, başka denetim");
await wait(1500);
const visits = await page.getByTestId("tour-visit").evaluate((s) => [...s.options].map((o) => [o.value, o.textContent]));
const jan = visits.find((v) => v[1].includes("Oca 2026")) || visits[2];
await setSelect("tour-visit", jan[0]); await wait(4500);
await still("gezi-kis");
await stop();
// The 3D world segment keeps its framing from the default (edge) viewpoint.
await openTour("");

// 4 3D dünya (LiDAR)
await start("3D dünya (LiDAR)");
await page.getByTestId("world-enter").click();
await page.getByTestId("world-mode").waitFor({ timeout: 60000 }); await wait(3500);
await glide(400, 500, 850, 430, 1500, true, "right"); await wait(800);
await page.mouse.move(800, 450);
for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -200); await wait(250); }
await wait(1200);
await glide(1000, 600, 800, 600, 1600, true); await wait(1200);
await still("dunya");
await setSelect("world-mode", "height"); await wait(2500);
await still("dunya-boy");
await setSelect("world-mode", "photo"); await wait(1000);
await stop();

// 5 Kış iskeleti ve budama
const wv = await page.getByTestId("world-visit").evaluate((s) => [...s.options].map((o) => [o.value, o.textContent]));
const feb = wv.find((v) => v[1].includes("Şub 2026"));
await start("Budama analizi");
await setSelect("world-visit", feb[0]); await wait(6000);
await still("dunya-budama");
await glide(1000, 650, 880, 640, 1500, true); await wait(1500);
await stop();
await page.keyboard.press("Escape"); await wait(800);

// 6 Ağaç karnesi ve kanıt
await page.goto(BASE + TREE); await page.getByTestId("tree-card").waitFor(); await wait(2500);
await start("Ağaç karnesi");
await wait(1800);
const ev = page.getByTestId("photo-evidence").first();
const box = await ev.boundingBox(); await smoothScroll((await page.evaluate(() => scrollY)) + box.y - 140, 1800); await wait(800);
await ev.locator("summary").click(); await wait(900);
const check = ev.getByTestId("hash-check"); await check.scrollIntoViewIfNeeded();
const b2 = await check.getByRole("button").boundingBox(); await glide(800, 500, b2.x + b2.width / 2, b2.y + b2.height / 2, 900);
await check.getByRole("button").click(); await page.waitForFunction(() => document.querySelector('[data-testid="hash-check"]')?.getAttribute("data-state") === "match", null, { timeout: 20000 }); await wait(2200);
await stop();
await page.evaluate(() => scrollTo(0, 0)); await wait(500); await still("agac", page.getByTestId("tree-card"));

// 7 Hizmet: öncesi ve sonrası
await page.goto(BASE + JOB); const proof = page.getByTestId("service-request-proof"); await proof.waitFor();
for (const img of await proof.locator("img").all()) { await img.scrollIntoViewIfNeeded(); await page.waitForFunction((el) => el.complete && el.naturalWidth > 0, await img.elementHandle()); }
await page.evaluate(() => { const r = document.querySelector('[data-testid="service-request-proof"]').getBoundingClientRect(); scrollBy(0, r.top - 120); }); await wait(1000);
await start("Hizmet kanıtı");
await wait(1200); await glide(500, 500, 1100, 500, 2000); await wait(1800);
await stop();
await still("once-sonra", proof);

await cdp.send("Page.stopScreencast");
writeFileSync(OUT + "/segments.json", JSON.stringify(segments, null, 1));
console.log(segments.map((s) => `${s.title}: ${(s.end - s.start).toFixed(1)}s ${s.frames.length}f`).join("\n"));
await browser.close();

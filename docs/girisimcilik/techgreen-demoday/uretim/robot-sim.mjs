// Records MARABA-I's simulated orchard scan for the DemoDay backup slide: the
// robot's own web page (maraba repo, robot_missions/web) on a simulated
// orchard with the orchadOS kit plugged in. The page is the robot's; this
// script only restyles it for the recording (no satellite layer, trees drawn
// as canopies, the robot's track kept) and starts the orchard_grid mission
// from the page's own "Görev" tab. Output: <out>/video/*.webm, <out>/stills.
// The simulation itself: uretim/robot-sim-rig.py (see README).
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
const require = createRequire(new URL("../../../../apps/web/package.json", import.meta.url));
const { chromium } = require("@playwright/test");

const OUT = process.argv[2]; const BASE = process.argv[3] || "http://127.0.0.1:18080";
mkdirSync(OUT + "/stills", { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1,
  recordVideo: { dir: OUT + "/video", size: { width: 1600, height: 900 } } });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
const wait = (ms) => page.waitForTimeout(ms);
const status = () => page.evaluate(() => fetch("/api/status").then((r) => r.json()));

await page.goto(BASE + "/"); await page.waitForFunction(() => typeof features !== "undefined" && features.length > 3, null, { timeout: 30000 });
await wait(2500);
await page.evaluate(() => {
  map.removeLayer(satellite); map.removeLayer(streets);
  document.querySelector(".leaflet-control-layers")?.remove(); document.querySelector(".leaflet-control-zoom")?.remove();
  document.getElementById("map").style.background = "#cdb98f";
  const st = document.createElement("style");
  st.textContent = `.leaflet-marker-icon,.leaflet-marker-shadow{display:none!important}
    #__cap{position:absolute;left:16px;top:16px;z-index:1000;background:rgba(17,38,31,.88);color:#F5F2E8;
      font:600 20px/1.35 system-ui,sans-serif;padding:12px 18px;border-radius:10px}
    #__cap small{display:block;font-weight:400;font-size:15px;color:#C9D8CC}
    .tree-label{font:600 11px system-ui;color:#11261F;background:none;border:none;box-shadow:none}`;
  document.head.appendChild(st);
  const cap = document.createElement("div"); cap.id = "__cap";
  cap.innerHTML = "MARABA-I · otonom bahçe taraması<small>Simülasyon · orchadOS kiti takılı (RTK + 360° kamera) · robotun kendi arayüzü</small>";
  document.getElementById("map").appendChild(cap);
  for (const f of features) {
    if (f.kind === "poi" && f.props.label === "ağaç") {
      const at = f.layer.getLatLng();
      L.circle(at, { radius: 1.9, color: "#2F6B3A", weight: 1, fillColor: "#4f8a3c", fillOpacity: 0.85 }).addTo(map);
      L.circle(at, { radius: 0.15, color: "#5b3a1e", weight: 0, fillColor: "#5b3a1e", fillOpacity: 1 }).addTo(map);
    }
    if (f.kind === "area") f.layer.setStyle({ color: "#2F6B3A", weight: 2, dashArray: "6 6", fillOpacity: 0 });
  }
  window.__trail = L.polyline([], { color: "#D9922B", weight: 4, opacity: 0.9 }).addTo(map);
  setInterval(() => {
    const st = document.getElementById("status-line")?.textContent || "";
    if (!/çalışıyor|planlıyor/.test(st)) return;
    const p = robotMarker.getLatLng(); const pts = window.__trail.getLatLngs();
    if (!pts.length || pts[pts.length - 1].distanceTo(p) > 0.15) window.__trail.addLatLng(p);
  }, 250);
  robotMarker.setStyle({ radius: 11, fillColor: "#2463eb", color: "#fff", weight: 3 }); robotMarker.bringToFront();
  const area = features.find((f) => f.kind === "area");
  map.fitBounds(area.layer.getBounds(), { paddingTopLeft: [40, 110], paddingBottomRight: [40, 40], maxZoom: 22 });
});
await wait(2000);
await page.screenshot({ path: OUT + "/stills/start.png" });

// Start the scan from the page, the way an operator does.
await page.locator('nav button[data-tab="mission"]').click(); await wait(1200);
const types = await page.locator("#m-type option").evaluateAll((os) => os.map((o) => [o.value, o.textContent]));
console.log("task types", JSON.stringify(types));
await page.selectOption("#m-type", "orchard_grid"); await wait(800);
if (await page.locator("#m-target").isVisible()) await page.selectOption("#m-target", { label: "bahce" }).catch(() => page.selectOption("#m-target", "bahce"));
await wait(1200);
await page.locator("#m-start").click();
const t0 = Date.now(); let last = "", shots = 0;
for (;;) {
  await wait(5000);
  const s = await status().catch(() => null);
  const st = s?.mission?.state || "?";
  if (st !== last) { console.log(((Date.now() - t0) / 1000).toFixed(0) + "s", st, s?.mission?.reason || ""); last = st; }
  if ((Date.now() - t0) / 1000 > (shots + 1) * 120) { shots++; await page.screenshot({ path: `${OUT}/stills/t${String(shots).padStart(2, "0")}.png` }); }
  if (["DONE", "FAILED", "PAUSED"].includes(st) || Date.now() - t0 > 50 * 60e3) break;
}
await wait(4000);
await page.screenshot({ path: OUT + "/stills/end.png" });
writeFileSync(OUT + "/timing.json", JSON.stringify({ startedMs: t0, endedMs: Date.now() }));
await ctx.close(); await browser.close();
console.log("done", ((Date.now() - t0) / 1000).toFixed(0) + "s");

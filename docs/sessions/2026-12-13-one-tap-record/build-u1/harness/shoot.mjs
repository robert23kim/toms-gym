import { createRequire } from "module";
import path from "path";
const require = createRequire("/Users/toka/code/toms_gym/frontend/package.json");
const { chromium } = require("playwright");

const dir = path.dirname(new URL(import.meta.url).pathname);
const out = process.argv[2];
const url = `file://${dir}/index.html`;
const browser = await chromium.launch();

const cases = [
  { name: "R1-ready", w: 390, h: 844, ctx: 1 },
  { name: "R1b-ready-360-delete-after", w: 360, h: 734, ctx: 2 },
  { name: "R2-recording-upright", w: 390, h: 844, rec: 72_400 },
  { name: "R3-recording-left-edge-down", w: 390, h: 844, rec: 102_400, g: { x: 9.7, y: 0.3, z: 0.4 } },
  { name: "R4-recording-right-edge-down", w: 390, h: 844, rec: 102_400, g: { x: -9.7, y: 0.3, z: 0.4 } },
  { name: "R5-recording-10-00-side-360x708", w: 360, h: 708, rec: 600_000, g: { x: 9.7, y: 0.3, z: 0.4 } },
  { name: "R5b-recording-10-00-upright-360x708", w: 360, h: 708, rec: 600_000 },
  { name: "R6-landscape-800x312", w: 800, h: 312, rec: 102_400 },
  { name: "R7-landscape-752x336-10-00", w: 752, h: 336, rec: 600_000 },
  { name: "landscape-ready-800x312", w: 800, h: 312, ctx: 1 },
];

const results = [];
for (const c of cases) {
  const page = await browser.newPage({ viewport: { width: c.w, height: c.h }, deviceScaleFactor: 2 });
  await page.clock.install();
  await page.goto(url + (c.ctx ? `?ctx=${c.ctx}` : ""));
  await page.waitForSelector('[data-testid="recorder-record"]:not([disabled])');
  await page.evaluate(() => document.fonts.load('700 100px Roboto'));
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  if (c.g) {
    await page.evaluate((g) => window.dispatchEvent(Object.assign(new Event("devicemotion"), { accelerationIncludingGravity: g })), c.g);
    await page.clock.runFor(450);
  }
  if (c.rec) {
    await page.click('[data-testid="recorder-record"]');
    await page.clock.runFor(c.rec);
  }
  await page.clock.runFor(300);
  const m = await page.evaluate(() => {
    const q = (id) => document.querySelector(`[data-testid="${id}"]`);
    const box = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) };
    };
    const t = q("recorder-timer");
    const area = document.querySelector(".recorder-video");
    const tb = t.getBoundingClientRect();
    const ab = area.getBoundingClientRect();
    const overlaps = ["recorder-cancel", "recorder-flip", "recorder-record", "recorder-stop"]
      .map((id) => [id, q(id)])
      .filter(([, el]) => el)
      .map(([id, el]) => {
        const r = el.getBoundingClientRect();
        const hit = !(r.right <= tb.left || r.left >= tb.right || r.bottom <= tb.top || r.top >= tb.bottom);
        return { id, hit };
      });
    const cs = getComputedStyle(t);
    return {
      phase: t.dataset.phase, turn: t.dataset.turn, layout: t.dataset.layout,
      text: t.textContent, fontSize: cs.fontSize, fit: t.style.getPropertyValue("--fit"),
      timer: box(t), area: box(area),
      insideArea: tb.left >= ab.left - 0.5 && tb.right <= ab.right + 0.5 && tb.top >= ab.top - 0.5 && tb.bottom <= ab.bottom + 0.5,
      buttonsFound: overlaps.map((o) => o.id), overlaps: overlaps.filter((o) => o.hit).map((o) => o.id),
      clock: q("recorder-clock")?.textContent, pill: q("recorder-context")?.textContent ?? null,
    };
  });
  const glyphPx = parseFloat(m.fontSize) * 0.711 * parseFloat(m.fit || "1");
  results.push({ name: c.name, viewport: `${c.w}x${c.h}`, ...m, glyphPx: +glyphPx.toFixed(1) });
  await page.screenshot({ path: `${out}/${c.name}.png` });
  await page.close();
}
await browser.close();
console.log(JSON.stringify(results, null, 1));

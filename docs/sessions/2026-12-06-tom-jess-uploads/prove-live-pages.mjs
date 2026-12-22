// Read-only prod check at phone width: every non-GET request is fulfilled here, never sent.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire('/Users/toka/code/toms_gym/frontend/');
const { chromium } = require('playwright');
const N = '/Users/toka/code/toms_gym/docs/sessions/2026-12-06-tom-jess-uploads';
const F = 'https://my-frontend-quyiiugyoq-ue.a.run.app';
const COMP = '32ca7bad-a970-4a09-acec-02b768793063';
const TOM = '7844e26d-e65c-4e9e-a4f6-9678041e61b4';
const A = '51d98a80-63fe-4bc4-804a-7bd8a38fd9bc';
const out = {};
const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
await page.route((url) => true, (route) => (['GET', 'HEAD', 'OPTIONS'].includes(route.request().method()) ? route.continue() : route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })));
await page.goto(`${F}/`, { waitUntil: 'load' });
await page.waitForTimeout(1500);
for (const [name, path, wait] of [
  ['player', `/challenges/${COMP}/participants/${TOM}/video/${A}`, 6000],
  ['status', `/lift/status/${A}`, 6000],
  ['challenge', `/challenges/${COMP}`, 8000],
  ['upload', `/upload`, 3000],
]) {
  await page.goto(`${F}${path}`, { waitUntil: 'load' });
  await page.waitForTimeout(wait);
  const text = await page.evaluate(() => document.body.innerText);
  fs.writeFileSync(`${N}/live-text-${name}.txt`, text);
  await page.screenshot({ path: `${N}/live-${name}.png` });
  out[name] = { chars: text.length, reps28: /\b28\b/.test(text), reps10: /\b10 reps\b/.test(text), snippet: text.replace(/\s+/g, ' ').slice(0, 260) };
}
out.video = await (async () => { await page.goto(`${F}/challenges/${COMP}/participants/${TOM}/video/${A}`, { waitUntil: 'load' }); await page.waitForTimeout(6000); return page.evaluate(() => [...document.querySelectorAll('video')].map((v) => ({ src: (v.currentSrc || v.src).split('?')[0].slice(-60), w: v.videoWidth, h: v.videoHeight }))); })();
out.pageErrors = errors;
out.bundle = await page.evaluate(() => [...document.scripts].map((s) => s.src).filter(Boolean).map((s) => s.split('/').pop()).slice(0, 3));
fs.writeFileSync(`${N}/prove-live-pages.json`, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
await b.close();

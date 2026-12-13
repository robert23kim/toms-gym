import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/Users/toka/code/toms_gym/frontend/package.json');
const { chromium } = require('playwright');
const D = '/Users/toka/code/toms_gym/docs/sessions/2026-12-13-one-tap-record/design';
const only = process.argv[2];
const names = fs.readdirSync(D).filter((f) => f.endsWith('.html') && (!only || f.startsWith(only))).sort();
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.route(() => true, (r) => r.request().url().startsWith('file:') || r.request().url().startsWith('data:') ? r.continue() : r.abort());
const out = {};
for (const f of names) {
  await page.goto('file://' + D + '/' + f);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
  const geo = await page.evaluate(() => {
    const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) }; };
    const t = document.querySelector('[data-testid=recorder-timer]');
    const over = (a, b) => a && b && a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;
    const res = { fontLoaded: document.fonts.check('700 20px Roboto') };
    if (t) {
      const tb = r(t);
      const btns = ['recorder-cancel', 'recorder-flip', 'recorder-stop', 'recorder-record'].map((id) => [id, r(document.querySelector(`[data-testid=${id}]`))]).filter(([, b]) => b);
      const video = r(document.querySelector('.video'));
      res.timer = { box: tb, fontPx: parseFloat(getComputedStyle(t).fontSize), inFrame: tb.x >= 0 && tb.y >= 0 && tb.r <= 390 && tb.b <= 844, inVideo: tb.y >= video.y && tb.b <= video.b, video, hits: btns.filter(([, b]) => over(tb, b)).map(([id]) => id) };
    }
    const clipped = [...document.querySelectorAll('body *')].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow === 'visible' && el.children.length === 0 && el.textContent.trim()).map((el) => el.textContent.trim().slice(0, 40)).slice(0, 5);
    res.overflowText = clipped;
    return res;
  });
  await page.screenshot({ path: D + '/' + f.replace('.html', '.png') });
  out[f] = geo;
}
console.log(JSON.stringify(out, null, 1));
await browser.close();

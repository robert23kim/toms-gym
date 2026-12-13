import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire('/Users/toka/code/toms_gym/frontend/package.json');
const { chromium } = require('playwright');
const D = process.env.DIR || '/Users/toka/code/toms_gym/docs/sessions/2026-12-13-one-tap-record/design';
const shots = !process.env.DIR;
const only = process.argv[2];
const names = fs.readdirSync(D).filter((f) => f.endsWith('.html') && (!only || f.startsWith(only))).sort();
const browser = await chromium.launch({ headless: true });
const out = {};
for (const f of names) {
  const html = fs.readFileSync(D + '/' + f, 'utf8');
  const [w, h] = (html.match(/name="frame" content="(\d+)x(\d+)"/) || [0, 390, 844]).slice(1).map(Number);
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.route(() => true, (r) => r.request().url().startsWith('file:') || r.request().url().startsWith('data:') ? r.continue() : r.abort());
  await page.goto('file://' + D + '/' + f);
  await page.addStyleTag({ content: '*{transition:none!important}' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  const geo = await page.evaluate(([W, H]) => {
    const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.left * 10) / 10, y: Math.round(b.top * 10) / 10, r: Math.round(b.right * 10) / 10, b: Math.round(b.bottom * 10) / 10 }; };
    const t = document.querySelector('[data-testid=recorder-timer]');
    const over = (a, b) => a && b && a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;
    const res = { frame: `${W}x${H}`, fontLoaded: document.fonts.check('700 20px Roboto') };
    if (t) {
      const tb = r(t);
      const ids = ['recorder-cancel', 'recorder-flip', 'recorder-stop', 'recorder-record', 'recorder-context'];
      const btns = ids.map((id) => [id, r(document.querySelector(`[data-testid=${id}]`))]).filter(([, b]) => b);
      const video = r(document.querySelector('.video'));
      const fs = parseFloat(getComputedStyle(t).fontSize);
      res.timer = { fontPx: Math.round(fs * 10) / 10, glyphPx: Math.round(fs * 0.711 * 10) / 10, box: tb, video, inFrame: tb.x >= 0 && tb.y >= 0 && tb.r <= W && tb.b <= H, inVideo: tb.x >= video.x - .5 && tb.r <= video.r + .5 && tb.y >= video.y - .5 && tb.b <= video.b + .5, found: btns.map(([id]) => id), hits: btns.filter(([, b]) => over(tb, b)).map(([id]) => id) };
    }
    const clipped = [...document.querySelectorAll('body *')].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow === 'visible' && el.children.length === 0 && el.textContent.trim()).map((el) => el.textContent.trim().slice(0, 40)).slice(0, 5);
    res.overflowText = clipped;
    const tiny = [...document.querySelectorAll('body *')].filter((el) => el.childNodes.length && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(el).fontSize) < 11 && !el.closest('.sr')).map((el) => `${el.textContent.trim().slice(0, 20)}@${getComputedStyle(el).fontSize}`);
    res.under11 = [...new Set(tiny)].slice(0, 8);
    const tgt = [...document.querySelectorAll('button,a,[data-testid=recorder-cancel],[data-testid=recorder-flip],.pchip')].map((el) => { const b = el.getBoundingClientRect(); return [el.dataset.testid || el.textContent.trim().slice(0, 14), Math.round(b.width), Math.round(b.height)]; }).filter(([, bw, bh]) => bw > 0 && (bw < 44 || bh < 44));
    res.smallTargets = tgt.slice(0, 10);
    return res;
  }, [w, h]);
  if (shots) await page.screenshot({ path: D + '/' + f.replace('.html', '.png') });
  out[f] = geo;
  await ctx.close();
}
console.log(JSON.stringify(out));
await browser.close();

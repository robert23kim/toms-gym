import { createRequire } from 'node:module';
const require = createRequire('/Users/toka/code/toms_gym/frontend/package.json');
const { chromium } = require('playwright');
const FE = process.argv[2]; const TAG = process.argv[3];
const CID = '32ca7bad-a970-4a09-acec-02b768793063';
const VIEWER = 'b7bb417c-9407-42c5-9cee-be7816d03f13';
const browser = await chromium.launch({ headless: true });
for (const [W, H] of [[411, 838], [360, 734], [390, 844]]) {
  const context = await browser.newContext({ viewport: { width: W, height: H } });
  await context.addInitScript((uid) => { try { localStorage.setItem('userId', uid); } catch {} }, VIEWER);
  const nonGet = [];
  await context.route(() => true, (route) => { const r = route.request(); if (r.method() !== 'GET') { nonGet.push(`${r.method()} ${r.url()}`); return route.fulfill({ status: 204, body: '' }); } return route.fallback(); });
  const page = await context.newPage();
  await page.goto(`${FE}/challenges/${CID}`, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  const pt = await page.evaluate(() => { const b = [...document.querySelectorAll('button[aria-expanded]')].find((x) => /Toka/.test(x.textContent) && /weeks/i.test(x.textContent)); if (!b) return null; const r0 = b.getBoundingClientRect(); window.scrollTo({ top: window.scrollY + r0.top - innerHeight / 2, behavior: 'instant' }); return true; });
  await page.waitForTimeout(600);
  const c = await page.evaluate(() => { const b = [...document.querySelectorAll('button[aria-expanded]')].find((x) => /Toka/.test(x.textContent) && /weeks/i.test(x.textContent)); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(c.x, c.y);
  await page.waitForTimeout(2500);
  const m = await page.evaluate(() => {
    const table = document.querySelector('table[data-testid="week-table"]'); if (!table) return { table: false };
    const wrap = table.parentElement; const wr = wrap.getBoundingClientRect(); const clipL = wr.left + wrap.clientLeft; const clipR = clipL + wrap.clientWidth;
    const tg = [...document.querySelectorAll('[data-testid^="week-toggle-"]')].map((b) => { const r = b.getBoundingClientRect(); const svg = b.querySelector('svg')?.getBoundingClientRect(); return { id: b.getAttribute('data-testid'), l: Math.round(r.left), r: Math.round(r.right), visiblePx: Math.max(0, Math.round(Math.min(r.right, clipR) - Math.max(r.left, clipL))), icon: svg ? [Math.round(svg.left), Math.round(svg.right)] : null, iconVisiblePx: svg ? Math.max(0, Math.round(Math.min(svg.right, clipR) - Math.max(svg.left, clipL))) : null }; });
    const arrow = (() => { const row = document.querySelector('[data-testid="week-uploads"] a'); if (!row) return null; const s = [...row.querySelectorAll('svg')].pop()?.getBoundingClientRect(); return s ? { l: Math.round(s.left), r: Math.round(s.right), visiblePx: Math.max(0, Math.round(Math.min(s.right, clipR) - Math.max(s.left, clipL))) } : null; })();
    return { table: true, clip: [Math.round(clipL), Math.round(clipR)], scrollLeft: wrap.scrollLeft, scrollWidth: wrap.scrollWidth, clientWidth: wrap.clientWidth, toggles: tg.slice(0, 2), allSame: new Set(tg.map((t) => `${t.l}-${t.r}`)).size === 1, rowHeights: [...document.querySelectorAll('[data-testid^="week-row-"]')].map((r) => Math.round(r.getBoundingClientRect().height)), arrow, check: document.querySelector('[data-testid^="week-check-"]')?.innerText };
  });
  await page.screenshot({ path: `/private/tmp/claude-502/s/033500178142/scratchpad/widths-${TAG}-${W}.png` });
  console.log(JSON.stringify({ viewport: [W, H], chipFound: pt, ...m, nonGet }));
  await context.close();
}
await browser.close();

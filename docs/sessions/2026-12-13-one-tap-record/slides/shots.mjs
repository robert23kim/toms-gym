import { createRequire } from 'node:module';
const require = createRequire('/Users/toka/code/toms_gym/frontend/package.json');
const { chromium } = require('playwright');
const FE = 'https://my-frontend-quyiiugyoq-ue.a.run.app';
const CID = '32ca7bad-a970-4a09-acec-02b768793063';
const VIEWER = 'b7bb417c-9407-42c5-9cee-be7816d03f13';
const OUT = process.argv[2];
const browser = await chromium.launch({ headless: true });
for (const [W, H] of [[390, 844], [1280, 800]]) {
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  await context.addInitScript((uid) => { try { localStorage.setItem('userId', uid); } catch {} }, VIEWER);
  const nonGet = [];
  await context.route(() => true, (route) => { const r = route.request(); if (r.method() !== 'GET') { nonGet.push(`${r.method()} ${new URL(r.url()).pathname}`); return route.fulfill({ status: 204, body: '' }); } return route.fallback(); });
  const page = await context.newPage();
  await page.goto(`${FE}/challenges/${CID}`, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  const chip = page.locator('button[aria-expanded]').filter({ hasText: /Toka/ }).filter({ hasText: /weeks/i }).first();
  await chip.scrollIntoViewIfNeeded();
  await chip.click();
  await page.waitForSelector('[data-testid^="week-check-"][data-state="same"]', { timeout: 20000 }).catch(() => {});
  const m = await page.evaluate(() => {
    const disp = (el) => (el ? getComputedStyle(el).display : null);
    return {
      innerWidth,
      bonusCell: disp(document.querySelector('[data-testid^="week-bonus-"]:not([data-testid^="week-bonus-line"])')),
      bonusHeader: disp([...document.querySelectorAll('th')].find((t) => /bonuses/i.test(t.textContent))),
      bonusLineRow: disp(document.querySelector('[data-testid^="week-bonus-line-"]')?.parentElement),
      chipBg: getComputedStyle([...document.querySelectorAll('button[aria-expanded="true"]')].find((x) => /weeks/i.test(x.textContent))).backgroundColor,
      check: document.querySelector('[data-testid^="week-check-"]')?.innerText,
      overflow: (() => { const w = document.querySelector('table[data-testid="week-table"]').parentElement; return [w.scrollWidth, w.clientWidth]; })(),
    };
  });
  console.log(JSON.stringify({ viewport: [W, H], ...m, nonGet }));
  if (W === 390) {
    await page.evaluate(() => { const c = [...document.querySelectorAll('button[aria-expanded="true"]')].find((x) => /weeks/i.test(x.textContent)); window.scrollTo({ top: scrollY + c.getBoundingClientRect().top - 110, behavior: 'instant' }); });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/after-board-weeks.png` });
    await page.evaluate(() => { const c = document.querySelector('[data-testid^="week-row-"].cursor-pointer:last-of-type') || [...document.querySelectorAll('[data-testid^="week-row-"]')].pop(); window.scrollTo({ top: scrollY + c.getBoundingClientRect().top - 90, behavior: 'instant' }); });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/after-board-uploads.png` });
  }
  await context.close();
}
await browser.close();

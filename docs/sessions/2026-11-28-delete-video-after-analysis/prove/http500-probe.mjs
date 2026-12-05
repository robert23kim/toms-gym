import { createRequire } from 'module';
const require = createRequire('/Users/toka/code/toms_gym/frontend/package.json');
const { chromium } = require('playwright');
const F = 'https://my-frontend-quyiiugyoq-ue.a.run.app';
const C = '32ca7bad-a970-4a09-acec-02b768793063';
const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
const bad = {};
page.on('response', (r) => { if (r.status() >= 400) { const k = `${r.status()} ${r.request().method()} ${r.url().replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<uuid>').split('?')[0]}`; bad[k] = (bad[k] || 0) + 1; if (bad[k] === 1) console.log('FIRST', r.status(), r.url()); } });
for (const u of [`${F}/challenges/${C}`, `${F}/challenges`, `${F}/`]) {
  await page.goto(u, { waitUntil: 'load' });
  await page.waitForTimeout(4000);
  console.log('AFTER', u, JSON.stringify(bad));
}
await b.close();

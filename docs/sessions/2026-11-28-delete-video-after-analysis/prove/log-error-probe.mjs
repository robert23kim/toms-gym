import { createRequire } from 'module';
const require = createRequire('/Users/toka/code/toms_gym/frontend/package.json');
const { chromium } = require('playwright');
const F = 'https://my-frontend-quyiiugyoq-ue.a.run.app';
const C = '32ca7bad-a970-4a09-acec-02b768793063';
const b = await chromium.launch({ headless: true });
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
await page.route((url) => true, async (route) => {
  const r = route.request();
  if (r.method() !== 'GET' && r.method() !== 'HEAD' && r.method() !== 'OPTIONS') {
    console.log('BLOCKED', r.method(), r.url(), '@', page.url(), '\n  ', (r.postData() || '').slice(0, 700));
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  }
  return route.continue();
});
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('CONSOLE', m.type(), m.text().slice(0, 300)); });
for (const u of [`${F}/challenges/${C}/upload`, `${F}/challenges/${C}/upload`, `${F}/challenges/${C}`, `${F}/`]) {
  console.log('GOTO', u);
  await page.goto(u, { waitUntil: 'load' });
  await page.waitForTimeout(3500);
}
await b.close();

// Read-only walk as Tom's viewer at 390x844: where does the word "analysing" render, and why.
// Run from /Users/toka/code/toms_gym/frontend: node ../docs/sessions/2026-12-05-situp-one-rep-and-refresh/walk-analysing.mjs
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire('/Users/toka/code/toms_gym/frontend/package.json');
const { chromium } = require('playwright');
const D = '/Users/toka/code/toms_gym/docs/sessions/2026-12-05-situp-one-rep-and-refresh';
const F = 'https://my-frontend-quyiiugyoq-ue.a.run.app';
const TOM = '7844e26d-e65c-4e9e-a4f6-9678041e61b4';
const CLUB = '32ca7bad-a970-4a09-acec-02b768793063';
const OLD = [
  { id: '5a0d00a7-cf40-4063-80d5-49e163f02b93', comp: 'd130cc3c-0021-431e-b5a6-33c3f6a8bd11', note: 'snatch 2026-01-30, Attempt pending, no LiftingResult' },
  { id: '29764a65-d127-4400-b4ef-898fa59ba3a7', comp: 'd130cc3c-0021-431e-b5a6-33c3f6a8bd11', note: 'deadlift 2026-01-31, Attempt pending, result completed' },
];
const RECENT = [
  { id: 'f911dfa8-1c22-4f78-a4ea-227f8af99948', comp: CLUB, note: 'situp 2026-12-04 (1 rep)' },
  { id: '18f0a756-ff20-47de-8a79-7e59a33b98cd', comp: CLUB, note: 'pushup 2026-12-04' },
];
const WORD = /analy[sz]ing/gi;
const out = { startedAt: new Date().toISOString(), pages: [] };
const b = await chromium.launch({ headless: true });

async function visit(label, path, after, fakeFail) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript((id) => { try { localStorage.setItem('userId', id); } catch (e) {} }, TOM);
  const page = await ctx.newPage();
  await page.unrouteAll();
  const blocked = [];
  await page.route(() => true, async (route) => {
    const m = route.request().method();
    if (m !== 'GET' && m !== 'HEAD') { blocked.push(`${m} ${route.request().url()}`); return route.abort(); }
    if (fakeFail && route.request().url().includes(`/lifting/result/${fakeFail}`)) return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"local canary"}' });
    return route.continue();
  });
  const responses = [];
  const failedReq = [];
  const interesting = (u) => /\/(lifting\/result|attempts|users|competitions)\//.test(u);
  page.on('response', async (r) => {
    const u = r.url();
    if (!interesting(u) || r.request().method() !== 'GET') return;
    let body = '';
    if (r.status() >= 400) { try { body = (await r.text()).slice(0, 160); } catch (e) {} }
    responses.push({ status: r.status(), url: u.replace('https://my-python-backend-quyiiugyoq-ue.a.run.app', ''), body });
  });
  page.on('requestfailed', (r) => { if (interesting(r.url())) failedReq.push({ url: r.url(), err: r.failure()?.errorText }); });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await page.goto(`${F}${path}`, { waitUntil: 'load' });
  await page.waitForTimeout(1200);
  responses.length = 0; failedReq.length = 0;
  await page.goto(`${F}${path}`, { waitUntil: 'load' });
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const extra = after ? await after(page) : {};
  const text = await page.evaluate(() => document.body.innerText);
  const hits = text.match(WORD) || [];
  const lines = text.split('\n').filter((l) => /analy[sz]|queued|processing/i.test(l));
  const rec = { label, path, analysingCount: hits.length, lines, responses, failedReq, blocked, errors, ...extra };
  out.pages.push(rec);
  fs.writeFileSync(`${D}/walk-text-${label}.txt`, text);
  const res = responses.filter((r) => r.url.includes('/lifting/result/'));
  fs.writeFileSync(`${D}/walk-analysing.json`, JSON.stringify(out, null, 2));
  console.log(label, 'analysing=', hits.length, 'result GETs=', res.length, 'non-200=', res.filter((r) => r.status !== 200).length, 'byStatus=', JSON.stringify(res.reduce((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), {})), 'reqFailed=', failedReq.length);
  await ctx.close();
}

await visit('home', '/');
for (const n of [1, 2, 3]) {
  await visit(`club-${n}`, `/challenges/${CLUB}`, clubAfter);
}
async function clubAfter(page) {
    const t = page.locator('[data-testid="consistency-uploads-toggle"]');
    if (await t.count()) { await t.click(); await page.waitForTimeout(400); }
    const rows = await page.$$eval('[data-testid^="consistency-upload-"]', (els) =>
      els.filter((e) => e.getAttribute('data-testid') !== 'consistency-upload-day').map((e) => ({ id: e.getAttribute('data-testid').replace('consistency-upload-', ''), text: e.innerText.replace(/\n/g, ' | ') })));
    const banner = await page.locator('[data-testid="processing-banner"]').count();
    const pending = await page.locator('[data-testid="consistency-pending"]').allInnerTexts();
    const toggles = page.locator('button[aria-expanded="false"]');
    const nt = await toggles.count();
    for (let i = 0; i < nt; i++) { try { await page.locator('button[aria-expanded="false"]').first().click({ timeout: 2000 }); await page.waitForTimeout(300); } catch (e) {} }
    await page.waitForTimeout(1500);
    return { uploadRows: rows, processingBanner: banner, pendingLine: pending };
}
await visit('club-canary-f911dfa8-500', `/challenges/${CLUB}`, clubAfter, 'f911dfa8-1c22-4f78-a4ea-227f8af99948');
await visit('profile', '/profile');
for (const a of [...OLD, ...RECENT]) {
  await visit(`status-${a.id.slice(0, 8)}`, `/lift/status/${a.id}`, async (page) => { await page.waitForTimeout(5000); return { note: a.note }; });
  await visit(`player-${a.id.slice(0, 8)}`, `/challenges/${a.comp}/participants/${TOM}/video/${a.id}`, async () => ({ note: a.note }));
}
const BOWL = '3d796417-e693-4dcc-b871-dd0f968671d6';
await visit('bowlstatus-3d796417', `/bowling/status/${BOWL}`, async (page) => { await page.waitForTimeout(5000); return { note: 'Bowling 2026-02-26, Attempt pending, no LiftingResult' }; });
await visit('bowlresult-3d796417', `/bowling/result/${BOWL}`, async () => ({ note: 'Bowling 2026-02-26' }));
out.finishedAt = new Date().toISOString();
fs.writeFileSync(`${D}/walk-analysing.json`, JSON.stringify(out, null, 2));
await b.close();

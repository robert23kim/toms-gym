// Prod browser prove for delete-video-after-analysis. Fresh headless contexts only; every non-GET to our backend is fulfilled, never sent.
// usage: node prove-browser.mjs <userId> <deletedAttemptId> <controlAttemptId>
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire('/Users/toka/code/toms_gym/frontend/package.json');
const { chromium } = require('playwright');
const D = '/Users/toka/code/toms_gym/docs/sessions/2026-11-28-delete-video-after-analysis/prove';
const F = 'https://my-frontend-quyiiugyoq-ue.a.run.app';
const C = '32ca7bad-a970-4a09-acec-02b768793063';
const [U, DEL, CTRL] = process.argv.slice(2);
const results = [];
const check = (label, ok, detail = '') => { results.push({ label, ok, detail }); console.log(ok ? 'PASS' : 'FAIL', label, detail); };
const b = await chromium.launch({ headless: true });

const open = async (w, h, userId) => {
  const ctx = await b.newContext({ viewport: { width: w, height: h } });
  if (userId) await ctx.addInitScript((uid) => { try { localStorage.setItem('userId', uid); } catch (e) {} }, userId);
  const page = await ctx.newPage();
  await page.unrouteAll();
  const blocked = [];
  await page.route((url) => true, async (route) => {
    const m = route.request().method();
    if (m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS') {
      blocked.push(`${m} ${route.request().url()}`);
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    }
    return route.continue();
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  let first = true;
  const go = async (url) => {
    await page.goto(url, { waitUntil: 'load' });
    if (first) { await page.waitForTimeout(1500); first = false; await page.goto(url, { waitUntil: 'load' }); }
    await page.waitForTimeout(3500);
    return page.evaluate(() => document.body.innerText);
  };
  return { ctx, page, go, blocked, errors };
};
const count = (page, sel) => page.locator(sel).count();
const BOX = '[data-testid="delete-after-analysis"]';

for (const [w, h] of [[1280, 800], [390, 844]]) {
  // A. New visitor: the option exists and is off by default, and is remembered on this device once ticked.
  {
    const s = await open(w, h, null);
    const text = await s.go(`${F}/challenges/${C}/upload`);
    fs.writeFileSync(`${D}/browser-upload-${w}.txt`, text);
    check(`${w} upload page: checkbox present`, (await count(s.page, BOX)) === 1);
    check(`${w} upload page: unchecked by default`, (await count(s.page, BOX)) === 1 && !(await s.page.locator(BOX).isChecked()));
    check(`${w} upload page: label + helper`, text.includes('Delete my video after analysis') && text.includes("email you when the video is gone"));
    check(`${w} upload page: nothing stored yet`, (await s.page.evaluate(() => localStorage.getItem('deleteVideoAfterAnalysis'))) === null);
    await s.page.locator(BOX).check();
    const stored = await s.page.evaluate(() => localStorage.getItem('deleteVideoAfterAnalysis'));
    check(`${w} ticking stores the preference`, stored === 'true', `localStorage=${stored}`);
    await s.go(`${F}/challenges/${C}/upload`);
    check(`${w} preference survives a reload`, await s.page.locator(BOX).isChecked());
    await s.go(`${F}/challenges/${C}`);
    const cta = s.page.locator('button', { hasText: /upload|add|log|submit|record/i });
    const before = await count(s.page, BOX);
    let opened = before;
    for (let i = 0; i < (await cta.count()) && opened === 0; i += 1) {
      const btn = cta.nth(i);
      if (!(await btn.isVisible())) continue;
      const label = (await btn.innerText()).trim();
      if (/record now/i.test(label)) continue;
      await btn.click().catch(() => {});
      await s.page.waitForTimeout(600);
      opened = await count(s.page, BOX);
      if (opened) console.log(`   (form opened by "${label}")`);
    }
    check(`${w} challenge page: checkbox in the capture form, ticked from memory`, opened === 1 && (await s.page.locator(BOX).isChecked()), `boxes=${opened}`);
    check(`${w} new visitor: no writes attempted`, s.blocked.length === 0, s.blocked.join(' | '));
    check(`${w} new visitor: no page errors`, s.errors.length === 0, s.errors.join(' | ').slice(0, 300));
    await s.ctx.close();
  }
  // B. The canary's own view of the deleted attempt and of the control.
  {
    const s = await open(w, h, U);
    const video = (a) => `${F}/challenges/${C}/participants/${U}/video/${a}`;
    let text = await s.go(video(DEL));
    fs.writeFileSync(`${D}/browser-player-deleted-${w}.txt`, text);
    check(`${w} deleted player: deleted state shown`, (await count(s.page, '[data-testid="video-deleted"]')) >= 1 && text.includes('Video deleted at your request'));
    check(`${w} deleted player: no <video> element`, (await count(s.page, 'video')) === 0, `videos=${await count(s.page, 'video')}`);
    check(`${w} deleted player: metrics still shown`, /\d+(\.\d+)?\s*s\b/.test(text) || /plank/i.test(text), (text.match(/[^\n]*\d+(\.\d+)?\s*s\b[^\n]*/) || ['(no seconds line)'])[0].slice(0, 120));
    check(`${w} deleted player: no re-analyse / change lift type`, !/re-?analy[sz]e|change lift type/i.test(text));
    text = await s.go(video(CTRL));
    fs.writeFileSync(`${D}/browser-player-control-${w}.txt`, text);
    check(`${w} control player: <video> present`, (await count(s.page, 'video')) >= 1, `videos=${await count(s.page, 'video')}`);
    check(`${w} control player: no deleted state`, (await count(s.page, '[data-testid="video-deleted"]')) === 0);
    text = await s.go(`${F}/lift/status/${DEL}`);
    fs.writeFileSync(`${D}/browser-status-deleted-${w}.txt`, text);
    check(`${w} status page (deleted): deleted state, no pending notice`, (await count(s.page, '[data-testid="video-deleted"]')) >= 1 && (await count(s.page, '[data-testid="video-delete-pending"]')) === 0, `deleted=${await count(s.page, '[data-testid="video-deleted"]')}`);
    text = await s.go(`${F}/challenges/${C}`);
    fs.writeFileSync(`${D}/browser-challenge-${w}.txt`, text);
    check(`${w} challenge page renders for the canary`, text.includes('100 Club'), '');
    text = await s.go(`${F}/profile/${U}`);
    fs.writeFileSync(`${D}/browser-profile-${w}.txt`, text);
    check(`${w} profile renders`, text.length > 200 && s.errors.length === 0, s.errors.join(' | ').slice(0, 300));
    check(`${w} canary: no writes attempted`, s.blocked.length === 0, s.blocked.join(' | '));
    await s.ctx.close();
  }
}
await b.close();
fs.writeFileSync(`${D}/browser-results.json`, JSON.stringify(results, null, 1));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);

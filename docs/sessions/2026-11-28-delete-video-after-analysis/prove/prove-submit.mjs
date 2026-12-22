// Prod prove: does ticking the box put the flag in the upload request? Headless, and every write is fulfilled here, never sent.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire('/Users/toka/code/toms_gym/frontend/package.json');
const { chromium } = require('playwright');
const D = '/Users/toka/code/toms_gym/docs/sessions/2026-11-28-delete-video-after-analysis/prove';
const F = 'https://my-frontend-quyiiugyoq-ue.a.run.app';
const C = '32ca7bad-a970-4a09-acec-02b768793063';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': '*', 'access-control-allow-headers': '*' };
const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
const out = [];
const b = await chromium.launch({ headless: true });

for (const tick of [true, false]) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.unrouteAll();
  const writes = [];
  await page.route((url) => true, async (route) => {
    const r = route.request();
    const u = r.url();
    const m = r.method();
    if (u.includes('storage.googleapis.com/fake-upload')) {
      if (m !== 'OPTIONS') writes.push({ m, u: u.split('?')[0], bytes: (r.postDataBuffer() || Buffer.alloc(0)).length });
      return route.fulfill({ status: 200, headers: CORS, body: '' });
    }
    if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return route.continue();
    let body = null;
    try { body = JSON.parse(r.postData() || 'null'); } catch (e) { body = (r.postData() || '').slice(0, 200); }
    writes.push({ m, u, body });
    if (u.endsWith('/upload/signed-url')) {
      return json(route, { upload_url: 'https://storage.googleapis.com/fake-upload/object?sig=none', object_name: 'videos/prove-submit.mp4',
        public_url: 'https://storage.googleapis.com/jtr-lift-u-4ever-cool-bucket/videos/prove-submit.mp4', content_type: body?.content_type || 'video/mp4' });
    }
    if (u.endsWith('/upload/finalize')) {
      return json(route, { message: 'fulfilled by the prove script', url: body?.public_url, attempt_id: '00000000-0000-4000-8000-0000000000aa',
        user_competition_id: '00000000-0000-4000-8000-0000000000bb', user_id: '00000000-0000-4000-8000-0000000000cc',
        delete_video_after_analysis: body?.delete_video_after_analysis === true });
    }
    return json(route, {});
  });
  await page.goto(`${F}/challenges/${C}/upload`, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await page.goto(`${F}/challenges/${C}/upload`, { waitUntil: 'load' });
  await page.waitForTimeout(2500);
  await page.locator('input[type="email"]').first().fill('prove-submit@example.com');
  const box = page.locator('[data-testid="delete-after-analysis"]');
  if (tick) await box.check();
  const ticked = await box.isChecked();
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'prove-submit.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(2048, 1) });
  await page.waitForTimeout(500);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForTimeout(6000);
  const fin = writes.find((w) => w.u.endsWith('/upload/finalize'));
  const text = await page.evaluate(() => document.body.innerText);
  const row = { tick, ticked, sequence: writes.map((w) => `${w.m} ${w.u.replace('https://my-python-backend-quyiiugyoq-ue.a.run.app', '')}`), finalize_body: fin ? fin.body : null,
    landed_on: page.url().replace(F, ''), error_text: (text.match(/Please[^\n]*|failed[^\n]*/i) || [null])[0] };
  out.push(row);
  const ok = !!fin && fin.body.delete_video_after_analysis === tick && ticked === tick;
  console.log(ok ? 'PASS' : 'FAIL', `box ${tick ? 'ticked' : 'unticked'} -> finalize.delete_video_after_analysis =`, fin ? fin.body.delete_video_after_analysis : '(no finalize call)');
  console.log('   ', JSON.stringify(row).slice(0, 700));
  await ctx.close();
}
await b.close();
fs.writeFileSync(`${D}/submit-results.json`, JSON.stringify(out, null, 1));

// Prod proof for "Record now uploads on capture" + capture attributes.
// Every non-GET request is fulfilled locally; nothing is written to production.
// Run: node docs/sessions/2026-11-27-auto-upload-front-camera/prove-auto-upload.mjs
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire('/Users/toka/code/toms_gym/frontend/package.json');
const { chromium } = require('playwright');

const D = '/Users/toka/code/toms_gym/docs/sessions/2026-11-27-auto-upload-front-camera';
const F = 'https://my-frontend-quyiiugyoq-ue.a.run.app';
const B = 'https://my-python-backend-quyiiugyoq-ue.a.run.app';
const C = '32ca7bad-a970-4a09-acec-02b768793063';
const SITUP = '95b60b42-9220-4195-a659-b1d362093ea1';
const FIXTURE = '/Users/toka/code/toms_gym/backend/tests/fixtures/test_video_plank_10s.mp4';
const FAKE_USER = '00000000-0000-4000-8000-00000000c0de';
const FAKE_EMAIL = 'prove-canary@example.invalid';
const FAKE_ATTEMPT = '00000000-0000-4000-8000-0000000a77e1';
const FAKE_PUT = 'https://gcs-prove.invalid/fake-signed-put';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*', 'x-prove-fake': '1' };

const results = [];
const check = (label, ok, detail = '') => { results.push({ label, ok: !!ok, detail: String(detail) }); console.log(ok ? 'PASS' : 'FAIL', label, detail); };
const info = (label, detail) => { results.push({ label, info: true, detail: String(detail) }); console.log('INFO', label, detail); };

const browser = await chromium.launch({ headless: true });

// One isolated session. opts: {email, signFails, mockOpenSitup}
const session = async (name, opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.addInitScript(([uid, mail]) => {
    try {
      localStorage.setItem('userId', uid);
      if (mail) localStorage.setItem('userEmail', mail);
    } catch (e) { /* storage blocked */ }
    try { navigator.sendBeacon = () => false; } catch (e) { /* fetch fallback is routed */ }
  }, [FAKE_USER, opts.email === false ? null : FAKE_EMAIL]);
  const page = await ctx.newPage();
  await page.unrouteAll();

  const st = { upload: [], otherWrites: [], seenWrites: [], unfaked: [], fulfilled: 0, signFails: !!opts.signFails, gets: 0 };
  const json = (route, status, body) => route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) });

  ctx.on('request', (r) => {
    const m = r.method();
    if (m !== 'GET' && m !== 'HEAD') st.seenWrites.push(`${m} ${r.url().split('?')[0]}`);
  });
  ctx.on('requestfinished', async (r) => {
    const m = r.method();
    if (m === 'GET' || m === 'HEAD') return;
    try {
      const res = await r.response();
      const h = res ? await res.allHeaders() : {};
      if (h['x-prove-fake'] !== '1') st.unfaked.push(`${m} ${r.url().split('?')[0]} status=${res && res.status()}`);
    } catch (e) { st.unfaked.push(`${m} ${r.url().split('?')[0]} (headers unreadable: ${e.message})`); }
  });

  await page.route(() => true, async (route) => {
    const req = route.request();
    const m = req.method();
    const url = req.url();
    const path = url.split('?')[0];
    if (m === 'GET' || m === 'HEAD') {
      st.gets += 1;
      if (path === `${B}/lifting/result/${FAKE_ATTEMPT}`) return json(route, 200, { processing_status: 'failed' });
      if (opts.mockOpenSitup && path === `${B}/competitions`) {
        const real = await route.fetch();
        const body = await real.json();
        for (const c of body.competitions || []) if (c.id === SITUP) c.end_date = '2027-12-31T23:59:59+00:00';
        return route.fulfill({ response: real, body: JSON.stringify(body) });
      }
      return route.continue();
    }
    st.fulfilled += 1; // every branch below fulfils locally
    if (m === 'POST' && path === `${B}/upload/signed-url`) {
      st.upload.push('POST /upload/signed-url');
      if (st.signFails) return json(route, 500, { error: 'prove: forced signed-url failure' });
      return json(route, 200, { upload_url: FAKE_PUT, object_name: 'prove/fake.mp4', public_url: 'https://gcs-prove.invalid/fake.mp4', content_type: 'video/mp4' });
    }
    if (m === 'PUT' && path === FAKE_PUT) {
      // Playwright does not expose a File request body, so read the length header.
      st.upload.push(`PUT fake-gcs content-length=${(await req.allHeaders())['content-length'] ?? 'n/a'} content-type=${req.headers()['content-type']}`);
      return route.fulfill({ status: 200, headers: CORS, body: '' });
    }
    if (m === 'POST' && path === `${B}/upload/finalize`) {
      st.upload.push(`POST /upload/finalize ${req.postData() || ''}`);
      return json(route, 200, { message: 'prove', url: 'https://gcs-prove.invalid/fake.mp4', attempt_id: FAKE_ATTEMPT, user_id: FAKE_USER });
    }
    if (m === 'POST' && path === `${B}/lifting/analyze/${FAKE_ATTEMPT}`) {
      st.upload.push('POST /lifting/analyze/<fake attempt>');
      return json(route, 200, { status: 'queued' });
    }
    st.otherWrites.push(`${m} ${path} ${(req.postData() || '').slice(0, 300)}`);
    return route.fulfill({ status: 204, headers: CORS, body: '' });
  });

  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const open = async (url) => {
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(1500); // lib/staleChunk.ts may self-reload once after a deploy
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
  };
  const close = async () => {
    await page.waitForTimeout(500);
    check(`[${name}] every non-GET request got a fake response (zero real writes)`, st.unfaked.length === 0 && st.seenWrites.length === st.fulfilled,
      `seen=${st.seenWrites.length} fulfilled=${st.fulfilled} unfaked=${JSON.stringify(st.unfaked)}`);
    info(`[${name}] non-GET requests seen`, JSON.stringify(st.seenWrites));
    info(`[${name}] other (non-upload) writes fulfilled`, JSON.stringify(st.otherWrites));
    info(`[${name}] GETs passed through / page errors`, `${st.gets} / ${JSON.stringify(errors)}`);
    await ctx.close();
  };
  return { page, st, open, close };
};

const formText = (page) => page.evaluate(() => (document.querySelector('form')?.innerText || '(no form)'));
const SEQ = ['POST /upload/signed-url', 'PUT fake-gcs', 'POST /upload/finalize', 'POST /lifting/analyze/<fake attempt>'];
const isFullSeq = (u) => u.length === 4 && SEQ.every((s, i) => u[i].startsWith(s));

// ---------- S1: P1 happy path + negative control, P2 challenge attribute ----------
{
  const { page, st, open, close } = await session('S1 challenge');
  await open(`${F}/challenges/${C}?upload=1`);
  const iw = await page.evaluate(() => window.innerWidth);
  const ls = await page.evaluate(() => [localStorage.getItem('userId'), localStorage.getItem('userEmail')]);
  check('S1 viewport 390 and identity seeded', iw === 390 && ls[0] === FAKE_USER && ls[1] === FAKE_EMAIL, `innerWidth=${iw} ls=${ls}`);
  const body = await page.evaluate(() => document.body.innerText);
  check('S1 fetch canary: page is the 100 Club challenge with the upload form', body.includes('The 100 Club') && body.includes('Choose existing video') && body.includes('Record now'), '');
  const cam = page.locator('#challenge-video-camera');
  const lib = page.locator('#challenge-video-upload');
  check('S1 both inputs present', (await cam.count()) === 1 && (await lib.count()) === 1, `camera=${await cam.count()} library=${await lib.count()}`);
  check('P2 #challenge-video-camera capture="user"', (await cam.getAttribute('capture')) === 'user', `capture=${await cam.getAttribute('capture')} accept=${await cam.getAttribute('accept')}`);
  check('P2 #challenge-video-upload has no capture attribute', (await lib.getAttribute('capture')) === null, `capture=${await lib.getAttribute('capture')}`);
  const emailVal = await page.locator('form input[type="email"]').inputValue();
  const liftVal = (await page.locator('form select').count()) ? await page.locator('form select').inputValue() : '(no select)';
  info('S1 form values before any pick', `email=${emailVal} liftType=${liftVal}`);

  check('P1 counter reads 0 before any input is set', st.upload.length === 0, `upload requests=${st.upload.length}`);

  await lib.setInputFiles(FIXTURE);
  await page.waitForTimeout(3000);
  const afterLib = await formText(page);
  check('P1 negative control: library pick registered (file name shown)', afterLib.includes('test_video_plank_10s.mp4'), '');
  check('P1 negative control: library pick started NO upload after 3 s', st.upload.length === 0, `upload requests=${st.upload.length}`);
  check('P1 negative control: Submit button still offered', (await page.locator('form button[type="submit"]').count()) === 1, await page.locator('form button[type="submit"]').innerText().catch(() => '(none)'));

  await cam.setInputFiles(FIXTURE); // no click anywhere
  await page.waitForFunction(() => document.body.innerText.includes('Upload Successful'), null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const after = await page.evaluate(() => document.body.innerText);
  check('P1 camera pick started the upload with no Submit click: 4 requests in order', isFullSeq(st.upload), JSON.stringify(st.upload.map((u) => u.slice(0, 60))));
  const put = st.upload.find((u) => u.startsWith('PUT')) || '';
  const timing = st.otherWrites.find((w) => w.includes('upload-timing')) || '';
  check('P1 the app sent the whole fixture (6826224 bytes): PUT content-length or its own upload-timing sentBytes', put.includes('content-length=6826224') || timing.includes('"sentBytes":6826224'), `${put} | timing sentBytes ${(timing.match(/"sentBytes":\d+/) || ['n/a'])[0]}`);
  const fin = st.upload.find((u) => u.startsWith('POST /upload/finalize')) || '';
  info('P1 finalize payload', fin);
  check('P1 finalize carries the form values (challenge id, email, lift type shown in the form)', fin.includes(C) && fin.includes(FAKE_EMAIL) && fin.includes(`"lift_type":"${liftVal}"`), '');
  check('P1 success toast shown', after.includes('Upload Successful'), (after.match(/Upload Successful[^\n]*\n?[^\n]*/) || ['(none)'])[0].replace(/\n/g, ' | '));
  await page.screenshot({ path: `${D}/prove-auto-upload-success.png` });
  await close();
}

// ---------- S2: rule 4, capture with no email keeps the file and names what is missing ----------
{
  const { page, st, open, close } = await session('S2 no email', { email: false });
  await open(`${F}/challenges/${C}?upload=1`);
  const cam = page.locator('#challenge-video-camera');
  check('S2 form open, email empty', (await cam.count()) === 1 && (await page.locator('form input[type="email"]').inputValue()) === '', '');
  await cam.setInputFiles(FIXTURE);
  await page.waitForTimeout(3000);
  const t = await formText(page);
  check('Rule 4: no upload when email is missing', st.upload.length === 0, `upload requests=${st.upload.length}`);
  check('Rule 4: message names the missing field and the file is kept', t.includes('Enter your email address, then tap Upload Video. Your video is kept.') && t.includes('test_video_plank_10s.mp4'), (t.match(/Enter your[^\n]*/) || ['(no message)'])[0]);
  await close();
}

// ---------- S3: rule 5, failed auto-upload keeps the file and Submit still works ----------
{
  const { page, st, open, close } = await session('S3 failed auto-upload', { signFails: true });
  await open(`${F}/challenges/${C}?upload=1`);
  const cam = page.locator('#challenge-video-camera');
  await cam.setInputFiles(FIXTURE);
  await page.waitForTimeout(4000);
  const t = await formText(page);
  check('Rule 5: forced failure stopped at signed-url', st.upload.length === 1 && st.upload[0] === 'POST /upload/signed-url', JSON.stringify(st.upload));
  check('Rule 5: error shown and file still selected', t.includes('prove: forced signed-url failure') && t.includes('test_video_plank_10s.mp4'), (t.match(/prove:[^\n]*/) || ['(no error text)'])[0]);
  st.signFails = false;
  st.upload.length = 0;
  await page.locator('form button[type="submit"]').click();
  await page.waitForFunction(() => document.body.innerText.includes('Upload Successful'), null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1000);
  check('Rule 5: Submit then uploads the kept file (4 requests, no re-pick)', isFullSeq(st.upload), JSON.stringify(st.upload.map((u) => u.slice(0, 60))));
  await close();
}

// ---------- S4: P2 Home record input + a photo input ----------
{
  const sel = 'input[id^="home-challenge-"][id$="-record"]';
  const a = await session('S4a home, live data');
  await a.open(`${F}/`);
  const liveCount = await a.page.locator(sel).count();
  info('P2 Home record input with LIVE data', `count=${liveCount} (the only ongoing challenge is the 100 Club, a link row, so 0 is expected today)`);
  if (liveCount) check('P2 Home record input capture="user" (live data)', (await a.page.locator(sel).first().getAttribute('capture')) === 'user', '');
  await a.close();

  const b = await session('S4b home, GET /competitions patched so the Situp challenge is ongoing', { mockOpenSitup: true });
  await b.open(`${F}/`);
  const n = await b.page.locator(sel).count();
  if (n) {
    const rec = b.page.locator(sel).first();
    const id = await rec.getAttribute('id');
    const label = await b.page.locator(`label[for="${id}"]`).getAttribute('aria-label');
    check('P2 Home record input capture="user" (deployed bundle, patched read)', (await rec.getAttribute('capture')) === 'user' && (await rec.getAttribute('accept')) === 'video/*', `id=${id} label="${label}" capture=${await rec.getAttribute('capture')}`);
    const up = b.page.locator(`#${id.replace(/-record$/, '-upload')}`);
    check('P2 Home "Upload a video" input has no capture attribute', (await up.count()) === 1 && (await up.getAttribute('capture')) === null, `capture=${await up.getAttribute('capture')}`);
  } else {
    check('P2 Home record input rendered with patched read', false, 'row did not render');
  }
  await b.close();

  const g = await session('S4c golf upload');
  await g.open(`${F}/golf/upload`);
  const photo = g.page.locator('#golf-scorecard-camera');
  const pc = await photo.count();
  check('P2 photo input #golf-scorecard-camera stays capture="environment"', pc === 1 && (await photo.getAttribute('capture')) === 'environment' && (await photo.getAttribute('accept')) === 'image/*', pc ? `capture=${await photo.getAttribute('capture')} accept=${await photo.getAttribute('accept')}` : 'input not rendered');
  await g.close();
}

await browser.close();
const failed = results.filter((r) => !r.info && !r.ok);
fs.writeFileSync(`${D}/prove-auto-upload-results.json`, JSON.stringify({ ranAt: new Date().toISOString(), frontend: F, failed: failed.length, results }, null, 1));
console.log(`\n${results.filter((r) => !r.info).length} checks, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);

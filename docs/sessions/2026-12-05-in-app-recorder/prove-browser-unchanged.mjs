// Prod check: in a browser, Record now is still the capture input, even in a browser that could run the recorder.
// Headless Chrome with a fake camera and MP4 MediaRecorder, so the only thing keeping the recorder off is the app-only gate.
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire('/Users/toka/code/toms_gym/frontend/package.json');
const { chromium } = require('playwright');
const D = '/Users/toka/code/toms_gym/docs/sessions/2026-12-05-in-app-recorder';
const F = 'https://my-frontend-quyiiugyoq-ue.a.run.app';
const C = '32ca7bad-a970-4a09-acec-02b768793063';
const U = '7844e26d-e65c-4e9e-a4f6-9678041e61b4';
const results = [];
const check = (label, ok, detail = '') => { results.push({ label, ok, detail }); console.log(ok ? 'PASS' : 'FAIL', label, detail); };

const b = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript((uid) => {
  try { localStorage.setItem('userId', uid); } catch (e) {}
  window.__gum = 0;
  const md = navigator.mediaDevices;
  if (md && md.getUserMedia) { const real = md.getUserMedia.bind(md); md.getUserMedia = (...a) => { window.__gum += 1; return real(...a); }; }
}, U);
const page = await ctx.newPage();
await page.unrouteAll();
const writes = [];
await page.route((url) => true, async (route) => {
  const m = route.request().method();
  if (m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS') { writes.push(`${m} ${route.request().url()}`); return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); }
  return route.continue();
});

await page.goto(`${F}/challenges/${C}`, { waitUntil: 'load' });
await page.waitForTimeout(1500);
await page.goto(`${F}/challenges/${C}`, { waitUntil: 'load' });
await page.waitForTimeout(4000);
const caps = await page.evaluate(() => ({ build: document.body.innerText.match(/v20\d\d-\d\d-\d\d \d\d:\d\d UTC/)?.[0] ?? null, native: !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()),
  mp4: typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('video/mp4;codecs=avc1.42E01F'), camera: !!navigator.mediaDevices?.getUserMedia }));
check('this browser could run the recorder (MP4 + camera), so only the app gate keeps it off', caps.mp4 && caps.camera && !caps.native, JSON.stringify(caps));
await page.locator('button:visible', { hasText: /log this week/i }).first().click();
await page.waitForTimeout(800);
const form = await page.evaluate(() => {
  const label = document.querySelector('label[for="challenge-video-camera"]');
  const input = document.getElementById('challenge-video-camera');
  return { labelText: label?.innerText.trim() ?? null, capture: input?.getAttribute('capture') ?? null, accept: input?.getAttribute('accept') ?? null, type: input?.getAttribute('type') ?? null,
    recorderButtons: document.querySelectorAll('[data-testid="record-in-app"]').length };
});
check('challenge form: Record now is a label for the capture input', form.labelText === 'Record now' && form.capture === 'user' && form.accept === 'video/*' && form.type === 'file', JSON.stringify(form));
check('challenge form: no in-app recorder button', form.recorderButtons === 0);
const chooser = page.waitForEvent('filechooser', { timeout: 5000 }).then(() => true).catch(() => false);
await page.locator('label[for="challenge-video-camera"]').tap();
check('tapping Record now opens the browser file chooser', await chooser);
await page.waitForTimeout(800);
check('no recorder overlay and the camera was never requested', (await page.locator('[data-testid="in-app-recorder"]').count()) === 0 && (await page.evaluate(() => window.__gum)) === 0, `getUserMedia calls=${await page.evaluate(() => window.__gum)}`);

await page.goto(`${F}/`, { waitUntil: 'load' });
await page.waitForTimeout(4000);
const home = await page.evaluate(() => {
  const inputs = [...document.querySelectorAll('input[type="file"][capture="user"]')];
  return { captureInputs: inputs.map((i) => i.id), labels: inputs.map((i) => document.querySelector(`label[for="${i.id}"]`)?.tagName ?? null), inAppButtons: document.querySelectorAll('[data-testid$="-in-app"]').length };
});
check('home: record rows are labels for capture inputs, no in-app buttons', home.captureInputs.length > 0 && home.labels.every((t) => t === 'LABEL') && home.inAppButtons === 0, JSON.stringify(home));
check('only the boot beacon was attempted as a write', writes.every((w) => w.endsWith('/log-error')), writes.join(' | '));
await b.close();
fs.writeFileSync(`${D}/prove-browser-unchanged.json`, JSON.stringify(results, null, 1));
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed}/${results.length} passed`);

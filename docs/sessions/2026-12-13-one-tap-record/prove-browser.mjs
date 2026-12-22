import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire('/Users/toka/code/toms_gym/frontend/package.json');
const { chromium } = require('playwright');

const FE = 'https://my-frontend-quyiiugyoq-ue.a.run.app';
const BE = 'https://my-python-backend-quyiiugyoq-ue.a.run.app';
const CID = '32ca7bad-a970-4a09-acec-02b768793063';
const VIEWER = 'b7bb417c-9407-42c5-9cee-be7816d03f13';
const OTHER = '7844e26d-e65c-4e9e-a4f6-9678041e61b4';
const DIR = '/Users/toka/code/toms_gym/docs/sessions/2026-12-13-one-tap-record';
const PROOF = `${DIR}/proof`;
const W = Number(process.argv[2] || 390);
const H = Number(process.argv[3] || 844);
const TAG = `${W}x${H}`;
fs.mkdirSync(PROOF, { recursive: true });

const out = { viewport: TAG, startedAt: new Date().toISOString(), phases: {}, claims: {} };
const requests = [];
const nonGet = [];
const consoleErrors = [];
const pageErrors = [];
const badResponses = [];
let phase = 'init';
let lastResultReqAt = 0;
let pendingResults = 0;
const bodies = {};

const getJSON = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} -> ${r.status}`);
  return r.json();
};

const weekOf = (at, rules) => {
  const instant = new Date(/([zZ]|[+-]\d\d:?\d\d)$/.test(at) ? at : `${at}Z`);
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: rules.tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
  return Math.floor((Date.parse(`${local}T00:00:00Z`) - Date.parse(`${rules.week_start}T00:00:00Z`)) / (7 * 86400000)) + 1;
};

const liftsFromResult = (res, attemptType, rules, boardTypes) => {
  if (!res || res.processing_status !== 'completed' || !res.report) return null;
  if (!boardTypes.includes(attemptType)) return null;
  const rep = res.report;
  const t = String(rep.lift_type || '').trim().toLowerCase();
  if (t === 'plank') return rep.total_in_plank_s == null ? null : Math.floor(rep.total_in_plank_s / rules.plank_seconds_per_lift);
  if (!['situp', 'pushup', 'squat'].includes(t)) return t === 'auto' ? null : 0;
  if (rep.total_reps == null) return null;
  if (t !== 'situp' || !rep.rep_metrics?.length) return rep.total_reps;
  const clean = rep.rep_metrics.filter((m) => (m.form_score ?? -1) >= 70).length;
  return clean + 0.5 * Math.max(0, rep.total_reps - clean);
};

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: W, height: H } });
await context.addInitScript((uid) => {
  try { localStorage.setItem('userId', uid); } catch {}
}, VIEWER);

const guard = async (route) => {
  const req = route.request();
  if (req.method() !== 'GET') {
    nonGet.push({ phase, method: req.method(), url: req.url() });
    return route.fulfill({ status: 204, body: '' });
  }
  return route.continue();
};
await context.unrouteAll();
await context.route(() => true, guard);

const page = await context.newPage();
await page.unrouteAll();
await page.route(() => true, guard);

page.on('request', (req) => {
  const url = req.url();
  requests.push({ phase, t: Date.now(), method: req.method(), url });
  if (url.includes('/lifting/result/')) { pendingResults++; lastResultReqAt = Date.now(); }
});
const done = (req) => { if (req.url().includes('/lifting/result/')) { pendingResults = Math.max(0, pendingResults - 1); lastResultReqAt = Date.now(); } };
page.on('requestfinished', done);
page.on('requestfailed', (req) => { done(req); badResponses.push({ phase, url: req.url(), failure: req.failure()?.errorText }); });
page.on('response', async (res) => {
  const url = res.url();
  if (res.status() >= 400) badResponses.push({ phase, url, status: res.status() });
  if (url.startsWith(BE) && (url.endsWith(`/competitions/${CID}/leaderboard`) || url.endsWith(`/competitions/${CID}/lifts`))) {
    try { bodies[url.endsWith('/leaderboard') ? 'leaderboard' : 'lifts'] = await res.json(); } catch {}
  }
});
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push({ phase, text: m.text(), at: m.location()?.url, page: page.url() }); });
page.on('pageerror', (e) => pageErrors.push({ phase, message: String(e?.message || e), page: page.url() }));

let taps = 0;
const tapLog = [];
const tap = async (loc, label) => {
  await loc.scrollIntoViewIfNeeded();
  await loc.click();
  taps++;
  tapLog.push({ phase, n: taps, label });
};

const settle = async (quietMs = 2000, maxMs = 60000) => {
  const t0 = Date.now();
  await page.waitForLoadState('networkidle', { timeout: maxMs }).catch(() => {});
  while (Date.now() - t0 < maxMs) {
    if (pendingResults === 0 && Date.now() - lastResultReqAt > quietMs) return Date.now() - t0;
    await page.waitForTimeout(250);
  }
  return -1;
};

const resultIdsSince = (i) => requests.slice(i).filter((r) => r.url.includes('/lifting/result/')).map((r) => r.url.split('/lifting/result/')[1].split('?')[0]);

const visitChallenge = async (label, query = '') => {
  phase = label;
  taps = 0;
  await page.goto(`${FE}/challenges/${CID}${query}`, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  const settledMs = await settle();
  return settledMs;
};

const athleteControl = async (name) => {
  const chip = page.locator('button[aria-expanded]').filter({ hasText: name }).filter({ hasText: /weeks/i });
  if (await chip.count()) return { loc: chip.first(), kind: 'podium chip' };
  const row = page.locator('[data-testid="leaderboard-row"], [data-testid="you-row"]').filter({ hasText: name });
  const pill = row.locator('button', { hasText: /Weeks/ });
  if (await pill.count()) return { loc: pill.first(), kind: 'row Weeks pill' };
  return null;
};

const readPanel = async (index) => {
  const panel = page.locator(`#week-uploads-${index}`);
  const visible = await panel.isVisible().catch(() => false);
  if (!visible) return { visible };
  const check = page.locator(`[data-testid="week-check-${index}"]`);
  const t0 = Date.now();
  let state = await check.getAttribute('data-state');
  while (state === 'loading' && Date.now() - t0 < 45000) {
    await page.waitForTimeout(500);
    state = await check.getAttribute('data-state');
  }
  await page.waitForTimeout(800);
  state = await check.getAttribute('data-state');
  const checkText = (await check.innerText()).replace(/\s+/g, ' ').trim();
  const rows = await panel.locator('[data-testid^="week-upload-"]').evaluateAll((els) => els.map((e) => ({
    testid: e.getAttribute('data-testid'),
    status: e.getAttribute('data-status'),
    link: e.getAttribute('data-link'),
    tag: e.tagName,
    href: e.getAttribute('href'),
    text: e.innerText.replace(/\s+/g, ' ').trim(),
  })));
  const text = (await panel.innerText()).replace(/\s+/g, ' ').trim();
  return { visible, state, checkText, rows, text, waitedMs: Date.now() - t0 };
};

const truthForWeek = async (userId, index, board, lifts) => {
  const rules = board.consistency.rules;
  const boardTypes = (board.lift_types?.length ? board.lift_types : ['Situp', 'Pushup', 'Squat', 'Plank']).filter((t) => ['Situp', 'Pushup', 'Squat', 'Plank'].includes(t));
  const mine = lifts.lifts.filter((a) => a.participant_id === userId && a.created_at && weekOf(a.created_at, rules) === index);
  const shown = mine.filter((a) => (a.video_url || a.video_deleted) && a.status !== 'failed');
  const per = [];
  for (const a of mine) {
    let res = null;
    let err = null;
    try { res = await getJSON(`${BE}/lifting/result/${a.id}`); } catch (e) { err = String(e.message); }
    per.push({
      id: a.id, created_at: a.created_at, lift_type: a.lift_type, status: a.status, video_deleted: a.video_deleted, has_video: !!a.video_url,
      shown: shown.includes(a), processing_status: res?.processing_status ?? null, report_type: res?.report?.lift_type ?? null,
      total_reps: res?.report?.total_reps ?? null, plank_s: res?.report?.total_in_plank_s ?? null,
      lifts: liftsFromResult(res, a.lift_type, rules, boardTypes), err,
    });
  }
  const sum = per.filter((p) => p.shown && p.lifts != null).reduce((s, p) => s + p.lifts, 0);
  const row = board.rows.find((r) => String(r.user_id) === userId);
  const wk = row?.weeks?.find((w) => w.index === index);
  return { index, allAttempts: mine.length, shownAttempts: shown.length, shownIds: shown.map((a) => a.id), sum, board: wk?.lifts ?? null, per };
};

const shot = async (name, full = false) => {
  const p = `${PROOF}/browser-${TAG}-${name}.png`;
  await page.screenshot({ path: p, fullPage: full });
  return p;
};

try {
  // Canary: a non-GET from the page must be recorded and fulfilled, never sent.
  phase = 'canary';
  await page.goto(`${FE}/robots.txt`, { waitUntil: 'load' }).catch(() => {});
  const canaryStatus = await page.evaluate(async (u) => { try { const r = await fetch(u, { method: 'POST', body: '{}' }); return r.status; } catch (e) { return String(e); } }, `${BE}/__prove_canary_never_sent`);
  out.canary = { status: canaryStatus, recorded: nonGet.filter((r) => r.phase === 'canary').length };
  nonGet.length = 0;

  // B1: page load
  const loadStart = requests.length;
  const settledMs = await visitChallenge('load');
  out.innerWidth = await page.evaluate(() => [window.innerWidth, window.innerHeight]);
  out.serviceWorkers = await page.evaluate(async () => (navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 'no api'));
  const board = bodies.leaderboard;
  const lifts = bodies.lifts;
  if (!board || !lifts) throw new Error(`page did not fetch leaderboard/lifts (${!!board}/${!!lifts})`);
  const liveIndex = board.consistency?.week_index;
  const loadIds = resultIdsSince(loadStart);
  const owner = Object.fromEntries(lifts.lifts.map((a) => [a.id, a.participant_id]));
  const viewerIds = lifts.lifts.filter((a) => a.participant_id === VIEWER).map((a) => a.id);
  out.phases.load = {
    settledMs, liveIndex, resultRequests: loadIds.length, uniqueResultIds: new Set(loadIds).size,
    owners: loadIds.reduce((m, i) => ((m[owner[i] || 'unknown'] = (m[owner[i] || 'unknown'] || 0) + 1), m), {}),
    viewerAttemptsInLifts: viewerIds.length,
    viewerAttemptsNotRequested: viewerIds.filter((i) => !loadIds.includes(i)),
    ids: loadIds,
  };
  out.phases.load.screenshot = await shot('01-load');
  out.phases.load.pageText = (await page.locator('main').first().innerText().catch(() => page.locator('body').innerText())).slice(0, 4000);

  // B2/B3/B4: other athlete, gate's week (the live week)
  const otherName = board.rows.find((r) => String(r.user_id) === OTHER)?.name;
  const ctrl = await athleteControl(otherName);
  if (!ctrl) throw new Error(`no weeks control for ${otherName}`);
  phase = 'other-open';
  taps = 0;
  const openStart = requests.length;
  await tap(ctrl.loc, `${ctrl.kind} ${otherName}`);
  await page.waitForTimeout(500);
  const weekTables = await page.locator('[data-testid="week-table"]').count();
  const toggle = page.locator(`[data-testid="week-toggle-${liveIndex}"]`);
  const autoOpen = (await toggle.getAttribute('aria-expanded').catch(() => null)) === 'true';
  if (!autoOpen) await tap(toggle, `week-toggle-${liveIndex}`);
  const tapsToList = taps;
  const layout = await page.evaluate((idx) => {
    const table = document.querySelector('[data-testid="week-table"]');
    const wrap = table?.parentElement;
    const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) }; };
    const toggles = [...document.querySelectorAll('[data-testid^="week-toggle-"]')].map((b) => ({ id: b.getAttribute('data-testid'), ...box(b) }));
    return {
      innerWidth: window.innerWidth,
      table: box(table), wrap: box(wrap),
      tableScrollWidth: table?.scrollWidth, wrapClientWidth: wrap?.clientWidth, wrapScrollWidth: wrap?.scrollWidth,
      toggles, liveRow: box(document.querySelector(`[data-testid="week-row-${idx}"]`)),
    };
  }, liveIndex);
  await page.locator('[data-testid="week-table"]').scrollIntoViewIfNeeded().catch(() => {});
  await page.locator(`[data-testid="week-row-${liveIndex}"]`).evaluate((el) => el.scrollIntoView({ block: 'center' })).catch(() => {});
  const tableShot = await shot('02b-week-table');
  const panel = await readPanel(liveIndex);
  await settle(2000, 30000);
  const openIds = resultIdsSince(openStart);
  const truth = await truthForWeek(OTHER, liveIndex, bodies.leaderboard, bodies.lifts);
  out.phases.otherWeek = {
    otherName, control: ctrl.kind, weekTables, autoOpen, tapsToList, layout, tableShot, panel,
    resultRequests: openIds, resultOwners: [...new Set(openIds.map((i) => owner[i] || 'unknown'))],
    requestedOutsideWeek: openIds.filter((i) => !truth.shownIds.includes(i)),
    weekNotRequested: truth.shownIds.filter((i) => !openIds.includes(i)),
    leaderboardRefetches: requests.slice(openStart).filter((r) => r.url.endsWith('/leaderboard')).length,
    truth,
  };
  out.phases.otherWeek.screenshot = await shot('02-other-week');
  await page.locator(`#week-uploads-${liveIndex}`).scrollIntoViewIfNeeded().catch(() => {});
  out.phases.otherWeek.screenshotPanel = await shot('03-other-week-panel');

  // B5: follow one video link
  const link = page.locator(`#week-uploads-${liveIndex} a[data-testid^="week-upload-"]`).first();
  if (await link.count()) {
    const href = await link.getAttribute('href');
    phase = 'video';
    await tap(link, `video ${href}`);
    await page.waitForURL((u) => u.pathname === href, { timeout: 15000 });
    await page.waitForTimeout(1500);
    await settle(1500, 30000);
    out.phases.video = {
      href, url: page.url(), tapsToVideo: taps,
      text: (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 1500),
      videoElements: await page.locator('video').count(),
      videoState: await page.locator('video').first().evaluate((v) => ({ error: v.error ? v.error.code : null, readyState: v.readyState, networkState: v.networkState, src: (v.currentSrc || '').slice(-60), canPlayMp4H264: v.canPlayType('video/mp4; codecs="avc1.42E01E"') })).catch((e) => String(e)),
    };
    out.phases.video.screenshot = await shot('04-video');
  } else {
    out.phases.video = { skipped: 'no linked row in the panel' };
  }

  // B7: a video in a past week of the other athlete
  await visitChallenge('other-past');
  const ctrl2 = await athleteControl(otherName);
  await tap(ctrl2.loc, `${ctrl2.kind} ${otherName}`);
  await page.waitForTimeout(500);
  const otherRow = bodies.leaderboard.rows.find((r) => String(r.user_id) === OTHER);
  const otherPast = [...(otherRow.weeks || [])].filter((w) => w.index < liveIndex).sort((a, b) => b.index - a.index);
  let opIdx = null;
  for (const w of otherPast) if (await page.locator(`[data-testid="week-toggle-${w.index}"]`).count()) { opIdx = w.index; break; }
  await tap(page.locator(`[data-testid="week-toggle-${opIdx}"]`), `week-toggle-${opIdx}`);
  await page.locator(`#week-uploads-${opIdx}`).waitFor({ timeout: 10000 });
  const pastLink = page.locator(`#week-uploads-${opIdx} a[data-testid^="week-upload-"]`).first();
  const pastHref = (await pastLink.count()) ? await pastLink.getAttribute('href') : null;
  const liveClosed = !(await page.locator(`#week-uploads-${liveIndex}`).isVisible().catch(() => false));
  if (pastHref) {
    await tap(pastLink, `video ${pastHref}`);
    await page.waitForURL((u) => u.pathname === pastHref, { timeout: 15000 });
    await page.waitForTimeout(1000);
  }
  out.phases.otherPastVideo = { week: opIdx, href: pastHref, url: page.url(), taps, liveClosed };

  // B6: viewer's own row to a past week
  await visitChallenge('own');
  const viewerName = bodies.leaderboard.rows.find((r) => String(r.user_id) === VIEWER)?.name;
  const own = await athleteControl(viewerName);
  if (!own) throw new Error(`no weeks control for viewer ${viewerName}`);
  const ownStart = requests.length;
  await tap(own.loc, `${own.kind} ${viewerName}`);
  await page.waitForTimeout(500);
  const viewerRow = bodies.leaderboard.rows.find((r) => String(r.user_id) === VIEWER);
  const past = [...(viewerRow.weeks || [])].filter((w) => w.index < liveIndex).sort((a, b) => b.index - a.index);
  let pastIdx = null;
  for (const w of past) if (await page.locator(`[data-testid="week-toggle-${w.index}"]`).count()) { pastIdx = w.index; break; }
  const liveOpenBefore = await page.locator(`#week-uploads-${liveIndex}`).isVisible().catch(() => false);
  await tap(page.locator(`[data-testid="week-toggle-${pastIdx}"]`), `week-toggle-${pastIdx}`);
  const ownPanel = await readPanel(pastIdx);
  await settle(2000, 30000);
  const ownIds = resultIdsSince(ownStart);
  const ownTruth = await truthForWeek(VIEWER, pastIdx, bodies.leaderboard, bodies.lifts);
  out.phases.ownPastWeek = {
    viewerName, control: own.kind, pastIdx, liveOpenBefore,
    liveOpenAfter: await page.locator(`#week-uploads-${liveIndex}`).isVisible().catch(() => false),
    tapsToList: taps, panel: ownPanel, resultRequests: ownIds, truth: ownTruth,
  };
  await page.locator(`#week-uploads-${pastIdx}`).scrollIntoViewIfNeeded().catch(() => {});
  out.phases.ownPastWeek.screenshot = await shot('05-own-past-week');

  // B8: browser upload path unchanged
  await visitChallenge('cta');
  const absent = async () => ({
    inAppRecorder: await page.locator('[data-testid="in-app-recorder"]').count(),
    moreOptions: await page.locator('[data-testid="upload-more-options"], [data-testid="header-upload-more-options"]').count(),
    newCtaIds: await page.locator('[data-testid="mobile-upload-cta-button"], [data-testid="header-upload-cta"]').count(),
    stickyCanary: await page.locator('[data-testid="mobile-upload-cta"]').count(),
    weekCanary: await page.locator('[data-testid="podium"]').count(),
    form: await page.locator('form #challenge-video-camera').count(),
  });
  const before = await absent();
  const stickyBtn = page.locator('[data-testid="mobile-upload-cta"] button');
  let ctaLoc = stickyBtn;
  let ctaKind = 'sticky';
  if (!(await stickyBtn.isVisible().catch(() => false))) {
    ctaKind = 'header';
    ctaLoc = page.locator('main button, button').filter({ hasText: /Log this week|Upload/ }).filter({ visible: true }).first();
  }
  const ctaText = (await ctaLoc.innerText()).trim();
  await tap(ctaLoc, `upload CTA (${ctaKind})`);
  await page.waitForTimeout(800);
  const formInfo = await page.evaluate(() => {
    const input = document.getElementById('challenge-video-camera');
    const label = document.querySelector('label[for="challenge-video-camera"]');
    return {
      form: !!input?.closest('form'),
      inputCapture: input?.getAttribute('capture') ?? null,
      inputAccept: input?.getAttribute('accept') ?? null,
      labelText: label?.textContent?.trim() ?? null,
      recordInAppButton: document.querySelectorAll('[data-testid="record-in-app"]').length,
    };
  });
  out.phases.cta = { ctaKind, ctaText, taps, before, after: await absent(), formInfo };
  await page.locator('#challenge-video-camera').locator('xpath=ancestor::form').scrollIntoViewIfNeeded().catch(() => {});
  out.phases.cta.screenshot = await shot('06-cta-form');

  await visitChallenge('record1', '?record=1');
  out.phases.record1 = {
    url: page.url(),
    form: await page.locator('form #challenge-video-camera').count(),
    ...(await absent()),
  };
  out.phases.record1.screenshot = await shot('07-record1');

  if (W < 768) {
    phase = 'home';
    await page.goto(`${FE}/`, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await settle(1500, 30000);
    const homeRows = await page.locator('section[aria-label="To-do"] a').evaluateAll((els) => els.map((e) => ({ href: e.getAttribute('href'), testid: e.getAttribute('data-testid'), text: e.innerText.replace(/\s+/g, ' ').trim() })));
    out.phases.home = {
      todo: await page.locator('section[aria-label="To-do"]').count(),
      rows: homeRows,
      clubRecord: await page.locator('[data-testid^="home-club-record-"], [data-testid^="home-club-open-"]').count(),
      recordLinks: homeRows.filter((r) => (r.href || '').includes('record=1')).length,
    };
    out.phases.home.screenshot = await shot('08-home');
    phase = 'lift';
    await page.goto(`${FE}/lift`, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await settle(1500, 30000);
    const clubLinks = await page.locator(`a[href^="/challenges/${CID}"]`).evaluateAll((els) => els.map((e) => ({ href: e.getAttribute('href'), testid: e.getAttribute('data-testid'), text: e.innerText.replace(/\s+/g, ' ').trim() })));
    out.phases.lift = { clubLinks, liftClubRecord: await page.locator('[data-testid="lift-club-record"]').count() };
    out.phases.lift.screenshot = await shot('09-lift');
  }
} catch (e) {
  out.error = String(e?.stack || e);
  await shot('error').catch(() => {});
} finally {
  out.tapLog = tapLog;
  out.nonGet = nonGet;
  out.consoleErrors = consoleErrors;
  out.pageErrors = pageErrors;
  out.badResponses = badResponses;
  out.requestCount = requests.length;
  out.liftsCount = bodies.lifts?.lifts?.length ?? null;
  fs.writeFileSync(`${DIR}/proof/browser-${TAG}-requests.json`, JSON.stringify(requests, null, 1));
  fs.writeFileSync(`${DIR}/proof/browser-${TAG}-result.json`, JSON.stringify(out, null, 1));
  await browser.close();
  console.log(JSON.stringify({ viewport: TAG, error: out.error ?? null, innerWidth: out.innerWidth, nonGet: nonGet.length, consoleErrors: consoleErrors.length, pageErrors: pageErrors.length }));
}

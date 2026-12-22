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
const W = 390;
const H = 844;
// Hard-coded UTC bounds of the America/New_York weeks (EST = UTC-5), not derived from the page.
const WEEK = {
  5: [Date.parse('2026-11-30T05:00:00Z'), Date.parse('2026-12-07T05:00:00Z')],
  6: [Date.parse('2026-12-07T05:00:00Z'), Date.parse('2026-12-14T05:00:00Z')],
};

const out = { startedAt: new Date().toISOString(), phases: {} };
const requests = [];
const nonGet = [];
const consoleErrors = [];
const pageErrors = [];
const bad = [];
let phase = 'init';
let pending = 0;
let lastAt = 0;

const getJSON = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} -> ${r.status}`);
  return r.json();
};
const ts = (s) => Date.parse(/([zZ]|[+-]\d\d:?\d\d)$/.test(s) ? s : `${s}Z`);
const inWeek = (a, n) => { const t = ts(a.created_at); return t >= WEEK[n][0] && t < WEEK[n][1]; };

// Backend rule (services/consistency.py attempt_lifts + challenge_leaderboard.attempt_rep_score), keyed on the ATTEMPT's type.
const myLifts = (attempt, res) => {
  if (!res || res.processing_status !== 'completed' || !res.report) return null;
  const rep = res.report;
  if (attempt.lift_type === 'Plank') return rep.total_in_plank_s == null ? null : Math.floor(rep.total_in_plank_s / 10);
  if (['Pushup', 'Squat'].includes(attempt.lift_type)) return rep.total_reps ?? null;
  if (attempt.lift_type === 'Situp') {
    if (rep.total_reps == null) return null;
    const scores = (rep.rep_metrics || []).map((m) => m.form_score).filter((v) => v != null);
    if (!scores.length) return rep.total_reps;
    const clean = scores.filter((v) => Number(v) >= 70).length;
    return clean + 0.5 * Math.max(0, rep.total_reps - clean);
  }
  return 0;
};

const truth = async (lifts, board, user, n) => {
  const mine = lifts.lifts.filter((a) => a.participant_id === user && inWeek(a, n));
  const shown = mine.filter((a) => (a.video_url || a.video_deleted) && a.status !== 'failed');
  const per = [];
  for (const a of mine) {
    let res = null; let err = null;
    try { res = await getJSON(`${BE}/lifting/result/${a.id}`); } catch (e) { err = String(e.message); }
    per.push({ id: a.id, type: a.lift_type, status: a.status, deleted: a.video_deleted, created_at: a.created_at, reportType: res?.report?.lift_type ?? null, reps: res?.report?.total_reps ?? null, plank_s: res?.report?.total_in_plank_s ?? null, lifts: myLifts(a, res), err });
  }
  const sum = per.reduce((s, p) => s + (p.lifts ?? 0), 0);
  const row = board.rows.find((r) => String(r.user_id) === user);
  const wk = row?.weeks?.find((w) => w.index === n);
  return { week: n, attempts: mine.length, shown: shown.length, ids: shown.map((a) => a.id), sum, board: wk?.lifts ?? null, per };
};

const pre = { lifts: await getJSON(`${BE}/competitions/${CID}/lifts`), board: await getJSON(`${BE}/competitions/${CID}/leaderboard`) };
const owner = Object.fromEntries(pre.lifts.lifts.map((a) => [a.id, a.participant_id]));
const nameOf = (id) => pre.board.rows.find((r) => String(r.user_id) === id)?.name;
out.pre = { lifts: pre.lifts.lifts.length, liveIndex: pre.board.consistency?.week_index, rows: pre.board.rows.map((r) => ({ id: r.user_id, name: r.name, weeks: (r.weeks || []).map((w) => [w.index, w.lifts]) })) };

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: W, height: H } });
await context.addInitScript((uid) => { try { localStorage.setItem('userId', uid); } catch {} }, VIEWER);
const guard = async (route) => {
  const req = route.request();
  if (req.method() !== 'GET') {
    nonGet.push({ phase, method: req.method(), url: req.url(), body: (req.postData() || '').slice(0, 300) });
    return route.fulfill({ status: 204, body: '' });
  }
  return route.fallback();
};
await context.unrouteAll();
await context.route(() => true, guard);
const page = await context.newPage();
await page.unrouteAll();
await page.route(() => true, guard);

page.on('request', (req) => {
  const url = req.url();
  requests.push({ phase, method: req.method(), url });
  if (url.includes('/lifting/result/')) { pending++; lastAt = Date.now(); }
});
const done = (req) => { if (req.url().includes('/lifting/result/')) { pending = Math.max(0, pending - 1); lastAt = Date.now(); } };
page.on('requestfinished', done);
page.on('requestfailed', (req) => { done(req); bad.push({ phase, url: req.url().slice(0, 160), failure: req.failure()?.errorText }); });
page.on('response', (res) => { if (res.status() >= 400) bad.push({ phase, url: res.url().slice(0, 160), status: res.status() }); });
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push({ phase, text: m.text().slice(0, 300) }); });
page.on('pageerror', (e) => pageErrors.push({ phase, message: String(e?.message || e) }));

const settle = async (quiet = 2000, max = 60000) => {
  const t0 = Date.now();
  await page.waitForLoadState('networkidle', { timeout: max }).catch(() => {});
  while (Date.now() - t0 < max) {
    if (pending === 0 && Date.now() - lastAt > quiet) return Date.now() - t0;
    await page.waitForTimeout(250);
  }
  return -1;
};
const resultIds = (from) => requests.slice(from).filter((r) => r.url.includes('/lifting/result/')).map((r) => r.url.split('/lifting/result/')[1].split(/[?#]/)[0]);
const shot = async (name) => { const p = `${DIR}/proof/refute-${name}.png`; await page.screenshot({ path: p }); return p; };

// Visible rect of an element: its rect clipped by every scroll/overflow ancestor and the viewport. No horizontal scrolling is done.
const visInfo = async (selector, vScroll = true) => {
  if (vScroll) {
    const scrolled = await page.evaluate((selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r0 = el.getBoundingClientRect();
      window.scrollTo({ top: window.scrollY + r0.top + r0.height / 2 - window.innerHeight / 2, behavior: 'instant' });
      return getComputedStyle(document.documentElement).scrollBehavior;
    }, selector);
    if (scrolled) {
      let last = null;
      for (let i = 0; i < 20; i++) {
        await page.waitForTimeout(150);
        const y = await page.evaluate(() => window.scrollY);
        if (y === last) break;
        last = y;
      }
    }
  }
  return visMeasure(selector);
};
const visMeasure = (selector) => page.evaluate(({ selector }) => {
  const el = document.querySelector(selector);
  if (!el) return { found: false };
  const r = el.getBoundingClientRect();
  let v = { l: Math.max(0, r.left), t: Math.max(0, r.top), r: Math.min(window.innerWidth, r.right), b: Math.min(window.innerHeight, r.bottom) };
  const clips = [];
  for (let p = el.parentElement; p; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
      const pr = p.getBoundingClientRect();
      const cl = pr.left + p.clientLeft; const ct = pr.top + p.clientTop;
      if (cs.overflowX !== 'visible') { v.l = Math.max(v.l, cl); v.r = Math.min(v.r, cl + p.clientWidth); clips.push({ tag: p.tagName, cls: String(p.className).slice(0, 60), l: Math.round(cl), r: Math.round(cl + p.clientWidth), scrollLeft: p.scrollLeft, scrollWidth: p.scrollWidth, clientWidth: p.clientWidth }); }
      if (cs.overflowY !== 'visible' && p !== document.documentElement && p !== document.body) { v.t = Math.max(v.t, ct); v.b = Math.min(v.b, ct + p.clientHeight); }
    }
  }
  const rect = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) };
  const visW = Math.max(0, v.r - v.l); const visH = Math.max(0, v.b - v.t);
  const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
  const atCentre = document.elementFromPoint(cx, cy);
  const centreInside = cx >= v.l && cx <= v.r && cy >= v.t && cy <= v.b;
  return {
    found: true, rect, visW: Math.round(visW), visH: Math.round(visH), visFrac: +(visW * visH / Math.max(1, r.width * r.height)).toFixed(2),
    centreVisible: centreInside, centreHitsSelf: !!atCentre && (el === atCentre || el.contains(atCentre)),
    centreHit: atCentre ? `${atCentre.tagName}.${String(atCentre.className).slice(0, 40)}` : null,
    tapPoint: visW > 0 && visH > 0 ? { x: v.l + visW / 2, y: v.t + visH / 2 } : null, clips,
  };
}, { selector });

let taps = 0;
const tapLog = [];
const visTap = async (selector, label) => {
  const info = await visInfo(selector);
  if (!info.found || !info.tapPoint) { tapLog.push({ phase, label, tapped: false, info }); return { tapped: false, info }; }
  await page.mouse.click(info.tapPoint.x, info.tapPoint.y);
  taps++;
  tapLog.push({ phase, n: taps, label, at: info.tapPoint, visFrac: info.visFrac });
  return { tapped: true, info };
};

const tagChip = async (name, mark) => page.evaluate(({ name, mark }) => {
  const btns = [...document.querySelectorAll('button[aria-expanded]')].filter((b) => /weeks/i.test(b.textContent || ''));
  const podium = btns.filter((b) => (b.textContent || '').includes(name));
  let el = podium[0]; let kind = 'podium chip';
  if (!el) {
    const rows = [...document.querySelectorAll('[data-testid="leaderboard-row"], [data-testid="you-row"]')].filter((r) => (r.textContent || '').includes(name));
    el = rows[0]?.querySelector('button[aria-expanded]'); kind = 'row Weeks pill';
  }
  if (!el) return null;
  el.setAttribute('data-refute', mark);
  const cs = getComputedStyle(el);
  return { kind, text: el.textContent.replace(/\s+/g, ' ').trim(), expanded: el.getAttribute('aria-expanded'), bg: cs.backgroundColor, color: cs.color, border: cs.borderColor };
}, { name, mark });

const readPanel = async (n) => {
  const check = page.locator(`[data-testid="week-check-${n}"]`);
  const t0 = Date.now();
  const states = [];
  let state = await check.getAttribute('data-state').catch(() => null);
  states.push(state);
  while ((state === 'loading' || (state == null && Date.now() - t0 < 6000)) && Date.now() - t0 < 45000) {
    await page.waitForTimeout(400);
    state = await check.getAttribute('data-state').catch(() => null);
    if (states[states.length - 1] !== state) states.push(state);
  }
  await page.waitForTimeout(2500);
  state = await check.getAttribute('data-state').catch(() => null);
  if (states[states.length - 1] !== state) states.push(state);
  const checkText = ((await check.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const rows = await page.locator(`#week-uploads-${n} [data-testid^="week-upload-"]`).evaluateAll((els) => els.map((e) => {
    const r = e.getBoundingClientRect();
    return { testid: e.getAttribute('data-testid'), tag: e.tagName, href: e.getAttribute('href'), status: e.getAttribute('data-status'), link: e.getAttribute('data-link'), h: Math.round(r.height), right: Math.round(r.right), text: e.innerText.replace(/\s+/g, ' ').trim() };
  }));
  return { visible: await page.locator(`#week-uploads-${n}`).isVisible().catch(() => false), states, state, checkText, rows, waitedMs: Date.now() - t0 };
};

const comparePanel = (panel, t, user) => {
  const hrefIds = panel.rows.filter((r) => r.tag === 'A').map((r) => (r.href || '').split('/video/')[1]);
  const wrongHref = panel.rows.filter((r) => r.tag === 'A' && !new RegExp(`^/challenges/${CID}/participants/${user}/video/[0-9a-f-]{36}$`).test(r.href || ''));
  const rowIds = panel.rows.map((r) => (r.href || '').split('/video/')[1] || (r.testid || '').replace('week-upload-', ''));
  return {
    rows: panel.rows.length, links: hrefIds.length, nonLinks: panel.rows.length - hrefIds.length, myShown: t.shown,
    linkIdsNotInMyWeek: hrefIds.filter((i) => !t.ids.includes(i)), myWeekIdsWithoutRow: t.ids.filter((i) => !rowIds.includes(i) && !panel.rows.some((r) => (r.testid || '').includes(i))),
    wrongHref: wrongHref.length, pageNumber: (panel.checkText.match(/[\d.]+/g) || []).map(Number), mySum: t.sum, board: t.board,
  };
};

const visit = async (label, query = '') => {
  phase = label; taps = 0;
  await page.goto(`${FE}/challenges/${CID}${query}`, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  return settle();
};
const run = async (name, fn) => { const t0 = Date.now(); try { out.phases[name] = await fn(); } catch (e) { out.phases[name] = { error: String(e?.stack || e).slice(0, 800) }; await shot(`error-${name}`).catch(() => {}); } out.phases[name].ms = Date.now() - t0; out.tapLog = tapLog; out.nonGet = nonGet; fs.writeFileSync(`${DIR}/proof/refute-browser-result.json`, JSON.stringify(out, null, 1)); };

const otherName = nameOf(OTHER);
const viewerName = nameOf(VIEWER);

await run('canary', async () => {
  phase = 'canary';
  await page.goto(`${FE}/robots.txt`, { waitUntil: 'load' }).catch(() => {});
  const post = await page.evaluate(async (u) => { try { return (await fetch(u, { method: 'POST', body: '{}' })).status; } catch (e) { return String(e); } }, `${BE}/__refute_canary_never_sent`);
  const beacon = await page.evaluate((u) => navigator.sendBeacon(u, 'x'), `${BE}/__refute_beacon_never_sent`);
  await page.waitForTimeout(500);
  const rec = nonGet.filter((r) => r.phase === 'canary').map((r) => `${r.method} ${r.url.split('/').pop()}`);
  nonGet.length = 0;
  return { post, beacon, recorded: rec };
});

await run('load', async () => {
  const from = requests.length;
  const settledMs = await visit('load');
  const ids = resultIds(from);
  const viewerIds = pre.lifts.lifts.filter((a) => a.participant_id === VIEWER).map((a) => a.id);
  const owners = {};
  for (const i of ids) owners[owner[i] || 'unknown'] = (owners[owner[i] || 'unknown'] || 0) + 1;
  return {
    settledMs, inner: await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]),
    serviceWorkers: await page.evaluate(async () => (navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 'no api')),
    userId: await page.evaluate(() => localStorage.getItem('userId')),
    resultRequests: ids.length, unique: new Set(ids).size, owners, viewerAttempts: viewerIds.length,
    viewerWithVideoOrDeleted: pre.lifts.lifts.filter((a) => a.participant_id === VIEWER && (a.video_url || a.video_deleted)).length,
    viewerNotRequested: viewerIds.filter((i) => !ids.includes(i)),
    footer: (await page.locator('body').innerText()).match(/v20\d\d-\d\d-\d\d \d\d:\d\d UTC/)?.[0] ?? null,
    shot: await shot('01-load'),
  };
});

let t6 = null; let t5 = null;
await run('otherWeek6', async () => {
  phase = 'other-open'; taps = 0;
  const chipBefore = await tagChip(otherName, 'chip-other');
  const from = requests.length;
  const lbFrom = requests.filter((r) => r.url.endsWith('/leaderboard')).length;
  const t = await visTap('[data-refute="chip-other"]', `chip ${otherName}`);
  await page.waitForTimeout(600);
  const chipAfter = await tagChip(otherName, 'chip-other');
  const autoOpen = await page.locator('[data-testid="week-toggle-6"]').getAttribute('aria-expanded').catch(() => null);
  // geometry BEFORE any locator click or horizontal scroll
  const geom = {};
  for (const n of [1, 2, 3, 4, 5, 6]) geom[`toggle-${n}`] = await visInfo(`[data-testid="week-toggle-${n}"]`, false);
  geom.rows = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="week-row-"]')].map((r) => ({ id: r.getAttribute('data-testid'), h: Math.round(r.getBoundingClientRect().height) })));
  geom.table = await visInfo('table[data-testid="week-table"]', false);
  geom.bonus6 = await page.evaluate(() => { const e = document.querySelector('[data-testid="week-bonus-6"]'); if (!e) return null; const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), text: e.innerText.replace(/\s+/g, ' ') }; });
  await visInfo('[data-testid="week-row-6"]', true);
  const tableShot = await shot('02-week-table-no-hscroll');
  const panel = await readPanel(6);
  await settle(2000, 30000);
  const ids = resultIds(from);
  t6 = await truth(pre.lifts, pre.board, OTHER, 6);
  const arrow = await page.evaluate(() => { const row = document.querySelector('#week-uploads-6 a[data-testid^="week-upload-"]'); if (!row) return null; const svgs = [...row.querySelectorAll('svg')]; const last = svgs[svgs.length - 1]; const rr = row.getBoundingClientRect(); const lr = last?.getBoundingClientRect(); const wrap = document.querySelector('table[data-testid="week-table"]').parentElement.getBoundingClientRect(); return { rowRight: Math.round(rr.right), lastIconRight: lr ? Math.round(lr.right) : null, lastIconLeft: lr ? Math.round(lr.left) : null, wrapRight: Math.round(wrap.left + document.querySelector('table[data-testid="week-table"]').parentElement.clientWidth) }; });
  await visInfo('#week-uploads-6', true);
  return {
    otherName, chipBefore, chipAfter, tapped: t.tapped, chipVis: t.info.visFrac, autoOpen, tapsToList: taps, geom, arrow, tableShot,
    panel, compare: comparePanel(panel, t6, OTHER),
    requested: ids.length, requestedUnique: new Set(ids).size, requestedOutsideWeek: ids.filter((i) => !t6.ids.includes(i)), weekNotRequested: t6.ids.filter((i) => !ids.includes(i)),
    requestedOwners: [...new Set(ids.map((i) => owner[i] || 'unknown'))],
    leaderboardRefetches: requests.filter((r) => r.url.endsWith('/leaderboard')).length - lbFrom,
    truth: t6, panelShot: await shot('03-other-week6-panel'),
  };
});

await run('otherWeek5', async () => {
  phase = 'other-week5';
  const from = requests.length;
  // a user cannot see the chevron if it is clipped: tap the visible part of the row itself
  const toggle = await visInfo('[data-testid="week-toggle-5"]', true);
  const rowTap = await visTap('[data-testid="week-row-5"] td:first-child', 'week-row-5 (first cell, visible)');
  await page.waitForTimeout(600);
  const open5 = await page.locator('[data-testid="week-toggle-5"]').getAttribute('aria-expanded').catch(() => null);
  const open6 = await page.locator('[data-testid="week-toggle-6"]').getAttribute('aria-expanded').catch(() => null);
  const panel = await readPanel(5);
  await settle(2000, 30000);
  const ids = resultIds(from);
  t5 = await truth(pre.lifts, pre.board, OTHER, 5);
  const res = {
    toggleVisibleBeforeTap: { visFrac: toggle.visFrac, centreVisible: toggle.centreVisible, rect: toggle.rect, clips: toggle.clips }, rowTapped: rowTap.tapped, open5, open6, tapsSoFar: taps,
    panel, compare: comparePanel(panel, t5, OTHER),
    requested: ids.length, requestedOutsideWeek: ids.filter((i) => !t5.ids.includes(i)), weekNotRequested: t5.ids.filter((i) => !ids.includes(i)),
    truth: t5, shot: await shot('04-other-week5-panel'),
  };
  // follow one past-week video by tapping the visible part of the row
  const first = panel.rows.find((r) => r.tag === 'A');
  if (first) {
    await page.evaluate((h) => document.querySelector(`#week-uploads-5 a[href="${h}"]`)?.setAttribute('data-refute', 'vid'), first.href);
    phase = 'video';
    const vt = await visTap('[data-refute="vid"]', `video row ${first.href.slice(-36)}`);
    await page.waitForURL((u) => u.pathname === first.href, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(2500);
    await settle(1500, 20000);
    res.video = {
      href: first.href, tapped: vt.tapped, url: page.url(), urlMatches: new URL(page.url()).pathname === first.href, tapsToPastVideo: taps,
      text: (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 500),
      videos: await page.locator('video').evaluateAll((vs) => vs.map((v) => ({ src: v.currentSrc || v.src || v.querySelector('source')?.src || '', error: v.error?.code ?? null, readyState: v.readyState, networkState: v.networkState, h264: v.canPlayType('video/mp4; codecs="avc1.42E01E"') }))),
      shot: await shot('05-video'),
    };
  }
  return res;
});

await run('mutationDiffers', async () => {
  // can the check line fail? alter one of the other athlete's week-6 pushup results in flight (+10 reps), locally only
  const target = t6?.per.find((p) => p.type === 'Pushup' && p.lifts != null);
  if (!target) return { skipped: 'no pushup in week 6' };
  let altered = 0;
  const handler = async (route) => {
    const resp = await route.fetch();
    const json = await resp.json();
    json.report.total_reps = Number(json.report.total_reps) + 10;
    altered++;
    return route.fulfill({ response: resp, json });
  };
  const match = (u) => u.href.includes(`/lifting/result/${target.id}`);
  await page.route(match, handler);
  await visit('mutation');
  await tagChip(otherName, 'chip-other');
  const lbFrom = requests.filter((r) => r.url.endsWith('/leaderboard')).length;
  await visTap('[data-refute="chip-other"]', `chip ${otherName}`);
  await page.waitForTimeout(600);
  const panel = await readPanel(6);
  await page.waitForTimeout(2500);
  const finalState = await page.locator('[data-testid="week-check-6"]').getAttribute('data-state');
  const finalText = (await page.locator('[data-testid="week-check-6"]').innerText()).replace(/\s+/g, ' ').trim();
  const row = panel.rows.find((r) => (r.href || '').endsWith(target.id));
  await visInfo('[data-testid="week-check-6"]', true);
  const s = await shot('06-mutation-differs');
  await page.unroute(match, handler);
  return { target: target.id, originalLifts: target.lifts, altered, states: panel.states, finalState, finalText, rowText: row?.text, leaderboardRefetches: requests.filter((r) => r.url.endsWith('/leaderboard')).length - lbFrom, expected: { sum: t6.sum + 10, board: t6.board }, shot: s };
});

await run('mutationUnknown', async () => {
  const target = t6?.per.find((p) => p.type === 'Plank' && p.lifts != null);
  if (!target) return { skipped: 'no plank' };
  const match = (u) => u.href.includes(`/lifting/result/${target.id}`);
  const handler = (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"refuter local 500"}' });
  await page.route(match, handler);
  await visit('mutation-unknown');
  await tagChip(otherName, 'chip-other');
  await visTap('[data-refute="chip-other"]', `chip ${otherName}`);
  await page.waitForTimeout(600);
  const panel = await readPanel(6);
  const retry = await visInfo('[data-testid="week-retry-6"]', true);
  const s = await shot('07-mutation-unknown');
  await page.unroute(match, handler);
  let afterRetry = null;
  if (retry.found) {
    const from = requests.length;
    await visTap('[data-testid="week-retry-6"]', 'Try again');
    await page.waitForTimeout(800);
    const p2 = await readPanel(6);
    afterRetry = { state: p2.state, text: p2.checkText, reRequested: resultIds(from) };
  }
  return { target: target.id, state: panel.state, states: panel.states, text: panel.checkText, retry: retry.found ? { rect: retry.rect } : null, afterRetry, shot: s };
});

await run('own', async () => {
  await visit('own');
  const chip = await tagChip(viewerName, 'chip-own');
  const from = requests.length;
  await visTap('[data-refute="chip-own"]', `chip ${viewerName}`);
  await page.waitForTimeout(600);
  const open6 = await page.locator('[data-testid="week-toggle-6"]').getAttribute('aria-expanded').catch(() => null);
  const toggle = await visInfo('[data-testid="week-toggle-5"]', true);
  await visTap('[data-testid="week-row-5"] td:first-child', 'week-row-5 (first cell, visible)');
  await page.waitForTimeout(600);
  const panel = await readPanel(5);
  await settle(2000, 30000);
  const t = await truth(pre.lifts, pre.board, VIEWER, 5);
  const deletedIds = pre.lifts.lifts.filter((a) => a.participant_id === VIEWER && inWeek(a, 5) && a.video_deleted).map((a) => a.id);
  await visInfo('#week-uploads-5', true);
  return {
    chip, open6AfterChip: open6, toggle5Vis: toggle.visFrac, taps,
    open5: await page.locator('[data-testid="week-toggle-5"]').getAttribute('aria-expanded').catch(() => null),
    open6After: await page.locator('[data-testid="week-toggle-6"]').getAttribute('aria-expanded').catch(() => null),
    panelState: panel.state, checkText: panel.checkText, compare: comparePanel(panel, t, VIEWER),
    divRows: panel.rows.filter((r) => r.tag !== 'A').map((r) => ({ tag: r.tag, link: r.link, text: r.text.slice(0, 60) })).slice(0, 12),
    myDeleted: deletedIds.length, newResultRequests: resultIds(from).length, truth: { sum: t.sum, board: t.board, shown: t.shown }, shot: await shot('08-own-week5'),
  };
});

await run('rowPill', async () => {
  // a non-podium athlete's Weeks pill (prover did not cover it)
  await visit('row-pill');
  const target = pre.board.rows.map((r) => r.name).find((n) => ![otherName, viewerName].includes(n) && n && n !== 'amanda');
  const chip = await tagChip(target, 'chip-row');
  if (!chip) return { target, found: false };
  const t = await visTap('[data-refute="chip-row"]', `pill ${target}`);
  await page.waitForTimeout(800);
  const tables = await page.locator('[data-testid="week-table"]').count();
  const row = pre.board.rows.find((r) => r.name === target);
  const open = await page.evaluate(() => [...document.querySelectorAll('[data-testid^="week-toggle-"]')].map((b) => [b.getAttribute('data-testid'), b.getAttribute('aria-expanded')]));
  const p = await readPanel(6);
  const tr = await truth(pre.lifts, pre.board, row.user_id, 6);
  await visInfo('[data-testid="week-row-6"]', true);
  return { target, userId: row.user_id, chip, tapped: t.tapped, pillRect: t.info.rect, tables, open, state: p.state, checkText: p.checkText, compare: comparePanel(p, tr, row.user_id), shot: await shot('09-row-pill') };
});

await run('cta', async () => {
  await visit('cta');
  const counts = () => page.evaluate(() => {
    const c = (s) => document.querySelectorAll(s).length;
    return { recorder: c('[data-testid="in-app-recorder"]'), moreOptions: c('[data-testid="upload-more-options"], [data-testid="header-upload-more-options"]'), recordInApp: c('[data-testid="record-in-app"]'), canarySticky: c('[data-testid="mobile-upload-cta"]'), canaryPodium: c('[data-testid="podium"]'), form: c('form #challenge-video-camera'), buttonsSayingRecord: [...document.querySelectorAll('button')].filter((b) => /record now/i.test(b.textContent || '')).length };
  });
  const before = await counts();
  const btn = await page.evaluate(() => { const b = document.querySelector('[data-testid="mobile-upload-cta"] button'); if (!b) return null; b.setAttribute('data-refute', 'cta'); return { text: b.textContent.trim(), mode: b.getAttribute('data-mode'), testid: b.getAttribute('data-testid') }; });
  const t = await visTap('[data-refute="cta"]', 'sticky CTA');
  await page.waitForTimeout(1200);
  const after = await counts();
  const form = await page.evaluate(() => { const i = document.getElementById('challenge-video-camera'); const l = document.querySelector('label[for="challenge-video-camera"]'); return { capture: i?.getAttribute('capture') ?? null, accept: i?.getAttribute('accept') ?? null, type: i?.type ?? null, label: l?.textContent?.trim() ?? null, heading: [...document.querySelectorAll('h1,h2,h3')].map((h) => h.textContent.trim()).filter((x) => /upload/i.test(x)) }; });
  const s1 = await shot('10-cta-form');
  await visit('record1', '?record=1');
  await page.waitForTimeout(800);
  const rec = { url: page.url(), ...(await counts()) };
  const s2 = await shot('11-record1');
  return { before, btn, tapped: t.tapped, taps, after, form, record1: rec, shots: [s1, s2] };
});

await run('homeLift', async () => {
  phase = 'home';
  await page.goto(`${FE}/`, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await settle(1500, 30000);
  const home = await page.evaluate((cid) => ({
    todo: document.querySelectorAll('section[aria-label="To-do"]').length,
    clubLinks: [...document.querySelectorAll(`a[href*="${cid}"]`)].map((a) => ({ href: a.getAttribute('href'), testid: a.getAttribute('data-testid'), text: a.innerText.replace(/\s+/g, ' ').trim().slice(0, 80) })),
    homeClubIds: document.querySelectorAll('[data-testid^="home-club-"]').length,
    record1Links: document.querySelectorAll('a[href*="record=1"]').length,
    streakCards: document.querySelectorAll('[data-testid="streak-card"]').length,
    allLinks: document.querySelectorAll('a').length,
  }), CID);
  const s1 = await shot('12-home');
  phase = 'lift';
  await page.goto(`${FE}/lift`, { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await settle(1500, 30000);
  const lift = await page.evaluate((cid) => ({
    clubLinks: [...document.querySelectorAll(`a[href*="${cid}"]`)].map((a) => ({ href: a.getAttribute('href'), testid: a.getAttribute('data-testid'), text: a.innerText.replace(/\s+/g, ' ').trim().slice(0, 80) })),
    liftClubRecord: document.querySelectorAll('[data-testid="lift-club-record"]').length,
    record1Links: document.querySelectorAll('a[href*="record=1"]').length, allLinks: document.querySelectorAll('a').length,
  }), CID);
  return { home, lift, shots: [s1, await shot('13-lift')] };
});

await browser.close();
const post = { lifts: await getJSON(`${BE}/competitions/${CID}/lifts`), board: await getJSON(`${BE}/competitions/${CID}/leaderboard`) };
const before = JSON.parse(fs.readFileSync(`${DIR}/lifts-before.json`, 'utf8')).lifts;
const beforeIds = new Set(before.map((a) => a.id));
const postIds = new Set(post.lifts.lifts.map((a) => a.id));
out.writeCheck = {
  before: before.length, pre: pre.lifts.lifts.length, post: post.lifts.lifts.length,
  newSinceGate: post.lifts.lifts.filter((a) => !beforeIds.has(a.id)).map((a) => ({ id: a.id, participant: a.participant_id, created_at: a.created_at, type: a.lift_type, status: a.status })),
  goneSinceGate: before.filter((a) => !postIds.has(a.id)).map((a) => a.id),
  newDuringMyRun: post.lifts.lifts.filter((a) => !pre.lifts.lifts.some((b) => b.id === a.id)).map((a) => a.id),
  boardPreVsPost: JSON.stringify(pre.board.rows.map((r) => [r.user_id, (r.weeks || []).map((w) => w.lifts)])) === JSON.stringify(post.board.rows.map((r) => [r.user_id, (r.weeks || []).map((w) => w.lifts)])),
  statusChanged: before.filter((a) => { const b = post.lifts.lifts.find((x) => x.id === a.id); return b && (b.status !== a.status || b.lift_type !== a.lift_type || b.video_deleted !== a.video_deleted); }).map((a) => a.id),
};
out.tapLog = tapLog;
out.nonGet = nonGet;
out.consoleErrors = consoleErrors;
out.pageErrors = pageErrors;
out.bad = bad;
out.requestTotals = { all: requests.length, byMethod: requests.reduce((m, r) => ((m[r.method] = (m[r.method] || 0) + 1), m), {}), nonGetHosts: nonGet.map((r) => `${r.phase} ${r.method} ${r.url}`) };
out.finishedAt = new Date().toISOString();
fs.writeFileSync(`${DIR}/proof/refute-browser-result.json`, JSON.stringify(out, null, 1));
console.log(JSON.stringify({ phases: Object.fromEntries(Object.entries(out.phases).map(([k, v]) => [k, v.error ? `ERROR ${v.error.slice(0, 200)}` : 'ok'])), nonGet: nonGet.length, consoleErrors: consoleErrors.length, pageErrors: pageErrors.length, bad: bad.length }));

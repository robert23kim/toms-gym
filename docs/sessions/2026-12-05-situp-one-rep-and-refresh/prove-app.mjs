// Prover for the "analysing forever" fix, against prod as Tom's viewer at 390x844.
// Every non-GET is fulfilled locally; GET fakes are built from the real prod body.
// Run from /Users/toka/code/toms_gym/frontend: node ../docs/sessions/2026-12-05-situp-one-rep-and-refresh/prove-app.mjs [a1|a2|a3|a4|a5]
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire('/Users/toka/code/toms_gym/frontend/package.json');
const { chromium } = require('playwright');
const D = '/Users/toka/code/toms_gym/docs/sessions/2026-12-05-situp-one-rep-and-refresh';
const F = 'https://my-frontend-quyiiugyoq-ue.a.run.app';
const B = 'https://my-python-backend-quyiiugyoq-ue.a.run.app';
const TOM = '7844e26d-e65c-4e9e-a4f6-9678041e61b4';
const CLUB = '32ca7bad-a970-4a09-acec-02b768793063';
const only = process.argv.slice(2);
const want = (k) => only.length === 0 || only.includes(k);
const CORS = { 'access-control-allow-origin': F, 'access-control-allow-credentials': 'true', 'content-type': 'application/json' };
const out = { startedAt: new Date().toISOString(), checks: [], sessions: {}, allNonGet: [] };
const check = (label, ok, detail = '') => { out.checks.push({ label, ok, detail }); console.log(ok ? 'PASS' : 'FAIL', label, typeof detail === 'string' ? detail : JSON.stringify(detail)); };
const isoAgo = (ms) => new Date(Date.now() - ms).toISOString();
const resultId = (u) => (u.match(/\/lifting\/result\/([0-9a-f-]{36})/) || [])[1];
const b = await chromium.launch({ headless: true });

async function session(name, { onGet, onWrite } = {}) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript((id) => { try { localStorage.setItem('userId', id); } catch (e) {} }, TOM);
  await ctx.addInitScript(() => {
    window.__rf = { now: 0, max: 0, n: 0, log: [] };
    const isR = (u) => /\/lifting\/result\/[0-9a-f-]{36}/.test(String(u));
    const open = XMLHttpRequest.prototype.open;
    const send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (m, u, ...rest) { this.__r = m === 'GET' && isR(u); this.__u = String(u).split('/').pop().slice(0, 8); if (this.__r && !this.__l) { this.__l = true; this.addEventListener('loadend', () => { if (this.__sent) { this.__sent = false; window.__rf.now--; window.__rf.log.push(['e', this.__u, Math.round(performance.now()), window.__rf.now]); } }); } return open.call(this, m, u, ...rest); };
    XMLHttpRequest.prototype.send = function (...a) {
      if (this.__r) { const rf = window.__rf; rf.n++; rf.now++; rf.max = Math.max(rf.max, rf.now); const id = this.__u; this.__sent = true; rf.log.push(['s', id, Math.round(performance.now()), rf.now]); }
      return send.apply(this, a);
    };
  });
  const page = await ctx.newPage();
  await page.unrouteAll();
  const s = { name, writes: [], ctxNonGet: [], results: [], inflight: 0, maxInflight: 0, reqFailed: [], errors: [], lifts: null };
  ctx.on('request', (r) => { if (!['GET', 'HEAD'].includes(r.method())) s.ctxNonGet.push(`${r.method()} ${r.url()}`); });
  await page.route(() => true, async (route) => {
    const req = route.request();
    const m = req.method();
    const u = req.url();
    if (m === 'OPTIONS') return route.continue();
    if (m !== 'GET' && m !== 'HEAD') {
      const reply = onWrite ? await onWrite(m, u) : null;
      const r = reply || { status: 204, headers: CORS, body: '' };
      s.writes.push({ m, u, answeredLocally: r.status });
      return route.fulfill(r);
    }
    if (onGet) { const handled = await onGet(route, u, s); if (handled) return; }
    return route.continue();
  });
  page.on('request', (r) => { if (r.method() === 'GET' && resultId(r.url())) { s.inflight++; s.maxInflight = Math.max(s.maxInflight, s.inflight); } });
  const done = (r) => { if (r.method() === 'GET' && resultId(r.url())) s.inflight--; };
  page.on('requestfinished', done);
  page.on('requestfailed', (r) => { done(r); if (resultId(r.url())) s.reqFailed.push(`${r.url()} ${r.failure()?.errorText}`); });
  page.on('response', async (r) => {
    const u = r.url();
    if (r.request().method() !== 'GET') return;
    const id = resultId(u);
    if (id) {
      let ps = null;
      try { ps = (await r.json()).processing_status ?? null; } catch (e) {}
      s.results.push({ id, status: r.status(), ps, t: Date.now() });
    } else if (u.endsWith(`/competitions/${CLUB}/lifts`)) {
      try { s.lifts = (await r.json()).lifts; } catch (e) {}
    }
  });
  page.on('pageerror', (e) => s.errors.push(String(e).slice(0, 200)));
  const go = async (path) => {
    await page.goto(`${F}${path}`, { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    s.results.length = 0; s.reqFailed.length = 0; s.maxInflight = 0; s.inflight = 0;
    await page.goto(`${F}${path}`, { waitUntil: 'load' });
  };
  out.sessions[name] = s;
  return { ctx, page, s, go };
}

async function openUploads(page) {
  const t = page.locator('[data-testid="consistency-uploads-toggle"]');
  await t.waitFor({ timeout: 45000 });
  if ((await t.getAttribute('aria-expanded')) !== 'true') await t.click();
  await page.locator('[data-testid="consistency-uploads"]').waitFor({ timeout: 10000 });
}
const rowsOf = (page) => page.$$eval('[data-testid^="consistency-upload-"][data-status]', (els) => els.map((e) => {
  const id = e.getAttribute('data-testid').replace('consistency-upload-', '');
  const a = document.querySelector(`[data-testid="consistency-upload-action-${id}"]`);
  return { id, status: e.getAttribute('data-status'), text: e.innerText.replace(/\n/g, ' | '), action: a ? a.innerText.trim() : null };
}));
async function settle(page, ms = 90000) {
  await page.waitForFunction(() => {
    const r = [...document.querySelectorAll('[data-testid^="consistency-upload-"][data-status]')];
    return r.length > 0 && r.every((e) => e.getAttribute('data-status') !== 'loading');
  }, null, { timeout: ms, polling: 250 });
}
const extras = async (page) => ({
  pending: await page.locator('[data-testid="consistency-pending"]').allInnerTexts(),
  processingBanner: await page.locator('[data-testid="processing-banner"]').allInnerTexts(),
  stuckBanner: await page.locator('[data-testid="stuck-banner"]').allInnerTexts(),
  refreshLabel: (await page.locator('[data-testid="consistency-uploads-refresh"]').allInnerTexts())[0] ?? null,
});
const shot = async (page, file) => {
  await page.locator('[data-testid="consistency-uploads"]').scrollIntoViewIfNeeded().catch(() => {});
  await page.screenshot({ path: `${D}/${file}`, fullPage: false });
};
async function finish(name, ctx, s) {
  const ctxOnlyBlocked = s.ctxNonGet.filter((x) => !x.startsWith('OPTIONS'));
  check(`${name}: every non-GET was answered locally (route saw ${s.writes.length}, context saw ${ctxOnlyBlocked.length} non-OPTIONS)`, ctxOnlyBlocked.length === s.writes.length, s.writes.map((w) => `${w.m} ${w.u.replace(B, '')} -> local ${w.answeredLocally}`).join(' | '));
  out.allNonGet.push(...s.writes.map((w) => ({ session: name, ...w })));
  await ctx.close();
}
const tomAttemptsIn = (lifts) => (lifts || []).filter((l) => l.participant_id === TOM && (l.video_url || l.video_deleted)).length;
const statusCounts = (rs) => rs.reduce((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), {});
const save = () => fs.writeFileSync(`${D}/prove-app${only.length ? '-' + only.join('-') : ''}.json`, JSON.stringify(out, (k, v) => (k === 'lifts' ? (v ? `${v.length} lifts` : v) : v), 2));

// A1: real data, three loads
if (want('a1')) for (const n of [1, 2, 3]) {
  const { ctx, page, s, go } = await session(`a1-load${n}`);
  await go(`/challenges/${CLUB}`);
  await openUploads(page);
  await settle(page);
  await page.waitForTimeout(1500);
  const rows = await rowsOf(page);
  const lastPs = {};
  for (const r of s.results) if (r.status === 200) lastPs[r.id] = r.ps;
  const failedIds = [...new Set(s.results.filter((r) => r.status >= 400).map((r) => r.id))];
  const wrongAnalysing = rows.filter((r) => r.status === 'analysing' && lastPs[r.id] === 'completed');
  const anyAnalysing = rows.filter((r) => r.status === 'analysing');
  const ex = await extras(page);
  const xhr = await page.evaluate(() => window.__rf);
  s.summary = { xhr, rows, resultGets: s.results.length, byStatus: statusCounts(s.results), failedIds, failedRows: rows.filter((r) => failedIds.includes(r.id)), reqFailed: s.reqFailed, maxInflight: s.maxInflight, tomAttempts: tomAttemptsIn(s.lifts), clubLifts: s.lifts?.length ?? null, serverPs: lastPs, ...ex };
  check(`A1 load ${n}: zero rows worded analysing for server-completed attempts`, wrongAnalysing.length === 0 && rows.length > 0, `rows=${rows.length} analysingRows=${anyAnalysing.length} statuses=${JSON.stringify(statusCounts(rows))}`);
  check(`A1 load ${n}: result GETs only for Tom's attempts, max in flight <= 4 (in-page XHR count)`, s.results.length > 0 && new Set(s.results.map((r) => r.id)).size <= s.summary.tomAttempts && xhr.max <= 4 && xhr.n > 0, `xhrMax=${xhr.max} xhrN=${xhr.n} gets=${s.results.length} unique=${new Set(s.results.map((r) => r.id)).size} tomAttempts=${s.summary.tomAttempts} clubLifts=${s.summary.clubLifts} byStatus=${JSON.stringify(s.summary.byStatus)} maxInflight=${s.maxInflight} reqFailed=${s.reqFailed.length}`);
  if (n === 3) {
    await page.locator('[data-testid="consistency-uploads-refresh"]').click();
    await page.waitForFunction(() => /Updated|Couldn't/.test(document.querySelector('[data-testid="consistency-uploads-refresh"]')?.textContent || ''), null, { timeout: 60000 });
    s.summary.afterRefreshLabel = (await extras(page)).refreshLabel;
    check('A1 load 3: Refresh on real data ends in Updated', /Updated/.test(s.summary.afterRefreshLabel), s.summary.afterRefreshLabel);
  }
  await shot(page, `prove-a1-load${n}.png`);
  check(`A1 load ${n}: no page errors`, s.errors.length === 0, s.errors.join(' | '));
  await finish(`a1-load${n}`, ctx, s);
  save();
}

// A2: every result GET 500s until the flag flips; then Refresh fills the rows
if (want('a2')) {
  let fail = true;
  const { ctx, page, s, go } = await session('a2', {
    onGet: async (route, u) => {
      if (fail && resultId(u)) { await route.fulfill({ status: 500, headers: CORS, body: '{"error":"prover fake 500"}' }); return true; }
      return false;
    },
  });
  await go(`/challenges/${CLUB}`);
  await openUploads(page);
  await settle(page, 120000);
  await page.waitForTimeout(1000);
  const before = await rowsOf(page);
  s.before = before; s.beforeGets = statusCounts(s.results);
  check('A2: with every result GET 500, all rows read couldn\'t load + Retry, none analysing', before.length > 0 && before.every((r) => r.status === 'error' && /couldn't load/.test(r.text) && r.action === 'Retry'), JSON.stringify(statusCounts(before)) + ` gets=${JSON.stringify(s.beforeGets)}`);
  await shot(page, 'prove-a2-failed.png');
  fail = false;
  await page.waitForTimeout(3000);
  const stillBefore = await rowsOf(page);
  check('A2: 3 s after the fake is lifted, rows still read couldn\'t load (no background fill)', stillBefore.every((r) => r.status === 'error'), JSON.stringify(statusCounts(stillBefore)));
  const n0 = s.results.length;
  await page.locator('[data-testid="consistency-uploads-refresh"]').click();
  await page.waitForFunction(() => /Updated|Couldn't/.test(document.querySelector('[data-testid="consistency-uploads-refresh"]')?.textContent || ''), null, { timeout: 60000 });
  await page.waitForTimeout(800);
  const after = await rowsOf(page);
  s.after = after; s.refreshGets = statusCounts(s.results.slice(n0)); s.refreshLabel = (await extras(page)).refreshLabel;
  check('A2: Refresh fills the rows in (no error rows left) and says Updated', after.length === before.length && after.every((r) => r.status !== 'error' && r.status !== 'loading') && /Updated/.test(s.refreshLabel), `${JSON.stringify(statusCounts(after))} label=${s.refreshLabel} refreshGets=${JSON.stringify(s.refreshGets)}`);
  await shot(page, 'prove-a2-refreshed.png');
  await finish('a2', ctx, s);
  save();
}

// A3: one row processing 3 days old (stuck), one processing 2 min old (analysing)
if (want('a3')) {
  const STUCK = 'cb19368f-53bf-4e8f-9677-57c02adcea9d';
  const FRESH = 'c0a60e61-caa5-466d-b2f7-6aeaa72b12d0';
  const ages = { [STUCK]: 3 * 24 * 3600 * 1000, [FRESH]: 2 * 60 * 1000 };
  let lrId = null;
  const { ctx, page, s, go } = await session('a3', {
    onGet: async (route, u) => {
      const id = resultId(u);
      if (!id || !(id in ages)) return false;
      const resp = await route.fetch();
      const j = await resp.json();
      if (id === STUCK) lrId = j.id;
      const at = isoAgo(ages[id]);
      await route.fulfill({ response: resp, json: { ...j, processing_status: 'processing', report: undefined, created_at: at, updated_at: at } });
      return true;
    },
    onWrite: async (m, u) => (u.includes('/lifting/analyze/') ? { status: 200, headers: CORS, body: JSON.stringify({ lifting_result_id: lrId, status: 'queued', message: 'Analysis queued (prover canned reply)' }) } : null),
  });
  await go(`/challenges/${CLUB}`);
  await openUploads(page);
  await settle(page);
  await page.waitForTimeout(1000);
  const rows = await rowsOf(page);
  const st = rows.find((r) => r.id === STUCK);
  const fr = rows.find((r) => r.id === FRESH);
  s.rows = rows; s.extrasBefore = await extras(page);
  check('A3: row faked processing 3 days ago reads stuck with Re-analyse', st?.status === 'stuck' && st.action === 'Re-analyse', JSON.stringify(st));
  check('A3: row faked processing 2 min ago reads analysing with no action (canary: analysing can render)', fr?.status === 'analysing' && fr.action === null, JSON.stringify(fr));
  await shot(page, 'prove-a3-stuck.png');
  await page.locator(`[data-testid="consistency-upload-action-${STUCK}"]`).click();
  await page.waitForTimeout(4000);
  const analyzePosts = s.writes.filter((w) => w.m === 'POST' && w.u.includes('/lifting/analyze/'));
  s.toast = await page.evaluate(() => [...document.querySelectorAll('[role="status"], li[data-state], [data-radix-toast-viewport] li, ol li')].map((e) => e.innerText).filter(Boolean).slice(0, 5));
  s.rowAfter = (await rowsOf(page)).find((r) => r.id === STUCK);
  check('A3: Re-analyse issued exactly one POST /lifting/analyze/<stuck id>, answered locally', analyzePosts.length === 1 && analyzePosts[0].u === `${B}/lifting/analyze/${STUCK}`, analyzePosts.map((w) => w.u).join(' | '));
  check('A3: after the canned queued reply the row reads analysing', s.rowAfter?.status === 'analysing', `${JSON.stringify(s.rowAfter)} toast=${JSON.stringify(s.toast)}`);
  await shot(page, 'prove-a3-after-reanalyse.png');
  await finish('a3', ctx, s);
  save();
}

// A4: deleted-video row and Bowling row, both faked failed, against a failed control row
if (want('a4')) {
  const DEL = '1728a226-4165-4eb9-b58f-be9dc7603710';
  const BOWL = '3cd6c3a5-d3ee-4ba8-88ab-04f41a46b583';
  const CTRL = '9afb3c45-8997-4a3c-b08a-4ea2352aa203';
  const { ctx, page, s, go } = await session('a4', {
    onGet: async (route, u) => {
      if (u.endsWith(`/competitions/${CLUB}/lifts`)) {
        const resp = await route.fetch();
        const j = await resp.json();
        j.lifts = j.lifts.map((l) => (l.id === DEL ? { ...l, video_deleted: true, video_url: null } : l.id === BOWL ? { ...l, lift_type: 'Bowling' } : l));
        await route.fulfill({ response: resp, json: j });
        return true;
      }
      const id = resultId(u);
      if (![DEL, BOWL, CTRL].includes(id)) return false;
      const resp = await route.fetch();
      const j = await resp.json();
      await route.fulfill({ response: resp, json: { ...j, processing_status: 'failed', report: undefined } });
      return true;
    },
    onWrite: async (m, u) => (u.includes(`/lifting/analyze/${CTRL}`) ? { status: 409, headers: CORS, body: '{"error":"video deleted (prover canned 409)"}' } : null),
  });
  await go(`/challenges/${CLUB}`);
  await openUploads(page);
  await settle(page);
  await page.waitForTimeout(1000);
  const rows = await rowsOf(page);
  s.rows = rows.filter((r) => [DEL, BOWL, CTRL].includes(r.id));
  const by = Object.fromEntries(s.rows.map((r) => [r.id, r]));
  check('A4: control row faked failed offers Re-analyse (canary)', by[CTRL]?.status === 'failed' && by[CTRL].action === 'Re-analyse', JSON.stringify(by[CTRL]));
  check('A4: deleted-video row faked failed offers no Re-analyse', by[DEL]?.status === 'failed' && by[DEL].action === null, JSON.stringify(by[DEL]));
  check('A4: Bowling row faked failed offers no Re-analyse', by[BOWL]?.status === 'failed' && by[BOWL].action === null, JSON.stringify(by[BOWL]));
  await shot(page, 'prove-a4-rows.png');
  await page.locator(`[data-testid="consistency-upload-action-${CTRL}"]`).click();
  await page.waitForTimeout(3000);
  s.ctrlAfter409 = (await rowsOf(page)).find((r) => r.id === CTRL);
  s.text409 = /Video was deleted/.test(await page.evaluate(() => document.body.innerText));
  check('A4 extra: a canned 409 on Re-analyse shows "Video was deleted" and removes the button', s.ctrlAfter409?.action === null && s.text409, JSON.stringify(s.ctrlAfter409));
  await finish('a4', ctx, s);
  save();
}

// A5: the other sites, real data
if (want('a5')) {
  const OLD = [
    ['5a0d00a7-cf40-4063-80d5-49e163f02b93', 'd130cc3c-0021-431e-b5a6-33c3f6a8bd11'],
    ['29764a65-d127-4400-b4ef-898fa59ba3a7', 'd130cc3c-0021-431e-b5a6-33c3f6a8bd11'],
    ['f911dfa8-1c22-4f78-a4ea-227f8af99948', CLUB],
    ['18f0a756-ff20-47de-8a79-7e59a33b98cd', CLUB],
  ];
  const pages = [['home', '/', 3000], ['profile', '/profile', 4000]];
  for (const [id, comp] of OLD) {
    pages.push([`status-${id.slice(0, 8)}`, `/lift/status/${id}`, 26000]);
    pages.push([`player-${id.slice(0, 8)}`, `/challenges/${comp}/participants/${TOM}/video/${id}`, 4000]);
  }
  pages.push(['bowlstatus-3d796417', '/bowling/status/3d796417-e693-4dcc-b871-dd0f968671d6', 26000]);
  out.a5 = [];
  for (const [label, path, wait] of pages) {
    const { ctx, page, s, go } = await session(`a5-${label}`);
    await go(path);
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(wait);
    const text = await page.evaluate(() => document.body.innerText);
    fs.writeFileSync(`${D}/prove-text-${label}.txt`, text);
    await page.screenshot({ path: `${D}/prove-a5-${label}.png` });
    const lines = text.split('\n').filter((l) => /analy[sz]|queued|processing|stuck|No analysis|Couldn't|Refresh|Re-analyse|Analyse/i.test(l));
    const attention = await page.locator('[data-testid="status-attention"]').allInnerTexts();
    out.a5.push({ label, path, lines, attention, resultGets: statusCounts(s.results), errors: s.errors });
    console.log('A5', label, JSON.stringify(lines), 'attention=', JSON.stringify(attention), 'gets=', JSON.stringify(statusCounts(s.results)));
    await finish(`a5-${label}`, ctx, s);
    save();
  }
}

out.finishedAt = new Date().toISOString();
save();
await b.close();

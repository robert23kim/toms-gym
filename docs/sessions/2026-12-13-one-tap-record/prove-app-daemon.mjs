// Long-lived CDP attachment to the app WebView (Node >= 22, `adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>`).
// Keeps Fetch interception on for the whole run: GET/HEAD continue, a CORS preflight for a GET continues, every other request is failed and logged.
// Driven over http://127.0.0.1:9555: POST /eval {expr}, /tap {selector}, /shot {name}, /cdp {method, params}; GET /log.
import fs from 'fs';
import http from 'http';
import { execSync } from 'child_process';

const D = '/Users/toka/code/toms_gym/docs/sessions/2026-12-13-one-tap-record/proof';
const ADB = '/opt/homebrew/share/android-commandlinetools/platform-tools/adb';
const LOG = `${D}/app-request-log.jsonl`;
const sh = (cmd) => { try { return execSync(cmd, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); } catch (e) { return `ERR ${e.message}`; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const record = (entry) => fs.appendFileSync(LOG, `${JSON.stringify({ t: new Date().toISOString(), ...entry })}\n`);

const targets = await (await fetch('http://localhost:9333/json')).json();
const ws = new WebSocket(targets.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
const counts = { continued: 0, preflightContinued: 0, failed: 0, taps: 0 };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onclose = () => { record({ kind: 'socket-closed' }); process.exit(3); };
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); return; }
  if (d.method !== 'Fetch.requestPaused') return;
  const { requestId, request } = d.params;
  const { url, method, headers } = request;
  const acrm = Object.entries(headers || {}).find(([k]) => k.toLowerCase() === 'access-control-request-method')?.[1];
  if (method === 'GET' || method === 'HEAD') {
    counts.continued += 1;
    if (!url.startsWith('https://localhost/')) record({ kind: 'get', method, url: url.slice(0, 200) });
    return void send('Fetch.continueRequest', { requestId });
  }
  if (method === 'OPTIONS' && (acrm === 'GET' || acrm === 'HEAD')) {
    counts.preflightContinued += 1;
    record({ kind: 'preflight-for-get', method, url: url.slice(0, 200) });
    return void send('Fetch.continueRequest', { requestId });
  }
  counts.failed += 1;
  record({ kind: 'BLOCKED', method, url: url.slice(0, 200), acrm: acrm ?? null, bodyBytes: request.postData?.length ?? (request.hasPostData ? -1 : 0) });
  return void send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
};
const ev = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  return r.result?.result?.value ?? `EXC ${JSON.stringify(r.result?.exceptionDetails?.exception?.description ?? r.result)}`;
};
const tap = async (selector) => {
  const q = JSON.stringify(selector);
  const r = JSON.parse(await ev(`(()=>{const e=document.querySelector(${q}); if(!e) return JSON.stringify({missing:true}); e.scrollIntoView({block:'center'}); return JSON.stringify({tag:e.tagName,text:(e.innerText||e.getAttribute('aria-label')||'').trim().slice(0,60)});})()`));
  if (r.missing) return { missing: selector, tapsSent: 0 };
  await sleep(400);
  const p = JSON.parse(await ev(`(()=>{const b=document.querySelector(${q}).getBoundingClientRect(); return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2,w:b.width,h:b.height});})()`));
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  counts.taps += 1;
  record({ kind: 'tap', selector, at: p, element: r, tapNumber: counts.taps });
  return { ...r, at: p, tapsSent: 1, tapNumber: counts.taps };
};

const en = await send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
record({ kind: 'fetch-enabled', ok: !en.error });

const body = (req) => new Promise((r) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => r(s ? JSON.parse(s) : {})); });
http.createServer(async (req, res) => {
  try {
    const b = await body(req);
    let out;
    if (req.url === '/eval') out = await ev(b.expr);
    else if (req.url === '/tap') out = await tap(b.selector);
    else if (req.url === '/shot') { sh(`${ADB} exec-out screencap -p > ${D}/${b.name}.png`); out = `${D}/${b.name}.png`; }
    else if (req.url === '/cdp') out = await send(b.method, b.params || {});
    else if (req.url === '/log') out = { counts, log: fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [] };
    else out = { error: 'unknown route' };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(out));
  } catch (e) {
    res.writeHead(500);
    res.end(JSON.stringify({ error: String(e) }));
  }
}).listen(9555, '127.0.0.1', () => record({ kind: 'daemon-listening' }));

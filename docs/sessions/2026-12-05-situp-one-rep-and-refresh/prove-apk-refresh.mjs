// Raw CDP against the app WebView on the emulator. Node >= 22. Read-only: every non-GET request is failed locally.
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const ADB = '/opt/homebrew/share/android-commandlinetools/platform-tools/adb';
const OUT = process.argv[2];
const USER = process.argv[3];
const CLUB = '32ca7bad-a970-4a09-acec-02b768793063';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const targets = await (await fetch('http://localhost:9333/json')).json();
const t = targets.find((x) => x.type === 'page');
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
const net = []; const blocked = []; const reqs = new Map();
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); return; }
  if (d.method === 'Fetch.requestPaused') {
    const { requestId, request } = d.params;
    if (request.method === 'GET' || request.method === 'OPTIONS' || request.method === 'HEAD') send('Fetch.continueRequest', { requestId });
    else { blocked.push(`${request.method} ${request.url} ${(request.postData||'').slice(0,300)}`); send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }); }
  }
  if (d.method === 'Network.requestWillBeSent') reqs.set(d.params.requestId, d.params.request.url);
  if (d.method === 'Network.responseReceived') net.push({ url: d.params.response.url, status: d.params.response.status });
};
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); return r.result?.result?.value ?? JSON.stringify(r.result?.exceptionDetails ?? r.error); };
await send('Network.enable'); await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
const results = () => net.filter((n) => n.url.includes('/lifting/result/'));
const mark = () => net.length;
const since = (m) => { const r = net.slice(m).filter((n) => n.url.includes('/lifting/result/')); return { result_gets: r.length, non200: r.filter((x) => x.status !== 200).length, unique: new Set(r.map((x) => x.url)).size }; };
const rows = () => ev(`JSON.stringify([...document.querySelectorAll('[data-testid^="consistency-upload-"]')].filter(e=>!/day$/.test(e.dataset.testid)).map(e=>({id:e.dataset.testid.replace('consistency-upload-','').slice(0,8),status:e.dataset.status||null,text:e.innerText.replace(/\\s+/g,' ').slice(0,80)})))`);
const shot = (name) => execSync(`${ADB} exec-out screencap -p > ${OUT}/${name}`, { shell: '/bin/bash' });
const log = {};
log.before = await ev(`JSON.stringify({url: location.href, native: !!(window.Capacitor&&Capacitor.isNativePlatform&&Capacitor.isNativePlatform()), ua: navigator.userAgent, w: innerWidth, ls: localStorage.getItem('userId')})`);
await ev(`localStorage.setItem('userId', '${USER}')`);
let m = mark();
await ev(`location.href='/challenges/${CLUB}'`);
await sleep(12000);
log.page = await ev(`JSON.stringify({url: location.href, ls: localStorage.getItem('userId'), footer: (document.body.innerText.match(/v20\\d\\d-\\d\\d-\\d\\d \\d\\d:\\d\\d UTC/)||[null])[0], hasHero: !!document.querySelector('[data-testid="consistency-hero"]'), analysingWords: (document.body.innerText.match(/analy[sz]ing/gi)||[]).length})`);
log.load = since(m);
const toggle = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>/uploads/i.test(b.innerText)); if(!b) return 'NO TOGGLE'; b.scrollIntoView({block:'center'}); b.click(); return b.innerText.replace(/\\s+/g,' ');})()`);
log.toggle = toggle; await sleep(1500);
log.rows_open = JSON.parse(await rows());
log.refresh_present = await ev(`(()=>{const b=document.querySelector('[data-testid="consistency-uploads-refresh"]'); if(!b) return null; const r=b.getBoundingClientRect(); return JSON.stringify({text:b.innerText,w:Math.round(r.width),h:Math.round(r.height)});})()`);
shot('apk-emu-uploads-open.png');
m = mark();
await ev(`document.querySelector('[data-testid="consistency-uploads-refresh"]')?.scrollIntoView({block:'center', behavior:'instant'})`);
await sleep(1200);
const r = JSON.parse(await ev(`(()=>{const b=document.querySelector('[data-testid="consistency-uploads-refresh"]'); if(!b) return 'null'; const q=b.getBoundingClientRect(); const x=q.x+q.width/2, y=q.y+q.height/2; const hit=document.elementFromPoint(x,y); return JSON.stringify({x,y,hitIsButton: !!hit && (hit===b || b.contains(hit))});})()`));
log.tap_target = r;
if (r) {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y }] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(400);
  log.refresh_during = await ev(`document.querySelector('[data-testid="consistency-uploads-refresh"]')?.innerText`);
  await sleep(12000);
  log.refresh_after = await ev(`document.querySelector('[data-testid="consistency-uploads-refresh"]')?.innerText`);
  log.refresh_net = since(m);
  log.rows_after_refresh = JSON.parse(await rows());
  shot('apk-emu-uploads-refreshed.png');
}
m = mark();
execSync(`${ADB} shell input keyevent KEYCODE_HOME`); await sleep(7000);
log.hidden_state = await ev(`document.visibilityState`);
execSync(`${ADB} shell am start -n com.tomsgym.app/.MainActivity`); await sleep(9000);
log.resumed_state = await ev(`document.visibilityState`);
log.resume_net = { all_gets: net.slice(m).length, lifts_gets: net.slice(m).filter((n) => /\/users\/[^/]+\/lifts/.test(n.url)).length, ...since(m) };
log.rows_after_resume = JSON.parse(await rows());
log.blocked_writes = blocked;
log.totals = { responses: net.length, result_gets: results().length, result_non200: results().filter((x) => x.status !== 200).length };
writeFileSync(`${OUT}/prove-apk-refresh.json`, JSON.stringify(log, null, 1));
console.log(JSON.stringify(log, null, 1));
ws.close();

// Emulator proof for the in-app recorder. Raw CDP against the app WebView (needs Node >= 22 and
// `adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>`). Every non-GET request is fulfilled here, never sent.
import fs from 'fs';
import { execSync } from 'child_process';

const D = '/Users/toka/code/toms_gym/docs/sessions/2026-12-06-tom-jess-uploads/apk-emulator';
const LABEL = process.argv[2];
const GRAVITY = process.argv[3];
const ADB = '/opt/homebrew/share/android-commandlinetools/platform-tools/adb';
const C = '32ca7bad-a970-4a09-acec-02b768793063';
const sh = (cmd) => { try { return execSync(cmd, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); } catch (e) { return `ERR ${e.message}`; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const note = (label, value) => { log.push({ label, value }); console.log(label, typeof value === 'string' ? value : JSON.stringify(value)); };

const targets = await (await fetch('http://localhost:9333/json')).json();
const ws = new WebSocket(targets.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); const writes = [];
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const CORS = [{ name: 'access-control-allow-origin', value: '*' }, { name: 'access-control-allow-methods', value: '*' }, { name: 'access-control-allow-headers', value: '*' }];
const fulfil = (requestId, body) => send('Fetch.fulfillRequest', { requestId, responseCode: 200,
  responseHeaders: [...CORS, { name: 'content-type', value: 'application/json' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); return; }
  if (d.method !== 'Fetch.requestPaused') return;
  const { requestId, request } = d.params;
  const { url, method } = request;
  const fake = url.includes('storage.googleapis.com/fake-upload');
  if (!fake && (method === 'GET' || method === 'HEAD' || method === 'OPTIONS')) return void send('Fetch.continueRequest', { requestId });
  if (method !== 'OPTIONS') writes.push(`${method} ${url.split('?')[0].replace('https://my-python-backend-quyiiugyoq-ue.a.run.app', '')}`);
  let body = {};
  try { body = JSON.parse(request.postData || '{}'); } catch (e) { body = {}; }
  if (url.endsWith('/upload/finalize')) writes.push(`  finalize body: ${JSON.stringify(body)}`);
  if (url.endsWith('/upload/signed-url')) {
    writes.push(`  signed-url body: ${JSON.stringify(body)}`);
    return void fulfil(requestId, { upload_url: 'https://storage.googleapis.com/fake-upload/object?sig=none', object_name: 'videos/prove-recorder.mp4',
      public_url: 'https://storage.googleapis.com/jtr-lift-u-4ever-cool-bucket/videos/prove-recorder.mp4', content_type: body.content_type || 'video/mp4' });
  }
  if (url.endsWith('/upload/finalize')) {
    return void fulfil(requestId, { message: 'fulfilled by the prove script', url: body.public_url, attempt_id: '00000000-0000-4000-8000-0000000000aa',
      user_competition_id: '00000000-0000-4000-8000-0000000000bb', user_id: '00000000-0000-4000-8000-0000000000cc', delete_video_after_analysis: false });
  }
  return void fulfil(requestId, {});
};
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); return r.result?.result?.value ?? `EXC ${JSON.stringify(r.result?.exceptionDetails?.exception?.description ?? r.result)}`; };
const tap = async (selector) => {
  const r = JSON.parse(await ev(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}); if(!e) return JSON.stringify({missing:true}); e.scrollIntoView({block:'center'}); const b=e.getBoundingClientRect(); return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2,tag:e.tagName,text:(e.innerText||e.getAttribute('aria-label')||'').trim().slice(0,40)});})()`));
  if (r.missing) return { missing: selector };
  await sleep(400);
  const p = JSON.parse(await ev(`(()=>{const b=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2});})()`));
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(600);
  return r;
};
const cameras = () => sh(`${ADB} shell dumpsys media.camera`).split('\n').filter((l) => /Device \d+ is (open|closed)|Client package|Facing: /.test(l)).map((l) => l.trim()).slice(0, 12);
const shot = (name) => sh(`${ADB} exec-out screencap -p > ${D}/${name}.png`);

await send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
note('webview', await ev(`JSON.stringify({chrome: navigator.userAgent.match(/Chrome\\/[0-9.]+/)[0], native: Capacitor.isNativePlatform(), mp4: MediaRecorder.isTypeSupported('video/mp4;codecs=avc1.42E01F')})`));
note('camera permission before', sh(`${ADB} shell dumpsys package com.tomsgym.app`).split('\n').filter((l) => /android.permission.CAMERA: granted|android.permission.RECORD_AUDIO: granted/.test(l)).map((l) => l.trim()));
note('cameras before', cameras());

await ev(`location.href='/challenges/${C}'`);
await sleep(9000);
const cta = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/log this week/i.test(x.innerText)); if(!b) return 'no cta: '+document.body.innerText.slice(0,160); b.click(); return 'opened by: '+b.innerText.trim();})()`);
note('form', cta);
await sleep(1500);
await ev(`(()=>{const XS=XMLHttpRequest.prototype.send; XMLHttpRequest.prototype.send=function(b){ if(b instanceof Blob) window.__sent=b; return XS.call(this,b); }; return 'xhr hooked';})()`);
note('record control', await ev(`JSON.stringify({recordInApp: document.querySelectorAll('[data-testid="record-in-app"]').length, legacyLabel: !!document.querySelector('label[for="challenge-video-camera"]'), tag: document.querySelector('[data-testid="record-in-app"]')?.tagName})`));
note('email filled', await ev(`(()=>{const i=document.querySelector('form input[type="email"]'); if(!i) return 'no email input'; const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(i,'prove-recorder@example.com'); i.dispatchEvent(new Event('input',{bubbles:true})); return i.value;})()`));

note('gravity injected', sh(`${ADB} emu sensor set acceleration ${GRAVITY}`).trim() + ' ' + GRAVITY);
await sleep(800);
note('screen', await ev(`JSON.stringify({angle: screen.orientation?.angle, type: screen.orientation?.type, motion: typeof DeviceMotionEvent})`));
note('tap Record now', await tap('[data-testid="record-in-app"]'));
await sleep(2500);
sh(`${ADB} shell uiautomator dump /sdcard/ui.xml`);
const ui = sh(`${ADB} shell cat /sdcard/ui.xml`);
const allow = ui.match(/text="(While using the app|Allow|Only this time)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
if (allow) {
  shot(`${LABEL}-1-permission-dialog`);
  note('system permission dialog', `button "${allow[1]}" shown; tapping it`);
  sh(`${ADB} shell input tap ${(Number(allow[2]) + Number(allow[4])) / 2} ${(Number(allow[3]) + Number(allow[5])) / 2}`);
  await sleep(3000);
} else {
  note('system permission dialog', 'none shown');
}
for (let i = 0; i < 20; i += 1) {
  if ((await ev(`String(document.querySelector('[data-testid="recorder-record"]')?.disabled)`)) === 'false') break;
  await sleep(500);
}
note('recorder open', await ev(`JSON.stringify({overlay: !!document.querySelector('[data-testid="in-app-recorder"]'), recordEnabled: document.querySelector('[data-testid="recorder-record"]')?.disabled === false, error: document.querySelector('[data-testid="recorder-error"]')?.innerText ?? null})`));
note('video track', await ev(`(()=>{const v=document.querySelector('[data-testid="in-app-recorder"] video'); const s=v?.srcObject; if(!s) return 'no stream'; const t=s.getVideoTracks()[0]; const st=t.getSettings(); return JSON.stringify({label:t.label, facingMode:st.facingMode, width:st.width, height:st.height, frameRate:st.frameRate, audioTracks:s.getAudioTracks().length, playing: v.videoWidth+'x'+v.videoHeight});})()`));
note('cameras with the recorder open', cameras());
shot(`${LABEL}-2-recorder-preview`);

note('tap record', await tap('[data-testid="recorder-record"]'));
await sleep(6000);
note('while recording', await ev(`JSON.stringify({clock: document.querySelector('[data-testid="recorder-clock"]')?.innerText ?? null, stop: !!document.querySelector('[data-testid="recorder-stop"]')})`));
shot(`${LABEL}-3-recording`);
await sleep(2000);
note('tap stop', await tap('[data-testid="recorder-stop"]'));
await sleep(7000);
note('after stop', await ev(`JSON.stringify({overlay: !!document.querySelector('[data-testid="in-app-recorder"]'), url: location.pathname + location.search})`));
note('cameras after stop', cameras());
note('writes (all fulfilled by this script)', writes);
const sent = await ev(`(async()=>{const b=window.__sent; if(!b) return JSON.stringify({none:true}); const buf=new Uint8Array(await b.arrayBuffer()); let bin=''; for(let i=0;i<buf.length;i+=0x8000) bin+=String.fromCharCode.apply(null,buf.subarray(i,i+0x8000)); return JSON.stringify({name:b.name??null,type:b.type,size:b.size,b64:btoa(bin)});})()`);
const file = JSON.parse(sent);
if (file.b64) {
  fs.writeFileSync(`${D}/${LABEL}-recorded.mp4`, Buffer.from(file.b64, 'base64'));
  note('uploaded body', { name: file.name, type: file.type, size: file.size, saved: `${LABEL}-recorded.mp4` });
} else {
  note('uploaded body', file);
}
shot(`${LABEL}-4-after-upload`);
fs.writeFileSync(`${D}/${LABEL}.json`, JSON.stringify(log, null, 1));
await send('Fetch.disable');
ws.close();

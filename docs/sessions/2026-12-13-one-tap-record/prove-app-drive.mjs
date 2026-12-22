// Phases of the app proof, sent to prove-app-daemon.mjs. Usage: node prove-app-drive.mjs <phase>. Appends to proof/app-drive.jsonl.
import fs from 'fs';
import { execSync } from 'child_process';

const D = '/Users/toka/code/toms_gym/docs/sessions/2026-12-13-one-tap-record/proof';
const ADB = '/opt/homebrew/share/android-commandlinetools/platform-tools/adb';
const C = '32ca7bad-a970-4a09-acec-02b768793063';
const VIEWER = 'b7bb417c-9407-42c5-9cee-be7816d03f13';
const EMAIL = 'prove-app-viewer@example.invalid';
const sh = (cmd) => { try { return execSync(cmd, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim(); } catch (e) { return `ERR ${e.message}`; } };
const call = async (route, b = {}) => (await fetch(`http://127.0.0.1:9555/${route}`, { method: 'POST', body: JSON.stringify(b) })).json();
const ev = (expr) => call('eval', { expr });
const tap = (selector) => call('tap', { selector });
const shot = (name) => call('shot', { name });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const phase = process.argv[2];
const note = (label, value) => {
  fs.appendFileSync(`${D}/app-drive.jsonl`, `${JSON.stringify({ t: new Date().toISOString(), phase, label, value })}\n`);
  console.log(label, typeof value === 'string' ? value : JSON.stringify(value));
};
const until = async (expr, ms = 15000) => {
  const end = Date.now() + ms;
  let v;
  while (Date.now() < end) {
    v = await ev(`(()=>{try{return String(${expr})}catch(e){return 'false'}})()`);
    if (v === 'true') return true;
    await wait(250);
  }
  return false;
};
const cameras = () => sh(`${ADB} shell dumpsys media.camera`).split('\n').filter((l) => /Device \d+ is (open|closed)|Client package/.test(l)).map((l) => l.trim()).slice(0, 6);
const go = async (path) => { await ev(`location.href=${JSON.stringify(path)}`); await wait(1500); };
const recorderOpen = `!!document.querySelector('[data-testid="in-app-recorder"]')`;

const TIMER = `(()=>{const t=document.querySelector('[data-testid="recorder-timer"]'); if(!t) return JSON.stringify({missing:true});
  const cs=getComputedStyle(t); const r=t.getBoundingClientRect(); const fit=Number(cs.getPropertyValue('--fit'))||1;
  const fs=parseFloat(cs.fontSize); const c=document.createElement('canvas').getContext('2d'); c.font=cs.fontWeight+' '+cs.fontSize+' '+cs.fontFamily;
  const m=c.measureText('0123456789'); const m0=c.measureText('00');
  const rect=(s)=>{const e=document.querySelector(s); if(!e) return null; const b=e.getBoundingClientRect(); return {x:b.x,y:b.y,w:b.width,h:b.height};};
  const box={x:r.x,y:r.y,w:r.width,h:r.height}; const area=rect('.recorder-video');
  const hit=(a,b)=>!!(a&&b&&a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h);
  const buttons={cancel:rect('[data-testid="recorder-cancel"]'),flip:rect('[data-testid="recorder-flip"]'),record:rect('[data-testid="recorder-record"]'),stop:rect('[data-testid="recorder-stop"]')};
  return JSON.stringify({phase:t.dataset.phase,turn:t.dataset.turn,layout:t.dataset.layout,text:t.innerText.replace(/\\n/g,'/'),clock:document.querySelector('[data-testid="recorder-clock"]')?.innerText,
    fontSize:fs,fit,fontFamily:cs.fontFamily,fontWeight:cs.fontWeight,transform:cs.transform,turnVar:cs.getPropertyValue('--turn').trim(),color:cs.color,bg:cs.backgroundColor,stroke:cs.webkitTextStroke||cs.getPropertyValue('-webkit-text-stroke-width'),
    inkAscent:m.actualBoundingBoxAscent,inkDescent:m.actualBoundingBoxDescent,ink00:m0.actualBoundingBoxAscent+m0.actualBoundingBoxDescent,
    box,area,viewport:{w:innerWidth,h:innerHeight,dpr:devicePixelRatio},angle:screen.orientation?.angle,
    insideViewport:box.x>=0&&box.y>=0&&box.x+box.w<=innerWidth&&box.y+box.h<=innerHeight,
    insideArea:!!area&&box.x>=area.x-0.5&&box.y>=area.y-0.5&&box.x+box.w<=area.x+area.w+0.5&&box.y+box.h<=area.y+area.h+0.5,
    buttons,overlaps:Object.entries(buttons).filter(([,b])=>hit(box,b)).map(([k])=>k),
    context:document.querySelector('[data-testid="recorder-context"]')?.innerText??null});})()`;

const motionProbe = `new Promise((r)=>{const h=(e)=>{window.removeEventListener('devicemotion',h);const g=e.accelerationIncludingGravity;r(JSON.stringify({x:g.x,y:g.y,z:g.z}));};window.addEventListener('devicemotion',h);setTimeout(()=>r('no devicemotion in 3 s'),3000);})`;

if (phase === 'canary') {
  note('beacon canary', await ev(`String(navigator.sendBeacon('https://canary.example.invalid/beacon', new Blob(['x'],{type:'text/plain'})))`));
  note('fetch POST canary', await ev(`fetch('https://canary.example.invalid/post',{method:'POST',body:'x'}).then(()=>'sent?').catch((e)=>'rejected: '+e.message)`));
  await wait(1000);
  const log = await (await fetch('http://127.0.0.1:9555/log')).json();
  note('log after canaries', log.log.filter((l) => l.kind === 'BLOCKED' || l.kind === 'fetch-enabled'));
}

if (phase === 'identity') {
  note('before', await ev(`JSON.stringify({userId:localStorage.getItem('userId'),email:localStorage.getItem('userEmail'),boot:sessionStorage.getItem('tg:boot-pinged'),href:location.href})`));
  await ev(`localStorage.setItem('userId','${VIEWER}'); localStorage.setItem('userEmail','${EMAIL}'); 'ok'`);
  await call('cdp', { method: 'Page.reload', params: {} });
  await wait(4000);
  note('after reload', await ev(`JSON.stringify({userId:localStorage.getItem('userId'),email:localStorage.getItem('userEmail'),boot:sessionStorage.getItem('tg:boot-pinged'),href:location.href})`));
  note('backend GET from the WebView', await ev(`fetch('https://my-python-backend-quyiiugyoq-ue.a.run.app/competitions/${C}').then(async(r)=>r.status+' '+(await r.text()).slice(0,120)).catch((e)=>'ERR '+e.message)`));
  note('footer', await ev(`(()=>{const m=document.body.innerText.match(/v?20\\d\\d-\\d\\d-\\d\\d \\d\\d:\\d\\d UTC|\\bdev\\b/g); return JSON.stringify(m);})()`));
}

if (phase === 'home') {
  await go('/');
  note('home row present', await until(`!!document.querySelector('[data-testid="home-club-record-${C}"]')`, 15000));
  note('home row', await ev(`(()=>{const o=document.querySelector('[data-testid="home-club-open-${C}"]'); const r=document.querySelector('[data-testid="home-club-record-${C}"]'); return JSON.stringify({open:o&&{href:o.getAttribute('href'),text:o.innerText.replace(/\\n/g,' | ')}, record:r&&{href:r.getAttribute('href'),aria:r.getAttribute('aria-label'),w:r.getBoundingClientRect().width,h:r.getBoundingClientRect().height}});})()`));
  await shot('app-H1-home-row');
  note('tap', await tap(`[data-testid="home-club-record-${C}"]`));
  note('recorder opened after 1 tap', await until(recorderOpen, 20000));
  note('url', await ev('location.pathname+location.search'));
  await until(`document.querySelector('[data-testid="recorder-record"]')?.disabled===false`, 15000);
  note('timer (ready, from Home)', JSON.parse(await ev(TIMER)));
  note('cameras open', cameras());
  await shot('app-A1-home-recorder');
  note('close', await tap('[data-testid="recorder-cancel"]'));
  await wait(1200);
  note('recorder gone', await ev(`String(!${recorderOpen})`));
  note('url after close', await ev('location.pathname+location.search'));
  note('cameras after close', cameras());
}

if (phase === 'lift') {
  await go('/lift');
  note('lift link present', await until(`!!document.querySelector('[data-testid="lift-club-record"]')`, 15000));
  note('lift link', await ev(`(()=>{const e=document.querySelector('[data-testid="lift-club-record"]'); return JSON.stringify({href:e.getAttribute('href'),text:e.innerText.replace(/\\n/g,' | ')});})()`));
  await shot('app-H1-lift-tab-link');
  note('tap', await tap('[data-testid="lift-club-record"]'));
  note('recorder opened after 1 tap', await until(recorderOpen, 20000));
  note('url', await ev('location.pathname+location.search'));
  await until(`document.querySelector('[data-testid="recorder-record"]')?.disabled===false`, 15000);
  note('close', await tap('[data-testid="recorder-cancel"]'));
  await wait(1200);
  note('recorder gone', await ev(`String(!${recorderOpen})`));
  note('cameras after close', cameras());
}

if (phase === 'challenge') {
  await go(`/challenges/${C}`);
  note('cta present', await until(`!!document.querySelector('[data-testid="mobile-upload-cta-button"]')`, 20000));
  note('cta', await ev(`(()=>{const b=document.querySelector('[data-testid="mobile-upload-cta-button"]'); const m=document.querySelector('[data-testid="upload-more-options"]'); return JSON.stringify({mode:b.dataset.mode,text:b.innerText.trim(),moreOptions:m&&m.innerText.trim(),email:localStorage.getItem('userEmail')});})()`));
  await shot('app-C1-challenge-one-tap');
  note('tap Record now', await tap('[data-testid="mobile-upload-cta-button"]'));
  note('recorder opened after 1 tap', await until(recorderOpen, 20000));
  await until(`document.querySelector('[data-testid="recorder-record"]')?.disabled===false`, 15000);
  note('close', await tap('[data-testid="recorder-cancel"]'));
  await wait(1200);
  note('recorder gone', await ev(`String(!${recorderOpen})`));
  note('tap More options', await tap('[data-testid="upload-more-options"]'));
  await wait(1500);
  note('form after More options', await ev(`(()=>{const f=document.querySelector('form'); const v=document.querySelector('input[type="email"]'); return JSON.stringify({recorder:${recorderOpen},form:!!f,emailInput:v&&v.value,video:!!document.querySelector('[data-testid="record-in-app"]'),liftSelect:!!document.querySelector('form select'),deleteAfter:/delete/i.test(f?.innerText||''),formTop:f&&Math.round(f.getBoundingClientRect().top),text:(f?.innerText||'').replace(/\\n/g,' | ').slice(0,300)});})()`));
  await shot('app-A2-more-options-form');
}

if (phase === 'noemail') {
  await ev(`localStorage.removeItem('userEmail'); 'ok'`);
  await call('cdp', { method: 'Page.reload', params: {} });
  await wait(3000);
  await go(`/challenges/${C}`);
  note('cta present', await until(`!!document.querySelector('[data-testid="mobile-upload-cta-button"]')`, 20000));
  note('email after reload', await ev(`JSON.stringify({email:localStorage.getItem('userEmail'),userId:localStorage.getItem('userId')})`));
  note('cta', await ev(`(()=>{const b=document.querySelector('[data-testid="mobile-upload-cta-button"]'); return JSON.stringify({mode:b.dataset.mode,text:b.innerText.trim(),moreOptions:!!document.querySelector('[data-testid="upload-more-options"]')});})()`));
  note('form before tap', await ev(`String(!!document.querySelector('form'))`));
  await shot('app-C3-before-tap');
  note('tap', await tap('[data-testid="mobile-upload-cta-button"]'));
  await wait(2500);
  note('after tap', await ev(`(()=>{const f=document.querySelector('form'); return JSON.stringify({recorder:${recorderOpen},form:!!f,hint:document.querySelector('[data-testid="quick-record-email-hint"]')?.innerText??null});})()`));
  note('cameras', cameras());
  await shot('app-C3-challenge-no-email');
  await ev(`localStorage.setItem('userEmail','${EMAIL}'); 'ok'`);
  await call('cdp', { method: 'Page.reload', params: {} });
  await wait(3000);
  note('email restored for the next phases', await ev(`localStorage.getItem('userEmail')`));
}

if (phase === 'record') {
  await go(`/challenges/${C}`);
  await until(`!!document.querySelector('[data-testid="mobile-upload-cta-button"]')`, 20000);
  note('gravity upright', sh(`${ADB} emu sensor set acceleration 0:9.81:0`));
  note('devicemotion seen', await ev(motionProbe));
  note('tap Record now', await tap('[data-testid="mobile-upload-cta-button"]'));
  await until(recorderOpen, 20000);
  await until(`document.querySelector('[data-testid="recorder-record"]')?.disabled===false`, 15000);
  await wait(800);
  note('A6 ready timer', JSON.parse(await ev(TIMER)));
  note('cameras ready', cameras());
  await shot('app-R1-recorder-ready');
  note('tap record', await tap('[data-testid="recorder-record"]'));
  note('clock reached 0:03', await until(`document.querySelector('[data-testid="recorder-clock"]')?.innerText==='0:03'`, 15000));
  await shot('app-R2-recording-upright');
  note('A4 recording upright', JSON.parse(await ev(TIMER)));
  const sides = [['left-edge-down', '9.81:0:0', 'R3'], ['right-edge-down', '-9.81:0:0', 'R4'], ['upright-again', '0:9.81:0', 'R2b']];
  for (const [label, g, frame] of sides) {
    note(`gravity ${label}`, sh(`${ADB} emu sensor set acceleration ${g}`));
    note(`devicemotion ${label}`, await ev(motionProbe));
    const want = label === 'left-edge-down' ? '90' : label === 'right-edge-down' ? '270' : '0';
    note(`data-turn ${want} reached`, await until(`document.querySelector('[data-testid="recorder-timer"]')?.dataset.turn==='${want}'`, 5000));
    await wait(450);
    note(`A5 ${label}`, JSON.parse(await ev(TIMER)));
    await shot(`app-${frame}-recording-${label}`);
  }
  note('close during recording', await tap('[data-testid="recorder-cancel"]'));
  await wait(2000);
  note('after close', await ev(`JSON.stringify({recorder:${recorderOpen},url:location.pathname+location.search,cta:document.querySelector('[data-testid="mobile-upload-cta-button"]')?.dataset.mode,progress:!!document.querySelector('[data-testid="quick-upload-progress"]')})`));
  note('cameras after close', cameras());
  await shot('app-A7-after-close');
}

if (phase === 'landscape') {
  await go(`/challenges/${C}`);
  await until(`!!document.querySelector('[data-testid="mobile-upload-cta-button"]')`, 20000);
  note('gravity upright', sh(`${ADB} emu sensor set acceleration 0:9.81:0`));
  note('tap Record now', await tap('[data-testid="mobile-upload-cta-button"]'));
  await until(recorderOpen, 20000);
  await until(`document.querySelector('[data-testid="recorder-record"]')?.disabled===false`, 15000);
  note('auto-rotate on', sh(`${ADB} shell settings put system accelerometer_rotation 1 && ${ADB} shell settings get system accelerometer_rotation`));
  note('gravity left-edge-down', sh(`${ADB} emu sensor set acceleration 9.81:0:0`));
  note('landscape reached', await until(`document.querySelector('[data-testid="in-app-recorder"]')?.dataset.orientation==='landscape'`, 10000));
  await wait(800);
  note('landscape ready', JSON.parse(await ev(TIMER)));
  await shot('app-R6-landscape-ready');
  note('tap record', await tap('[data-testid="recorder-record"]'));
  note('clock reached 0:03', await until(`document.querySelector('[data-testid="recorder-clock"]')?.innerText==='0:03'`, 15000));
  note('landscape recording', JSON.parse(await ev(TIMER)));
  await shot('app-R6-landscape-recording');
  note('close', await tap('[data-testid="recorder-cancel"]'));
  await wait(1500);
  note('after close', await ev(`JSON.stringify({recorder:${recorderOpen},progress:!!document.querySelector('[data-testid="quick-upload-progress"]')})`));
  note('cameras after close', cameras());
  note('gravity upright', sh(`${ADB} emu sensor set acceleration 0:9.81:0`));
  await wait(2500);
  note('auto-rotate restored', sh(`${ADB} shell settings put system accelerometer_rotation 0 && ${ADB} shell settings get system accelerometer_rotation`));
  note('angle back', await ev('String(screen.orientation?.angle)'));
}

// Raw CDP against the app WebView (Playwright cannot attach to a WebView browser endpoint). Needs Node >= 22.
const step = process.argv[2];
const targets = await (await fetch('http://localhost:9333/json')).json();
const t = targets.find((x) => x.type === 'page');
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); return r.result?.result?.value ?? JSON.stringify(r.result?.exceptionDetails ?? r.error); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (step === 'open') {
  console.log('url before:', t.url);
  await ev(`location.href='/challenges/32ca7bad-a970-4a09-acec-02b768793063?upload=1'`);
  await sleep(7000);
  console.log(await ev(`JSON.stringify({url: location.href, native: !!(window.Capacitor&&Capacitor.isNativePlatform&&Capacitor.isNativePlatform()), cameraInputs: document.querySelectorAll('#challenge-video-camera').length, capture: document.querySelector('#challenge-video-camera')?.getAttribute('capture'), ua: navigator.userAgent, ls: [localStorage.getItem('userId'), localStorage.getItem('userEmail')]})`));
  await ev(`document.querySelector('label[for="challenge-video-camera"]').scrollIntoView({block:'center'})`);
  await sleep(800);
}
if (step === 'tap') {
  const r = JSON.parse(await ev(`(()=>{const b=document.querySelector('label[for="challenge-video-camera"]').getBoundingClientRect();return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2,text:document.querySelector('label[for="challenge-video-camera"]').innerText})})()`));
  console.log('tapping', JSON.stringify(r));
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y }] });
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(500);
}
if (step === 'state') console.log(await ev(`(document.querySelector('form')?.innerText||'(no form)')`));
ws.close();

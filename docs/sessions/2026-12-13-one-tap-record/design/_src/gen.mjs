import fs from 'node:fs';
const S = '/private/tmp/claude-502/s/033500178142/scratchpad';
const N = '/Users/toka/code/toms_gym/docs/sessions/2026-12-13-one-tap-record';
const OUT = N + '/design';
const live = JSON.parse(fs.readFileSync(N + '/live-before.json', 'utf8'));
const lifts = JSON.parse(fs.readFileSync(N + '/lifts-before.json', 'utf8')).lifts;
const f64 = (w) => fs.readFileSync(`${S}/fonts/roboto-${w}.woff2`).toString('base64');
const FONTS = [400, 500, 700].map((w) => `@font-face{font-family:Roboto;font-weight:${w};src:url(data:font/woff2;base64,${f64(w)}) format('woff2')}`).join('\n');

const P = {
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  video: '<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
  videoOff: '<path d="M10.66 6H14a2 2 0 0 1 2 2v2.5l5.248-3.062A.5.5 0 0 1 22 7.87v8.196"/><path d="M16 16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2"/><path d="m2 2 20 20"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
  arrowR: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  arrowL: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  chevD: '<path d="m6 9 6 6 6-6"/>',
  chevU: '<path d="m18 15-6-6-6 6"/>',
  trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  folder: '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  home: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  dumbbell: '<path d="M14.4 14.4 9.6 9.6"/><path d="M18.657 21.485a2 2 0 1 1-2.829-2.828l-1.767 1.768a2 2 0 1 1-2.829-2.829l6.364-6.364a2 2 0 1 1 2.829 2.829l-1.768 1.767a2 2 0 1 1 2.828 2.829z"/><path d="m21.5 21.5-1.4-1.4"/><path d="M3.9 3.9 2.5 2.5"/><path d="M6.404 12.768a2 2 0 1 1-2.829-2.829l1.768-1.767a2 2 0 1 1-2.828-2.829l2.828-2.828a2 2 0 1 1 2.829 2.828l1.767-1.768a2 2 0 1 1 2.829 2.829z"/>',
  dot: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="1"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/>',
  crown: '<path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z"/><path d="M5 21h14"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
};
const ic = (k, s = 20, extra = '') => `<svg class="i" width="${s}" height="${s}" viewBox="0 0 24 24" ${extra}>${P[k]}</svg>`;

const CSS = `${FONTS}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:390px;height:844px;overflow:hidden;background:#09090b;color:#fafafa;font-family:Roboto,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.frame{position:relative;width:390px;height:844px;overflow:hidden;background:#09090b}
svg.i{stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
.hdr{position:absolute;top:0;left:0;right:0;height:64px;display:flex;align-items:center;gap:10px;padding:0 16px;font-weight:700;font-size:20px;background:#09090b;z-index:5}
.hdr .logo{color:#3b82f6}
.tabs{position:absolute;left:0;right:0;bottom:0;height:64px;background:rgba(9,9,11,.9);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);border-top:1px solid rgba(39,39,42,.6);display:grid;z-index:6}
.tab{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:11px;color:#a1a1aa}
.tab.on{color:#3378f6}
.content{position:absolute;left:0;right:0;top:64px;bottom:0;padding:0 16px;overflow:hidden}
.sticky{position:absolute;left:0;right:0;bottom:64px;padding:32px 16px 12px;background:linear-gradient(to top,#09090b 0%,#09090b 55%,rgba(9,9,11,0));z-index:4}
.ctarow{display:flex;gap:8px}
.cta{height:56px;border-radius:12px;display:flex;align-items:center;justify-content:center;gap:8px;font-weight:700;font-size:16px;color:#fff;border:0}
.cta.primary{flex:1;background:#2f7bf6;box-shadow:0 8px 22px -6px rgba(47,123,246,.7)}
.cta.more{flex:none;width:124px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.16);font-weight:600;font-size:15px;color:rgba(255,255,255,.9)}
.recdot{width:12px;height:12px;border-radius:50%;background:#fff;box-shadow:0 0 0 3px rgba(255,255,255,.25)}
.progress{position:relative;height:56px;border-radius:12px;background:rgba(47,123,246,.22);border:1px solid rgba(47,123,246,.45);overflow:hidden;display:flex;align-items:center;justify-content:center}
.progress .fill{position:absolute;left:0;top:0;bottom:0;background:#2f7bf6}
.progress span{position:relative;font-weight:700;font-size:15px}
.back{display:flex;align-items:center;gap:8px;font-size:14px;color:#a1a1aa;margin:28px 0 20px}
.spill{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:500;color:#4ade80;background:rgba(74,222,128,.1);border-radius:999px;padding:4px 10px}
.spill i{width:6px;height:6px;border-radius:50%;background:#4ade80;display:inline-block}
h1.t{font-size:27px;font-weight:700;letter-spacing:-.01em;margin:12px 0 8px}
.desc{font-size:14px;color:#a1a1aa;line-height:1.45}
.note{font-size:12.5px;color:rgba(253,230,138,.8);line-height:1.5;margin-top:6px}
.joined{display:flex;align-items:center;gap:8px;margin:12px 0 22px;font-size:13px;color:#a1a1aa}
.av{width:18px;height:18px;border-radius:50%;border:2px solid #09090b;margin-right:-12px;display:inline-block}
.hero{border-radius:16px;padding:16px;background:linear-gradient(160deg,rgba(47,123,246,.18),rgba(47,123,246,.05));border:1px solid rgba(47,123,246,.32)}
.eyebrow{font-size:10.5px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#9fc2ff}
.wl{font-size:17px;font-weight:700;margin-top:4px}
.muted{color:rgba(255,255,255,.6)}
.tbl{width:100%;border-collapse:collapse;font-size:12px;font-variant-numeric:tabular-nums;background:rgba(255,255,255,.02)}
.tbl th{font-size:10.5px;font-weight:600;text-transform:uppercase;letter-spacing:.03em;color:rgba(255,255,255,.4);text-align:left;padding:8px 5px}
.tbl td{padding:0 5px;color:rgba(255,255,255,.78)}
.tbl tr.wk td{height:46px;border-top:1px solid rgba(255,255,255,.05)}
.tbl tr.wk.open td{background:rgba(47,123,246,.08)}
.tbl tr.types td{padding:0 8px 9px;font-size:11px;color:rgba(255,255,255,.45)}
.tbl tr.wk.open + tr.types td{background:rgba(47,123,246,.08)}
.chev{color:rgba(255,255,255,.5);display:flex;justify-content:flex-end}
.panel{padding:4px 12px 10px;background:rgba(255,255,255,.03);border-top:1px solid rgba(255,255,255,.06)}
.check{display:flex;align-items:flex-start;gap:8px;padding:10px 0;font-size:13px;font-weight:600;line-height:1.35}
.check.ok{color:#86efac}.check.bad{color:#fcd34d}.check.wait{color:rgba(255,255,255,.6)}
.check small{display:block;font-weight:500;font-size:12px;color:rgba(255,255,255,.6);margin-top:2px}
.day{padding:8px 0 4px;font-size:10.5px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.6)}
.up{display:flex;align-items:center;gap:12px;min-height:52px;border-top:1px solid rgba(255,255,255,.06);padding:6px 0;color:#fff;text-decoration:none}
.up .chip{width:40px;height:40px;border-radius:10px;border:1px solid;display:grid;place-items:center;flex:none}
.up .chip b{width:10px;height:10px;border-radius:50%}
.up .mid{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.up .nm{font-size:14px;font-weight:700}.up .nm em{font-style:normal;font-weight:500;color:rgba(255,255,255,.6);margin-left:6px}
.up .tm{font-size:12px;color:rgba(255,255,255,.6)}
.up .n{font-size:16px;font-weight:800;color:#86efac;font-variant-numeric:tabular-nums}
.up .st{font-size:12px;font-weight:600;color:rgba(255,255,255,.6)}
.up .go{color:rgba(255,255,255,.35)}
.chips{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin:6px 0 12px}
.pchip{display:inline-flex;align-items:center;gap:6px;border-radius:999px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.05);padding:4px 10px;font-size:11px;color:rgba(255,255,255,.6);position:relative}
.pchip::before{content:"";position:absolute;left:0;right:0;top:-10px;bottom:-10px}
.pchip.on{border-color:rgba(127,176,255,.5);background:rgba(47,123,246,.15);color:#fff}
.pchip b{font-weight:500;color:rgba(255,255,255,.75)}
.board{overflow:hidden;border-radius:12px;border:1px solid rgba(255,255,255,.07)}
.spin{width:14px;height:14px;border-radius:50%;border:2px solid rgba(255,255,255,.25);border-top-color:#fff;flex:none;margin-top:2px}
`;

const page = (title, body, extraCss = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=390,initial-scale=1"><title>${title}</title><style>${CSS}${extraCss}</style></head><body><div class="frame">${body}</div></body></html>`;
const header = `<div class="hdr"><span class="logo">${ic('dumbbell', 26)}</span>Tom's Gym</div>`;
const tabs = (on, six = false) => {
  const t = six ? [['home','Home'],['dumbbell','Lift'],['dot','Bowl'],['flag','Golf'],['trophy','Champions'],['user','Me']] : [['home','Home'],['dumbbell','Lift'],['trophy','Champions'],['user','Me']];
  return `<nav class="tabs" style="grid-template-columns:repeat(${t.length},1fr)">${t.map(([k,l]) => `<div class="tab ${l===on?'on':''}">${ic(k,20)}<span>${l}</span></div>`).join('')}</nav>`;
};
const stickyRecord = `<div class="sticky" data-testid="mobile-upload-cta"><div class="ctarow"><button class="cta primary" data-testid="mobile-upload-cta-button" data-mode="record"><span class="recdot"></span>Record now</button><button class="cta more" data-testid="upload-more-options">More options</button></div></div>`;

// ---------- recorder ----------
const REC_CSS = `
.rec{position:absolute;inset:0;background:#000;display:flex;flex-direction:column}
.video{position:relative;flex:1;min-height:0;overflow:hidden;container-type:size}
.cam{position:absolute;inset:0}
.cam.up{background:
 linear-gradient(180deg,rgba(0,0,0,0) 0 60%,rgba(0,0,0,0) 60%),
 linear-gradient(90deg,transparent 0 6%,#111 6% 16%,transparent 16% 40%,#6b5a8a 40% 50%,transparent 50% 64%,#05300a 64% 76%,transparent 76%) 0 57%/100% 9% no-repeat,
 linear-gradient(180deg,#ffffff 0 22%,#f8fafc 22% 27%,#d4fc4a 27% 38%,#8f8a52 38% 48%,#22c55e 48% 50%,#57f75a 50% 70%,#91d470 70% 73%,#6db04f 73% 100%);}
.cam.up::after{content:"";position:absolute;right:0;top:0;width:38%;height:100%;background:linear-gradient(180deg,#fefce8 0 8%,#ffffff 8% 52%,#eae1ea 52% 60%,#fffd9a 60% 100%)}
.cam.side{background:
 linear-gradient(90deg,#ffffff 0 20%,#f1f5f9 20% 24%,#fde047 24% 36%,#a3a35a 36% 44%,#16a34a 44% 46%,#4ade80 46% 66%,#bef264 66% 72%,#65a30d 72% 100%);}
.cam.side::after{content:"";position:absolute;left:0;right:0;top:0;height:34%;background:linear-gradient(90deg,#ffffff 0 30%,#fef9c3 30% 55%,#ffffff 55% 80%,#e2e8f0 80%)}
.cam.side::before{content:"";position:absolute;left:52%;top:40%;width:22%;height:26%;background:#1f2937;z-index:1;border-radius:6px}
.topbar{position:absolute;top:0;left:0;right:0;display:flex;align-items:center;justify-content:space-between;padding:16px;z-index:3}
.rbtn{width:44px;height:44px;border-radius:50%;background:rgba(0,0,0,.5);display:grid;place-items:center;color:#fff}
.rbtn.off{opacity:.4}
.bottom{padding:20px 24px 22px;display:flex;flex-direction:column;align-items:center;gap:10px;background:#000;flex:none}
.recbtn{width:64px;height:64px;border-radius:50%;border:4px solid #fff;display:grid;place-items:center}
.recbtn i{display:block;width:48px;height:48px;border-radius:50%;background:#dc2626}
.recbtn i.sq{width:24px;height:24px;border-radius:3px}
.hint{font-size:12px;color:rgba(255,255,255,.7);text-align:center}
.ctx{font-size:13px;font-weight:600;color:#fff;text-align:center;line-height:1.35}
.ctx span{color:rgba(255,255,255,.6);font-weight:500}
/* ---- the timer, exactly as specified ---- */
.recorder-timer{position:absolute;left:50%;top:50%;width:max-content;white-space:nowrap;transform:translate(-50%,-50%) rotate(var(--turn,0deg));transition:transform 180ms ease-out;
 font-family:Roboto,system-ui,sans-serif;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:0;line-height:.86;text-align:center;color:#fff;
 padding:.06em .14em .02em;border-radius:.12em;background:rgba(0,0,0,.6);text-shadow:0 0 .03em #000;pointer-events:none;z-index:2}
.recorder-timer[data-layout="stack"]{font-size:min(60cqw,calc((100cqh - 140px) / 1.8))}
.recorder-timer[data-layout="line"]{font-size:min(60cqw,calc((100cqh - 16px) / var(--run)))}
.recorder-timer .ln{display:block}
.recorder-timer .rd{position:absolute;top:.05em;left:.05em;width:.08em;height:.08em;border-radius:50%;background:#ef4444;box-shadow:0 0 0 .012em rgba(0,0,0,.7)}
.recorder-timer[data-phase="ready"]{background:transparent;color:transparent;-webkit-text-stroke:max(2px,.012em) rgba(255,255,255,.85);text-shadow:none;filter:drop-shadow(0 0 1.5px rgba(0,0,0,.95))}
.recorder-timer[data-phase="ready"] .rd{display:none}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
`;
const timer = ({ m, s, turn, phase }) => {
  const line = turn === 90 || turn === 270;
  const text = `${m}:${String(s).padStart(2, '0')}`;
  const run = m >= 10 ? 2.86 : 2.29;
  const inner = line
    ? `<span class="ln">${text}</span>`
    : `<span class="ln">${String(m).padStart(2, '0')}</span><span class="ln">${String(s).padStart(2, '0')}</span>`;
  const deg = turn === 270 ? -90 : turn;
  return `<div class="recorder-timer" data-testid="recorder-timer" data-phase="${phase}" data-turn="${turn}" data-layout="${line ? 'line' : 'stack'}" aria-hidden="true" style="--turn:${deg}deg;--run:${run}"><i class="rd"></i>${inner}</div><span class="sr" data-testid="recorder-clock" role="timer">${text}</span>`;
};
const recorder = ({ phase, m = 0, s = 0, turn = 0, cam = 'up' }) => `
<div class="rec" data-testid="in-app-recorder" role="dialog" aria-label="Record a video">
  <div class="video"><div class="cam ${cam}"></div>${timer({ m, s, turn, phase })}</div>
  <div class="topbar"><div class="rbtn" data-testid="recorder-cancel" aria-label="Close the recorder">${ic('x', 24)}</div><div class="rbtn ${phase === 'ready' ? '' : 'off'}" data-testid="recorder-flip" aria-label="Switch camera">${ic('refresh', 20)}</div></div>
  <div class="bottom">
    ${phase === 'ready'
      ? `<div class="recbtn" data-testid="recorder-record" aria-label="Start recording"><i></i></div><p class="hint">Tap to start recording.</p><p class="ctx" data-testid="recorder-context">The 100 Club <span>· Automatic</span></p>`
      : `<div class="recbtn" data-testid="recorder-stop" aria-label="Stop and upload"><i class="sq"></i></div><p class="hint">Tap to stop. Your video uploads straight away.</p>`}
  </div>
</div>`;

const files = {};
files['R1-recorder-ready'] = page('R1 recorder ready', recorder({ phase: 'ready', cam: 'up' }), REC_CSS);
files['R2-recording-upright'] = page('R2 recording upright', recorder({ phase: 'recording', m: 1, s: 12, turn: 0, cam: 'up' }), REC_CSS);
files['R3-recording-left-edge-down'] = page('R3 recording, phone on its left edge', recorder({ phase: 'recording', m: 1, s: 42, turn: 90, cam: 'side' }), REC_CSS);
files['R4-recording-right-edge-down'] = page('R4 recording, phone on its right edge', recorder({ phase: 'recording', m: 4, s: 7, turn: 270, cam: 'side' }), REC_CSS);
files['R5-recording-10-00'] = page('R5 recording at 10:00, on its left edge', recorder({ phase: 'recording', m: 10, s: 0, turn: 90, cam: 'side' }), REC_CSS);

// ---------- challenge page ----------
const ring = () => {
  const C = 2 * Math.PI * 34; const segs = [['#5b9cff', 151.5], ['#4ade80', 77], ['#fbbf24', 33]]; const tot = 261.5; let st = 0;
  const arcs = segs.map(([c, v]) => { const f = v / tot; const a = `<circle cx="42" cy="42" r="34" fill="none" stroke="${c}" stroke-width="9" stroke-dasharray="${Math.max(0, f * C - 1.5)} ${C}" stroke-dashoffset="${-st * C}"/>`; st += f; return a; }).join('');
  return `<div style="position:relative;width:104px;height:104px;flex:none"><svg viewBox="0 0 84 84" width="104" height="104" style="transform:rotate(-90deg)"><circle cx="42" cy="42" r="34" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="9"/>${arcs}</svg><div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1"><b style="font-size:14px;font-variant-numeric:tabular-nums">261.5 / 225</b><span style="margin-top:4px;font-size:9.5px;font-weight:600;letter-spacing:.08em;color:rgba(255,255,255,.6)">LIFTS</span></div></div>`;
};
const challengeTop = `
<div class="back">${ic('arrowL', 16)}Back to Challenges</div>
<span class="spill"><i></i>Ongoing · ends Sun 27 Dec</span>
<h1 class="t">The 100 Club</h1>
<p class="desc">100 lifts a week. Situps, pushups, squats or planks. Hit it and the bar rises.</p>
<p class="note">Every rep is a lift (sloppy situps count half) and every 10 s of plank is one. Hit the weekly quota for +50 and next week's goes up 25; miss it and it resets to 100. +25 extra for each lift type you log that week where nobody logs more, up to +100; any mix counts toward the quota.</p>
<div class="joined"><span><i class="av" style="background:#f5d0a9"></i><i class="av" style="background:#c4b5fd"></i><i class="av" style="background:#fde68a"></i></span><span style="margin-left:14px">5 joined</span></div>
<div class="hero">
  <div class="eyebrow">Weekly quota</div>
  <div class="wl">Week 6 of 8 · 1 day left</div>
  <div style="display:flex;align-items:center;gap:16px;margin-top:14px">${ring()}
    <div style="font-size:13px;display:flex;flex-direction:column;gap:4px"><div style="font-weight:500;color:rgba(255,255,255,.8)">Quota met — the bar rises next week.</div><div style="font-weight:600;color:#fcd34d">🔥 6-week streak</div></div></div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 16px;margin-top:14px;font-size:13px;font-variant-numeric:tabular-nums">
    ${[['Situp', '#5b9cff', '151.5'], ['Pushup', '#4ade80', '77'], ['Squat', '#a1a1aa', '0'], ['Plank', '#fbbf24', '33']].map(([t, c, n]) => `<div style="display:flex;align-items:center;gap:8px;min-height:28px;${n === '0' ? 'color:rgba(255,255,255,.55)' : ''}"><i style="width:10px;height:10px;border-radius:3px;background:${n === '0' ? 'rgba(255,255,255,.22)' : c}"></i><span style="flex:1;font-weight:600">${t}</span><b>${n}</b></div>`).join('')}
  </div>
</div>`;
files['C1-challenge-one-tap'] = page('C1 challenge page, one tap', `${header}<main class="content">${challengeTop}</main>${stickyRecord}${tabs('Lift')}`);
files['C2-challenge-uploading'] = page('C2 challenge page while a take uploads', `${header}<main class="content">${challengeTop}</main>
<div class="sticky" data-testid="mobile-upload-cta"><div class="progress" data-testid="quick-upload-progress" role="progressbar" aria-valuenow="42" aria-valuemin="0" aria-valuemax="100"><div class="fill" style="width:42%"></div><span>Uploading 42% · keep this page open</span></div></div>${tabs('Lift')}`);

const FORM_CSS = `
.form{margin-top:8px;border-radius:8px;padding:24px;background:rgba(59,130,246,.05);border:1px solid rgba(59,130,246,.1)}
.form h2{display:flex;align-items:center;gap:12px;font-size:20px;font-weight:600;margin-bottom:16px}
.form h2 span{padding:8px;border-radius:8px;background:rgba(59,130,246,.1);color:#3b82f6;display:grid}
.lbl{display:block;font-size:14px;font-weight:500;margin-bottom:4px}
.inp{height:40px;border-radius:8px;border:1px solid #27272a;background:#09090b;padding:0 12px;display:flex;align-items:center;font-size:14px;color:#71717a;justify-content:space-between}
.inp.focus{border-color:transparent;box-shadow:0 0 0 2px #fafafa}
.help{font-size:12px;color:#a1a1aa;margin-top:4px;line-height:1.4}
.help.app{color:#9fc2ff}
.fld{margin-bottom:16px}
.cb{display:flex;gap:10px;align-items:flex-start;font-size:14px}
.cb i{width:16px;height:16px;border-radius:4px;border:1px solid #fafafa;flex:none;margin-top:2px}
.vid{border:2px dashed #27272a;border-radius:8px;padding:14px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
.vb{display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border-radius:8px;font-size:14px}
.vb.p{background:#fafafa;color:#18181b}.vb.o{border:1px solid #27272a}
.sub{margin-top:16px;height:48px;border-radius:8px;background:#3b82f6;opacity:.5;display:grid;place-items:center;font-weight:500}
`;
files['C3-challenge-no-email'] = page('C3 the button when the app does not know the email', `${header}<main class="content" style="padding-top:12px">
<div class="board"><div style="display:flex;align-items:center;gap:12px;padding:12px 14px;background:rgba(47,123,246,.08)"><b style="color:#9fc2ff">?</b><span style="width:32px;height:32px;border-radius:50%;background:#2f7bf6;display:grid;place-items:center;font-size:11px;font-weight:700">YOU</span><div><div style="font-size:14px;font-weight:600;color:#7fb0ff">Find your profile</div><div style="font-size:12px;color:#93b4e8">This device doesn't know who you are yet</div></div></div></div>
<div class="form">
 <h2><span>${ic('upload', 20)}</span>Upload Your Lift</h2>
 <div class="fld"><label class="lbl">Your Email</label><div class="inp focus">Enter your email</div><p class="help app" data-testid="quick-record-email-hint">Add your email once. After that, Record now opens the camera in one tap.</p></div>
 <div class="fld"><label class="lbl">Lift Type</label><div class="inp" style="color:#fafafa">Automatic ${ic('chevD', 16)}</div><p class="help">We'll work out the lift from your video. You can change it after.</p></div>
 <div class="fld cb"><i></i><div>Delete my video after analysis<p class="help">We'll analyse it, keep only your score, and email you when the video is gone.</p></div></div>
 <div class="fld"><label class="lbl">Video</label><div class="vid"><span class="vb p">${ic('video', 16)}Record now</span><span class="vb o">${ic('folder', 16)}Choose existing video</span></div></div>
</div></main>
<div class="sticky" data-testid="mobile-upload-cta"><button class="cta primary" style="width:100%" data-testid="mobile-upload-cta-button" data-mode="form">${ic('upload', 16)}Log this week's lifts</button></div>${tabs('Lift')}`, FORM_CSS);

// ---------- week uploads ----------
const ET = (iso) => new Date(new Date(iso).getTime() - 5 * 3600e3);
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLbl = (d) => `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
const tLbl = (d) => { const h = d.getUTCHours(); return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const COL = { Situp: '#5b9cff', Pushup: '#4ade80', Plank: '#fbbf24', Squat: '#a1a1aa' };
const weekUps = (pid) => lifts.filter((l) => l.participant_id.startsWith(pid) && l.created_at >= '2026-12-07T05').sort((a, b) => b.created_at.localeCompare(a.created_at));
// Illustrative per-upload counts (the saved data has no analysis results): split each type's real weekly total across its uploads.
const share = (ups, byType, plankSec) => {
  const out = {};
  for (const [t, total] of Object.entries(byType)) {
    const us = ups.filter((u) => u.lift_type === t); if (!us.length) continue;
    const step = t === 'Situp' ? 0.5 : 1; let left = total;
    us.forEach((u, i) => { const v = i === us.length - 1 ? left : Math.round(total / us.length / step) * step + (i % 2 ? -step : 0); out[u.id] = { lifts: v }; left -= v; });
    if (t === 'Plank') us.forEach((u, i) => { out[u.id].sec = (plankSec / us.length + (i % 2 ? -1.7 : 1.3)).toFixed(1); });
  }
  return out;
};
const upRow = (u, c, st = {}) => {
  const d = ET(u.created_at); const deleted = st.deleted ?? u.video_deleted; const col = COL[u.lift_type];
  const right = st.status ? `<span class="st">${st.status}</span>` : `<span class="n">+${c.lifts}</span>`;
  const inner = `<span class="chip" style="background:${col}22;border-color:${col}55">${deleted ? `<span style="color:${col}">${ic('videoOff', 16)}</span>` : `<b style="background:${col}"></b>`}</span><span class="mid"><span class="nm">${u.lift_type}${u.lift_type === 'Plank' && c.sec && !st.status ? `<em>${c.sec} s</em>` : ''}</span><span class="tm">${tLbl(d)}${deleted ? ' · video deleted' : ''}</span></span>${right}${deleted ? '' : `<span class="go">${ic('arrowR', 16)}</span>`}`;
  return deleted ? `<div class="up" data-testid="week-upload-${u.id.slice(0, 8)}" data-status="${st.key ?? 'counted'}" data-link="false">${inner}</div>` : `<a class="up" href="#" data-testid="week-upload-${u.id.slice(0, 8)}" data-status="${st.key ?? 'counted'}">${inner}</a>`;
};
const days = (ups, counts, states = {}) => {
  let html = '', cur = '';
  for (const u of ups) { const dl = dayLbl(ET(u.created_at)); if (dl !== cur) { html += `<div class="day">${dl}</div>`; cur = dl; } html += upRow(u, counts[u.id] ?? {}, states[u.id] ?? {}); }
  return html;
};
const rowOf = (name) => live.rows.find((r) => r.name === name);
const fmt = (n) => Number.isInteger(n) ? String(n) : n.toFixed(1);
const typesLine = (w) => Object.entries(w.by_type).filter(([, n]) => n > 0).map(([t, n]) => t === 'Plank' ? `Plank ${fmt(n)} (${fmt(Math.round(w.plank_seconds * 10) / 10)} s)` : `${t} ${fmt(n)}`).join(' · ');
const weekTable = (row, openIdx, panel, from = 1) => `
<table class="tbl" data-testid="week-table"><thead><tr><th>Week</th><th>Quota</th><th>Lifts</th><th>Met</th><th>Bonuses</th><th style="text-align:right">Points</th><th style="width:26px"></th></tr></thead><tbody>
${row.weeks.filter((w) => w.index >= from).map((w) => { const isLive = w.index === 6; const open = w.index === openIdx; return `
<tr class="wk ${open ? 'open' : ''}" data-testid="week-row-${w.index}" aria-expanded="${open}"><td style="font-weight:600">${w.index}${isLive ? '<span style="margin-left:6px;font-size:10px;font-weight:600;color:#7fb0ff">NOW</span>' : ''}</td><td>${w.quota}</td><td>${fmt(w.lifts)}</td><td>${w.met ? '<span style="color:#4ade80">✓</span>' : '<span style="color:rgba(255,255,255,.35)">—</span>'}</td><td>${w.bonuses.length ? w.bonuses.join(', ') : '—'}</td><td style="text-align:right;font-weight:600">${w.points}</td><td><span class="chev" data-testid="week-toggle-${w.index}">${ic(open ? 'chevU' : 'chevD', 16)}</span></td></tr>
<tr class="types"><td colspan="7" data-testid="week-types-${w.index}">${typesLine(w)}</td></tr>
${open ? `<tr><td colspan="7" style="padding:0"><div class="panel" data-testid="week-uploads">${panel}</div></td></tr>` : ''}`; }).join('')}
</tbody></table>`;
const podiumSlice = (on) => `
<div style="display:flex;align-items:flex-end;gap:10px;height:70px;margin-top:-6px">
 <div style="flex:1;height:52px;border-radius:10px 10px 0 0;border:1px solid rgba(255,255,255,.15);background:linear-gradient(#2a2d33,#111)"></div>
 <div style="flex:1;height:70px;border-radius:10px 10px 0 0;border:1px solid rgba(251,191,36,.3);background:linear-gradient(#3a3216,#151208)"></div>
 <div style="flex:1;height:40px;border-radius:10px 10px 0 0;border:1px solid rgba(251,146,60,.25);background:linear-gradient(#3a2419,#140c08)"></div></div>
<div class="chips">${[['caleb.li.larson'], ['Toka'], ['amanda']].map(([n]) => `<span class="pchip ${n === on ? 'on' : ''}"><b>${n}</b>· weeks ${n === on ? '▴' : '▾'}</span>`).join('')}</div>`;

const toka = rowOf('Toka');
const tUps = weekUps('7844e26d');
const tCounts = share(tUps, toka.weeks[5].by_type, 349.5);
const sum = (ids, cs) => ids.reduce((a, id) => a + (cs[id]?.lifts ?? 0), 0);
const okSum = sum(tUps.map((u) => u.id), tCounts);
files['W1-athlete-opened'] = page('W1 athlete opened on the board', `${header}<main class="content" style="padding-top:8px">${podiumSlice('Toka')}<div class="board">${weekTable(toka, null, '')}</div></main>${stickyRecord}${tabs('Lift')}`);
files['W2-week-uploads-agree'] = page('W2 a week opened, check agrees', `${header}<main class="content" style="padding-top:8px"><div class="board">${weekTable(toka, 6, `<div class="check ok" data-testid="week-check-6" data-state="same">${ic('check', 16)}<span>Uploads add up to ${fmt(okSum)}, same as the board</span></div>${days(tUps, tCounts)}`, 4)}</div></main>${stickyRecord}${tabs('Lift')}`);
const badId = tUps.find((u) => u.lift_type === 'Pushup' && u.created_at.startsWith('2026-12-11')).id;
const badSum = okSum - tCounts[badId].lifts;
files['W3-week-uploads-disagree'] = page('W3 a week opened, check disagrees', `${header}<main class="content" style="padding-top:8px"><div class="board">${weekTable(toka, 6, `<div class="check bad" data-testid="week-check-6" data-state="differs">${ic('alert', 16)}<span>Board says ${fmt(toka.weeks[5].lifts)}, uploads add up to ${fmt(badSum)}<small>1 upload not counted here: pick lift type</small></span></div>${days(tUps.slice(0, 9), tCounts, { [badId]: { status: 'pick lift type', key: 'pick-lift' } })}`, 5)}</div></main>${stickyRecord}${tabs('Lift')}`);
const caleb = rowOf('caleb.li.larson');
const cUps = weekUps('b7bb417c');
const cCounts = share(cUps, caleb.weeks[5].by_type, 366.1);
const cStates = {}; cUps.slice(0, 3).forEach((u, i) => { cStates[u.id] = i === 0 ? { status: 'analysing', key: 'analysing', deleted: false } : { status: 'loading…', key: 'loading' }; });
files['W4-week-uploads-loading-deleted'] = page('W4 loading, analysing, deleted video', `${header}<main class="content" style="padding-top:8px"><div class="board">${weekTable(caleb, 6, `<div class="check wait" data-testid="week-check-6" data-state="loading"><span class="spin"></span><span>Adding up… ${cUps.length - 2} of ${cUps.length} loaded<small>1 still analysing</small></span></div>${days(cUps.slice(0, 9), cCounts, cStates)}`, 5)}</div></main>${stickyRecord}${tabs('Lift')}`);

// ---------- Home + Lift ----------
const HOME_CSS = `
.todo{display:flex;flex-direction:column;gap:10px;margin-top:28px}
.todo h2{font-size:12px;letter-spacing:.16em;text-transform:uppercase;color:#a1a1aa;text-align:center;font-weight:400;margin-bottom:4px}
.row{display:flex;align-items:center;gap:12px;border-radius:16px;padding:10px 10px 10px 12px;background:rgba(39,39,42,.3);border:1px solid rgba(255,255,255,.1);min-height:68px}
.row .ch{width:44px;height:44px;border-radius:12px;background:rgba(51,120,246,.1);color:#3378f6;display:grid;place-items:center;flex:none}
.row .tt{flex:1;min-width:0;font-weight:500;font-size:16px;line-height:1.25;color:#fafafa;text-decoration:none;display:block}
.row .pl{display:inline-block;font-size:11px;font-weight:600;padding:2px 8px;margin-top:3px;border-radius:999px;background:rgba(51,120,246,.1);color:#3378f6}
.ab{width:44px;height:44px;border-radius:12px;display:grid;place-items:center;flex:none}
.ab.p{background:#3378f6;color:#fff}.ab.s{border:1px solid #27272a;color:rgba(250,250,250,.8)}
.hub{text-align:center;padding-top:32px}
.hub .bx{width:56px;height:56px;border-radius:16px;background:rgba(51,120,246,.1);color:#3378f6;display:grid;place-items:center;margin:0 auto 8px}
.hub h1{font-size:30px;font-weight:600;margin-bottom:8px}
.hub p.sb{color:#a1a1aa;font-size:16px;line-height:1.5;margin-bottom:32px}
.rc{display:flex;align-items:center;gap:12px;padding:16px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(39,39,42,.3);text-align:left;min-height:56px}
.rc .lb{flex:1;font-size:16px;font-weight:500}
.rc .op{font-size:14px;color:#a1a1aa;display:flex;align-items:center;gap:4px}
.big{display:flex;align-items:center;gap:16px;padding:24px;border-radius:16px;background:#3378f6;text-align:left;margin:12px 0 32px}
`;
files['H1-home-row'] = page('H1 Home row for the club, in the app', `${header}<main class="content"><section class="todo"><h2>Tonight's to-do</h2>
<div class="row"><span class="ch">${ic('dot')}</span><span class="tt">Snap tonight's bowling recap</span><span class="ab p">${ic('camera')}</span><span class="ab s">${ic('folder')}</span></div>
<div class="row"><span class="ch">${ic('dot')}</span><span class="tt">Snap a bowling game</span><span class="ab p">${ic('camera')}</span><span class="ab s">${ic('folder')}</span></div>
<div class="row" data-testid="home-club-row"><span class="ch">${ic('trophy')}</span><a class="tt" href="#" data-testid="home-club-open">The 100 Club<br><span class="pl">261.5 / 225 · 1 day left</span></a><a class="ab p" href="#" data-testid="home-club-record" aria-label="Record for The 100 Club">${ic('video')}</a></div>
<div class="row"><span class="ch">${ic('flag')}</span><span class="tt">Snap a golf scorecard</span><span class="ab p">${ic('arrowR')}</span></div>
<div class="row"><span class="ch">${ic('dumbbell')}</span><span class="tt">Log a lift</span><span class="ab p">${ic('arrowR')}</span></div>
</section></main>${tabs('Home', true)}`, HOME_CSS);
files['H1-lift-tab-link'] = page('H1 Lift tab link for the club, in the app', `${header}<main class="content"><div class="hub"><div class="bx">${ic('dumbbell', 32)}</div><h1>Lift</h1><p class="sb">Upload a lifting video and get AI-graded, annotated feedback on every rep.</p>
<div class="rc" data-testid="lift-club-record"><span style="color:#3378f6">${ic('video')}</span><span class="lb">The 100 Club</span><span class="op">Record ${ic('arrowR', 14)}</span></div>
<div class="big"><span>${ic('upload', 28)}</span><div style="flex:1"><div style="font-size:18px;font-weight:600">Upload a lift</div><div style="font-size:14px;opacity:.8">Squat, bench, deadlift, curl — get per-rep grades in minutes.</div></div>${ic('arrowR', 24)}</div>
<div style="display:flex;flex-direction:column;gap:10px">
<div class="rc"><span style="color:#3378f6">${ic('crown')}</span><span class="lb">Hall of Champions</span><span class="op">Open ${ic('arrowR', 14)}</span></div>
<div class="rc"><span style="color:#3378f6">${ic('flame')}</span><span class="lb">Challenges</span><span class="op">Open ${ic('arrowR', 14)}</span></div>
<div class="rc"><span style="color:#3378f6">${ic('dumbbell')}</span><span class="lb">My lifts</span><span class="op">Open ${ic('arrowR', 14)}</span></div></div></div></main>${tabs('Lift', true)}`, HOME_CSS);

for (const [k, v] of Object.entries(files)) fs.writeFileSync(`${OUT}/${k}.html`, v);
console.log(JSON.stringify({ files: Object.keys(files), okSum, badSum, tUps: tUps.length, cUps: cUps.length, tCounts: Object.values(tCounts).map((c) => c.lifts) }));

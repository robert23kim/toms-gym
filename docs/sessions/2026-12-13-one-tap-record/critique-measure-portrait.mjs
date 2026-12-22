import { createRequire } from 'node:module';
const require = createRequire('/Users/toka/code/toms_gym/frontend/package.json');
const { chromium } = require('playwright');
const D = '/Users/toka/code/toms_gym/docs/sessions/2026-12-13-one-tap-record/design';
const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const resize = async (w, h) => page.evaluate(async ({ w, h }) => {
  for (const el of [document.documentElement, document.body, document.querySelector('.frame')]) { el.style.width = w + 'px'; el.style.height = h + 'px'; }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
}, { w, h });
const measure = (opts) => page.evaluate(async ({ strip, landscapeRun }) => {
  const bottom = document.querySelector('.bottom'); bottom.style.boxSizing = 'border-box'; bottom.style.height = strip + 'px';
  const t = document.querySelector('[data-testid=recorder-timer]');
  if (landscapeRun) { t.style.transform = 'translate(-50%,-50%) rotate(0deg)'; t.style.fontSize = `min(calc((100cqh - 16px) / .94), calc((100cqw - 16px) / ${landscapeRun}))`; }
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const rect = (el) => { const b = el.getBoundingClientRect(); return { x: +b.left.toFixed(1), y: +b.top.toFixed(1), r: +b.right.toFixed(1), b: +b.bottom.toFixed(1) }; };
  const cs = getComputedStyle(t); const fontPx = parseFloat(cs.fontSize);
  const c = document.createElement('canvas').getContext('2d'); c.font = `700 ${fontPx}px ${cs.fontFamily}`;
  const m = c.measureText('1'); const tb = rect(t); const video = rect(document.querySelector('.video'));
  const over = (a, b) => a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;
  const btns = ['recorder-cancel', 'recorder-flip', 'recorder-stop', 'recorder-record'].map((id) => [id, document.querySelector(`[data-testid=${id}]`)]).filter(([, e]) => e).map(([id, e]) => [id, rect(e)]);
  return { loaded: document.fonts.check(`700 ${fontPx}px Roboto`), fontPx: +fontPx.toFixed(1), glyph1: +(m.actualBoundingBoxAscent + m.actualBoundingBoxDescent).toFixed(1), box: tb, video, inVideo: tb.x >= video.x - .5 && tb.r <= video.r + .5 && tb.y >= video.y - .5 && tb.b <= video.b + .5, hits: btns.filter(([, b]) => over(tb, b)).map(([id]) => id), btns: Object.fromEntries(btns) };
}, opts);
const phones = [
  ['6.1in 20:9, WebView 360x708 (3-button nav)', 360, 708, 63.58], ['6.1in 20:9, WebView 360x734 (emulator)', 360, 734, 63.58],
  ['6.1in 19.5:9, WebView 360x714', 360, 714, 64.92], ['6.7in 20:9, WebView 412x849', 412, 849, 69.84], ['6.7in 19.5:9, WebView 412x826', 412, 826, 71.31],
  ['6.1in 20:9 display-size large, 320x652', 320, 652, 63.58], ['canary mock 390x844', 390, 844, 68.9],
];
console.log('PORTRAIT UI, real 140 px strip (170 in ready)');
for (const [name, w, h, mm] of phones) for (const f of ['R1-recorder-ready', 'R2-recording-upright', 'R3-recording-left-edge-down', 'R5-recording-10-00']) {
  await page.goto('file://' + D + '/' + f + '.html'); await page.evaluate(() => document.fonts.ready); await resize(w, h);
  const r = await measure({ strip: f.startsWith('R1') ? 170 : 140 });
  console.log([name, f.slice(0, 2), 'loaded=' + r.loaded, 'font=' + r.fontPx, 'glyph1=' + r.glyph1 + 'px', (r.glyph1 * mm / w).toFixed(1) + 'mm', 'videoH=' + (r.video.b - r.video.y), 'box=' + JSON.stringify(r.box), 'inVideo=' + r.inVideo, 'hits=' + (r.hits.join('+') || '-')].join(' | '));
}
console.log('LANDSCAPE UI formula, real 140 px strip under the video');
for (const [name, w, h, mmPerPx] of [['6.1in no system bars 800x360', 800, 360, 141.3 / 800], ['6.1in status 24 + gesture 24: 800x312', 800, 312, 141.3 / 800], ['6.1in status 24, 3-button at side: 752x336', 752, 336, 141.3 / 800], ['6.7in status 24 + gesture 24: 915x364', 915, 364, 155.2 / 915]]) for (const [f, run] of [['R3-recording-left-edge-down', 2.29], ['R5-recording-10-00', 2.86]]) {
  await page.goto('file://' + D + '/' + f + '.html'); await page.evaluate(() => document.fonts.ready); await resize(w, h);
  const r = await measure({ strip: 140, landscapeRun: run });
  console.log([name, f.slice(0, 2), 'font=' + r.fontPx, 'glyph1=' + r.glyph1 + 'px', (r.glyph1 * mmPerPx).toFixed(1) + 'mm', 'video=' + (r.video.r - r.video.x) + 'x' + (r.video.b - r.video.y), 'box=' + JSON.stringify(r.box), 'inVideo=' + r.inVideo, 'hits=' + (r.hits.join('+') || '-')].join(' | '));
}
console.log('CHIPS + WEEK TABLE');
for (const w of [390, 360]) {
  await page.goto('file://' + D + '/W1-athlete-opened.html'); await page.evaluate(() => document.fonts.ready); await resize(w, 844);
  const chips = await page.evaluate(() => [...document.querySelectorAll('.pchip')].map((el) => { const b = el.getBoundingClientRect(); return { t: el.textContent.trim().slice(0, 14), x: Math.round(b.left), r: Math.round(b.right), y: +b.top.toFixed(1), b: +b.bottom.toFixed(1), h: +b.height.toFixed(1), hitTop: +(b.top - 10).toFixed(1), hitBottom: +(b.bottom + 10).toFixed(1) }; }));
  console.log(w, JSON.stringify(chips));
  await page.goto('file://' + D + '/W4-week-uploads-loading-deleted.html'); await page.evaluate(() => document.fonts.ready); await resize(w, 844);
  const tbl = await page.evaluate(() => {
    const row = document.querySelector('[data-testid=week-row-6]'); const cell = row.children[4];
    const before = { rowH: Math.round(row.getBoundingClientRect().height), tblW: document.querySelector('.tbl').scrollWidth, wrapW: document.querySelector('.tbl').parentElement.clientWidth };
    cell.innerHTML = '<span style="color:rgba(252,211,77,.8)">Situp, Pushup, Squat, Plank · locks Sun</span>';
    const after = { rowH: Math.round(row.getBoundingClientRect().height), tblW: document.querySelector('.tbl').scrollWidth, wrapW: document.querySelector('.tbl').parentElement.clientWidth, cellW: Math.round(cell.getBoundingClientRect().width), lines: Math.round(cell.firstChild.getClientRects().length) };
    const rows = [...document.querySelectorAll('tr.wk')].map((r) => Math.round(r.getBoundingClientRect().height));
    const up = [...document.querySelectorAll('[data-testid^=week-upload-]')].slice(0, 6).map((r) => { const b = r.getBoundingClientRect(); return `${r.tagName} ${Math.round(b.width)}x${Math.round(b.height)} link=${r.dataset.link ?? (r.tagName === 'A')}`; });
    return { before, after, rows, up };
  });
  console.log(w, JSON.stringify(tbl));
}
await browser.close();

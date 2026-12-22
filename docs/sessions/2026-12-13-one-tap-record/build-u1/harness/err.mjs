import { createRequire } from "module";
import path from "path";
const require = createRequire("/Users/toka/code/toms_gym/frontend/package.json");
const { chromium } = require("playwright");
const dir = path.dirname(new URL(import.meta.url).pathname);
const browser = await chromium.launch();
for (const [w, h] of [[390, 844], [800, 312]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await page.goto(`file://${dir}/index.html?err=1`);
  await page.waitForSelector('[data-testid="recorder-error"]');
  const m = await page.evaluate(() => {
    const strip = document.querySelector('[data-testid="recorder-controls"]').getBoundingClientRect();
    const btn = document.querySelector('[data-testid="recorder-use-camera-app"]').getBoundingClientRect();
    const msg = document.querySelector('[data-testid="recorder-error"]').getBoundingClientRect();
    return { strip: [strip.x, strip.y, strip.width, strip.height], btn: [btn.x, btn.y, btn.width, btn.height], msg: [msg.x, msg.y, msg.width, msg.height], timer: !!document.querySelector('[data-testid="recorder-timer"]') };
  });
  console.log(w, h, JSON.stringify(m));
  await page.screenshot({ path: `${process.argv[2]}/error-${w}x${h}.png` });
  await page.close();
}
await browser.close();

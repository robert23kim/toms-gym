import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(new URL('../../package.json', import.meta.url));
const { chromium } = require('@playwright/test');

const [jobsPath] = process.argv.slice(2);
if (!jobsPath) {
  console.error('usage: node scripts/brand/render.mjs <work>/jobs.json');
  process.exit(2);
}
const jobs = JSON.parse(readFileSync(jobsPath, 'utf8'));
const browser = await chromium.launch({ headless: true });
let bad = 0;
for (const job of jobs) {
  const ctx = await browser.newContext({ viewport: { width: job.width, height: job.height }, deviceScaleFactor: 1 });
  await ctx.route((u) => u.protocol !== 'file:', (r) => r.abort());
  const page = await ctx.newPage();
  await page.goto(pathToFileURL(job.html).href);
  await page.evaluate(() => document.fonts.ready);
  const loaded = await page.evaluate(() =>
    [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.weight} ${f.family.replace(/"/g, '')}`),
  );
  const missing = job.faces.filter((face) => !loaded.includes(face));
  if (missing.length) {
    console.error(`${job.html}: font not loaded: ${missing.join(', ')}`);
    bad++;
  } else {
    const png = await page.screenshot({ omitBackground: job.omitBackground });
    for (const out of job.out) {
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, png);
    }
  }
  await ctx.close();
}
await browser.close();
console.log(`${jobs.length - bad} of ${jobs.length} rendered`);
process.exit(bad ? 1 : 0);

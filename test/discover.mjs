// Discover on each screen size, with every kind of card: node test/discover.mjs [output folder]
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'test-output', port = Number(process.env.PORT ?? 4185);
mkdirSync(out, { recursive: true });
await preview({ preview: { port } });
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
const check = (name, ok, seen = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : seen); if (!ok) process.exitCode = 1; };
const SIZES = { phone: [390, 844], small: [375, 667], mini: [744, 1133], landscape: [1133, 744], mac: [1440, 820] };
await Promise.all(Object.entries(SIZES).map(async ([name, [width, height]]) => {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'block' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // YouTube cannot be reached from here, so a stand-in shows where its player goes.
  await page.route('https://www.youtube.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<body style="background:#333;color:#fff;font:20px sans-serif">player<script>addEventListener("message",()=>parent.postMessage(JSON.stringify({info:{currentTime:83.4}}),"*"))</script>' }));
  await page.goto(`http://localhost:${port}/classic.html`);
  await page.waitForSelector('#card');
  const card = () => page.locator('.card').getAttribute('data-id');
  const fits = async (what) => check(`${name}: ${what} fits`, await page.evaluate(() => {
    const a = document.querySelector('.about'), wide = document.documentElement.scrollWidth <= innerWidth;
    return wide && a.scrollHeight <= a.clientHeight + 1;
  }), JSON.stringify(await page.evaluate(() => { const a = document.querySelector('.about'); return [a.scrollHeight, a.clientHeight, a.textContent]; })));
  const settle = async (was) => { await page.waitForFunction((w) => { const c = document.querySelector('.card'); return c && !c.style.opacity && c.dataset.id !== w; }, was, { timeout: 15000 }); await page.waitForTimeout(350); };
  await settle('');
  for (const mood of await page.locator('.picks button').evaluateAll((b) => b.slice(1).map((x) => x.dataset.id))) {
    await page.click(`[data-id=${mood}]`);
    await settle('');
    await page.waitForSelector(mood === 'video' ? '#tube' : '#card-play.on, #tube', { timeout: 15000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${out}/${name}-${mood}.png` });
    await fits(mood);
    if (mood !== 'video') check(`${name}: ${mood} shows its tab`, await page.waitForSelector('.notes #tab svg, .links', { timeout: 15000 }).then(() => true, () => false));
  }
  await page.waitForTimeout(500);
  await page.click('.mark');
  check(`${name}: the good part of a video is remembered`, (await page.locator('.mark').innerText()) === 'Starts at 1:23', await page.locator('.mark').innerText());
  let was = await card();
  await page.click('[data-act=favourite]');
  await settle(was);
  await page.click('[data-id=bends]');
  await settle(was);
  was = await card();
  await page.click('[data-act=later]');
  await settle(was);
  was = await card();
  const box = await page.locator('.about').boundingBox();
  await page.mouse.move(box.x + 60, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + 190, box.y + 65, { steps: 6 });
  await page.screenshot({ path: `${out}/${name}-swiping.png` });
  await page.mouse.up();
  await settle(was);
  await page.click('.tabs [data-act=today]');
  const rows = await page.locator('.lists .row').allInnerTexts();
  check(`${name}: kept, set aside and favourite cards are all in the collection`, rows.length === 3 && rows.some((r) => r.includes('Later')), rows.join(' | '));
  await page.screenshot({ path: `${out}/${name}-today.png` });
  await page.click('[data-s=favourite]');
  check(`${name}: favourites can be shown alone`, (await page.locator('.lists .row').count()) === 1);
  await page.click('.lists [data-act=open-video]');
  await page.waitForSelector('#tube');
  check(`${name}: a saved video opens at its good part`, (await page.locator('#tube').getAttribute('src')).includes('start=83'));
  check(`${name}: no errors`, !errors.length, errors.join());
  await context.close();
}));
await browser.close();
process.exit();

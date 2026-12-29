// Runs the built app at iPad mini size: node test/walkthrough.mjs [output folder]
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'test-output';
mkdirSync(out, { recursive: true });
const server = await preview({ preview: { port: Number(process.env.PORT ?? 4179) } });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 1133, height: 744 }, hasTouch: true, permissions: ['microphone'], deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
const text = (s) => page.locator(s).innerText();
const check = (name, ok, seen = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : seen); if (!ok) process.exitCode = 1; };

if (process.env.LINKED) await page.addInitScript(() => {
  // Stands in for the project link on claude.ai.
  const docs = { requests: {}, routines: {}, licks: {}, swipes: {}, videos: {} }, watch = {};
  window.fakeDb = docs;
  const snap = (c) => ({ docs: Object.entries(docs[c]).map(([id, d]) => ({ id, exists: true, data: () => d })) });
  window.fakeWrite = (c, id, d) => { docs[c][id] = d; watch[c]?.(snap(c)); };
  window.claude = { use: async () => ({
    doc: (p) => ({ set: async (v) => window.fakeWrite(...p.split('/'), JSON.parse(JSON.stringify(v))) }),
    collection: (c) => ({ get: async () => snap(c), onSnapshot: (f) => { watch[c] = f; f(snap(c)); return () => {}; } }),
  }) };
});
if (!process.env.VIDEOS) await page.route('**/videos.json', (r) => r.fulfill({ json: [] }));
await page.goto(`http://localhost:${process.env.PORT ?? 4179}/classic.html`);
await page.waitForSelector('.card h1');
check('the app opens on a card', true);
if (!process.env.LINKED) check('its tab is showing', await page.waitForSelector('.notes #tab svg', { timeout: 15000 }).then(() => true, () => false));
// Built licks have a backing part, which the practice checks need.
if (process.env.LINKED) await page.mouse.click(300, 300);
else await page.mouse.click(300, 300);
await page.waitForFunction(() => document.querySelector('#card-play')?.classList.contains('on'), null, { timeout: 15000 });
await page.waitForSelector('#wave canvas');
await page.waitForTimeout(500);
await shot('0-discover');
const names = [];
const next = async (act) => {
  const was = await text('.card h1');
  names.push(was);
  await act();
  await page.waitForFunction((w) => document.querySelector('.card h1') && document.querySelector('.card')?.style.opacity !== '0' && document.querySelector('#card-play')?.classList.contains('on'), was, { timeout: 15000 });
};
const box0 = await page.locator('#card').boundingBox();
const swipeCard = async (dx) => {
  await page.mouse.move(500, box0.y + 200);
  await page.mouse.down();
  await page.mouse.move(500 + dx * 0.6, box0.y + 210, { steps: 5 });
  if (dx > 0) await shot('0-swiping');
  await page.mouse.move(500 + dx, box0.y + 210, { steps: 3 });
  await page.mouse.up();
};
await next(() => swipeCard(300));
await next(() => swipeCard(-300));
await next(() => page.keyboard.press('ArrowRight'));
await next(() => page.keyboard.press('ArrowLeft'));
if (process.env.LINKED) {
  await page.evaluate(() => {
    window.fakeWrite('requests', 'r1', { text: 'singing lines', weights: { 'skill:melody': 2 }, at: Date.now() });
    window.fakeWrite('routines', 'x', { name: 'Before dinner', steps: [{ kind: 'timer', label: 'Long tones', minutes: 5 }, { kind: 'licks', label: 'Two at 70', count: 2, tempo: 70 }, { kind: 'licks', label: 'New key', count: 1, key: 'new' }], at: 1 });
  });
  await next(() => page.keyboard.press('ArrowLeft'));
  check('a request from the chat steers the next card', (await text('.card')).includes('You asked for singing lines'), await text('.card'));
  await shot('0-asked');
}
await page.click('.tabs [data-act=today]');
await page.waitForSelector('.go');
check('kept licks are in Practice', (await page.locator('.lists [data-act=practise]').count()) === 2, names.join());
await shot('1-today');
if (process.env.LINKED) {
  const sent = await page.evaluate(() => [Object.keys(window.fakeDb.swipes).length, Object.keys(window.fakeDb.licks).length]);
  check('swipes and licks reach the project', sent[0] === 5 && sent[1] === 2, sent.join());
  const told = await page.evaluate(() => Object.values(window.fakeDb.swipes).map((d) => d.data ?? d));
  check('every swipe says which lick it was', told.every((d) => d.verdict && d.title && d.features.length && d.about?.source && d.about.player && d.about.teaches && (d.about.bars || d.about.video)), JSON.stringify(told[0]));
  check('every swipe says how it was dealt and heard', told.every((d) => d.where === 'discover' && d.pick === 'you' && ['opening', 'surprise', 'request', 'taste'].includes(d.dealt) && typeof d.slow === 'boolean' && (d.about.video ? 'opened' in d : d.played.full + d.played.slow >= 0)), JSON.stringify(told.map((d) => [d.dealt, d.request, d.played, d.opened])));
  check('listening time is counted', told.some((d) => d.played?.full > 0), JSON.stringify(told.map((d) => d.played)));
  await page.click('.tabs [data-act=routines]');
  check('a routine from the chat appears', (await text('.routines')).includes('Before dinner'));
  await shot('r1-routines');
  await page.click('[data-act=run] >> nth=0');
  await page.waitForSelector('#clock');
  await page.click('#jam');
  await page.waitForTimeout(800);
  await shot('r2-warmup');
  await page.click('#run [data-act=advance]');
  await page.waitForSelector('.deck');
  check('the routine sets the speed', (await text('#speed')) === '70%');
  await shot('r3-lick');
  await page.click('#run [data-act=advance]');
  await page.waitForTimeout(700);
  await page.click('#run [data-act=advance]');
  await page.waitForTimeout(900);
  check('the last step is in a new key', (await text('.keys span')) !== 'Am' && (await text('.keys span')) !== 'A', await text('.keys span'));
  await page.click('#run [data-act=advance]');
  await page.waitForSelector('.go');
  check('the routine finishes', (await page.locator('#run').isHidden()));
  check('no errors', errors.length === 0, errors.join('\n'));
  await browser.close();
  await server.close();
  process.exit();
}
await page.click('.go');
await page.waitForSelector('.deck');
check('opens by ear at 70%', (await text('#speed')) === '70%' && (await page.locator('.ear').count()) === 1);
await page.click('#play');
await page.waitForFunction(() => document.querySelector('#play').textContent === 'Stop');
await page.waitForTimeout(1000);
await shot('2-by-ear');
if (await page.locator('[data-m=band]').count()) {
await page.click('[data-m=band]');
await page.waitForFunction(() => document.querySelector('[data-m=band]')?.getAttribute('aria-pressed') === 'true' && document.querySelector('#play')?.textContent === 'Stop', null, { timeout: 5000 }).catch(() => {});
check('the lead can be taken out', (await page.locator('[data-m=band]').getAttribute('aria-pressed')) === 'true' && (await text('#play')) === 'Stop');
await page.click('[data-m=both]');
}
await page.click('.ear button');
await page.waitForSelector('#tab svg', { timeout: 20000 });
await page.waitForTimeout(1800);
check('playhead shows on the tab', await page.locator('#head').isVisible());
await shot('3-tab');
for (let i = 0; i < 3; i++) await page.click('.clean');
await page.waitForTimeout(600);
check('three clean reps give 73%', (await text('#speed')) === '73%', await text('#speed'));
await page.keyboard.press('x');
await page.waitForTimeout(300);
check('a miss gives 68%', (await text('#speed')) === '68%', await text('#speed'));
await page.keyboard.press('PageUp');
check('pedal slows by 10%', (await text('#speed')) === '58%', await text('#speed'));
const home = await text('.keys span');
await page.click('[data-act=key-step] >> nth=0');
await page.waitForSelector('#tab svg');
await page.waitForTimeout(900);
check('the key changes', (await text('.keys span')) !== home);
await shot('4-other-key');
await page.click('[data-act=key-step] >> nth=1');
await page.waitForTimeout(500);
await page.click('#rec');
await page.waitForTimeout(2500);
await shot('5-recording');
await page.waitForSelector('[data-w=both]', { timeout: 40000 });
check('take plays back to back', (await page.locator('[data-w=both]').getAttribute('aria-pressed')) === 'true');
await page.click('[data-w=both]');
const first = await text('.title');
await page.keyboard.press('n');
await page.waitForFunction((n) => document.querySelector('.title')?.textContent !== n, first);
await page.click('[data-act=reveal] >> nth=0');
await page.waitForSelector('#tab svg');
await shot('6-next-lick');
await page.click('[data-act=today]');

{
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.lists [data-act=add-song]')]);
  await chooser.setFiles(process.env.AUDIO ?? 'public/packs/up-top/lead.mp3');
}
await page.waitForSelector('#zoom canvas');
const box = await page.locator('#whole').boundingBox();
await page.mouse.move(box.x + box.width * 0.2, box.y + 40);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.5, box.y + 40, { steps: 6 });
await page.mouse.up();
await page.fill('#f-name', 'My phrase');
await page.selectOption('#f-key', 'Dm');
await page.fill('#f-chart', 'Dm | C | Bb7 | A/C#');
await page.click('#edit-loop');
await page.waitForTimeout(700);
await page.click('#tap');
for (let i = 0; i < 3; i++) { await page.waitForTimeout(700); await page.click('#tap'); }
await shot('7-pick-phrase');
await page.click('[data-act=save-lick]');
await page.waitForSelector('.deck');
check('saved lick has numbers', (await text('.chords')).replace(/\s+/g, ' ').includes('6m'), await text('.chords'));
await shot('8-own-lick');
await page.click('[data-act=today]');
await page.click('[data-act=settings]');
await page.click('[data-act=learn] >> nth=3');
await page.keyboard.press('ArrowRight');
check('pedal can be reassigned', (await text('#dialog')).includes('Arrow Right'));
await shot('9-settings');
await page.click('[data-act=close]');
await page.reload();
await page.click('.tabs [data-act=today]');
await page.waitForSelector('.go');
check('licks survive a reload', (await text('.lists')).includes('My phrase'));

await page.waitForTimeout(1500);
await context.setOffline(true);
await page.reload();
check('works offline', (await page.waitForSelector('.go').then(() => true, () => false)));
await page.click('.go');
await page.waitForSelector('.deck');
await page.click('[data-act=reveal] >> nth=0');
check('tab draws offline', await page.waitForSelector('#tab svg', { timeout: 15000 }).then(() => true, () => false));
await context.setOffline(false);
for (const [n, width, height] of [['portrait', 744, 1133], ['safari', 1133, 620], ['phone', 400, 860]]) {
  await page.setViewportSize({ width, height });
  await page.click('[data-act=today]');
  await shot(`today-${n}`);
  await page.click('.go');
  await page.waitForSelector('.deck');
  if (await page.locator('[data-act=reveal][aria-pressed=false]').count()) await page.click('[data-act=reveal][aria-pressed=false]');
  await page.waitForTimeout(900);
  await shot(`practice-${n}`);
  check(`no sideways scroll, ${n}`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}
await page.setViewportSize({ width: 1133, height: 744 });
await page.emulateMedia({ colorScheme: 'dark' });
await page.waitForTimeout(900);
await shot('dark');
check('no errors', errors.length === 0, errors.join('\n'));
await browser.close();
await server.close();

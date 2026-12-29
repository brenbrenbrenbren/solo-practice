// Every shortcut key, and the chords above the tab: node test/keys.mjs [output folder]
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'test-output', port = Number(process.env.PORT ?? 4186);
mkdirSync(out, { recursive: true });
await preview({ preview: { port } });
const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-features=LocalNetworkAccessChecks', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const check = (name, ok, seen = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : seen); if (!ok) process.exitCode = 1; };
const context = await browser.newContext({ viewport: { width: 1440, height: 820 }, permissions: ['microphone'], serviceWorkers: 'block' });
const page = await context.newPage(), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const FRAMED = `http://127.0.0.1:${port}/framed`;
await context.route(FRAMED, (r) => r.fulfill({ contentType: 'text/html', body: `<body style="margin:0"><textarea id="chat"></textarea><iframe src="http://localhost:${port}/classic.html" allow="autoplay; microphone" style="border:0;width:100%;height:780px"></iframe>` }));
await context.route('https://www.youtube.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<body>YouTube' }));

for (const framed of [false, true]) {
  const at = framed ? 'in a frame, ' : '';
  await page.goto(framed ? FRAMED : `http://localhost:${port}/classic.html`);
  const f = framed ? await (await page.waitForSelector('iframe')).contentFrame() : page.mainFrame();
  const $ = (s) => f.locator(s), id = () => $('.card').getAttribute('data-id'), key = (k) => page.keyboard.press(k);
  const until = (name, fn, arg) => f.waitForFunction(fn, arg, { timeout: 8000 }).then(() => check(at + name, true), async () => check(at + name, false, await f.evaluate(() => document.activeElement?.outerHTML?.slice(0, 90))));
  const on = () => document.querySelector('#card-play')?.classList.contains('on');
  const stopped = () => !document.querySelector('#card-play')?.classList.contains('on');
  const changed = (was) => { const c = document.querySelector('.card'); return c && !c.style.opacity && c.dataset.id !== was; };
  await f.waitForSelector('.notes .change');
  if (framed) {
    check('the frame takes the keyboard as it opens', await f.evaluate(() => document.hasFocus()));
    await page.click('#chat');
    await page.waitForTimeout(100);
    check('it says so when the keys go elsewhere', await f.evaluate(() => document.documentElement.classList.contains('asleep')));
    await page.screenshot({ path: `${out}/keys-asleep.png` });
    await $('.about').click();
    await until('a click on the card brings the keys back', on);
    await key(' ');
    await until('space stops', stopped);
  }
  await key(' ');
  await until('space plays', on);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/keys-discover${framed ? '-framed' : ''}.png` });
  await key('s');
  await until('S slows', () => document.querySelector('.rate').getAttribute('aria-pressed') === 'true');
  await key('s');
  let was = await id();
  for (const [k, what] of [['ArrowRight', 'right keeps'], ['ArrowLeft', 'left passes'], ['ArrowUp', 'up sets aside'], ['f', 'F makes a favorite']]) {
    was = await id();
    await key(k);
    await until(what, changed, was);
    await page.waitForTimeout(300);
  }
  was = await id();
  await $('.choose [data-act=pass]').click();
  await until('a click on Pass works', changed, was);
  await until('and the next card plays', on);
  was = await id();
  await key('Shift');
  await key(' ');
  await until('space after a click still means stop', stopped);
  check(at + 'and does not press the button again', (await id()) === was);
  const k0 = await $('.keys span').innerText(), c0 = await $('.change >> nth=0').innerText();
  await $('.keys [data-by="-1"]').click();
  await until('the key goes down on a card, chords too', ([a, b]) => document.querySelector('.keys span').textContent !== a && document.querySelector('.change') && document.querySelector('.change').textContent !== b, [k0, c0]);
  const low = await $('.keys span').innerText();
  await $('[data-act=pass]').click();
  await page.waitForTimeout(900);
  check(at + 'and stays down on the next card', ['G#', 'Ab'].includes((await $('.keys span').innerText()).replace('m', '')), low);
  await $('.keys [data-by="1"]').click();
  await key('p');
  await until('P picks the next kind', () => document.querySelector('[data-id=bends]')?.getAttribute('aria-pressed') === 'true');
  await $('[data-id=video]').click();
  await f.waitForSelector('.media.video, a.tap.wide');
  if (framed) {
    const [tab] = await Promise.all([context.waitForEvent('page', { timeout: 5000 }).catch(() => null), key(' ')]);
    check(at + 'space opens the video', !!tab);
    await tab?.close();
    await page.bringToFront();
    await $('.about').click();
  }
  was = await id();
  await key('ArrowLeft');
  await until('arrows work on videos', changed, was);
  await key('?');
  await until('? lists the keys', () => document.querySelector('dialog').open);
  await page.screenshot({ path: `${out}/keys-list.png` });
  await key('?');
  await until('? hides them', () => !document.querySelector('dialog').open);
  await key('2');
  await until('2 opens Practice', () => document.querySelector('.go'));
  await key(' ');
  await until('space starts the first lick', () => document.querySelector('.deck'));
  const speed = () => +document.querySelector('#speed').textContent.replace('%', '');
  await key('t');
  await until('T shows the tab', () => document.querySelector('#tab .change'));
  await page.waitForTimeout(300);
  const s0 = await f.evaluate(speed);
  await key('ArrowUp'); await key('Shift+ArrowDown');
  await page.waitForTimeout(200);
  check(at + 'up and shift down change the speed', (await f.evaluate(speed)) === s0 + 1 - 10, [s0, await f.evaluate(speed)].join());
  await key(' ');
  await until('space plays the lick', () => document.querySelector('#play').textContent === 'Stop');
  await until('the chord being played lights up', () => document.querySelector('.change.now'));
  // The first line of the wave holds the playhead: a jump moves it by a bar.
  const spot = () => f.evaluate(() => { const m = new DOMMatrix(getComputedStyle(document.querySelector('#head')).transform); return m.f * 10000 + m.e; });
  const p0 = await spot();
  await key('ArrowRight'); await page.waitForTimeout(150);
  const p1 = await spot();
  check(at + 'right moves on a bar', Math.abs(p1 - p0) > 120, `${p0} ${p1}`);
  await key('ArrowLeft'); await page.waitForTimeout(150);
  check(at + 'left moves back a bar', Math.abs((await spot()) - p1) > 60, `${p1} ${await spot()}`);
  await page.screenshot({ path: `${out}/keys-practice.png` });
  if (await $('[data-act=mix]').count()) await key('b');
  if (await $('[data-act=mix]').count()) await until('B takes out the lead', () => document.querySelector('[data-m=band]')?.getAttribute('aria-pressed') === 'true');
  const name = () => $('.keys span').innerText(), first = await name();
  await key('-');
  await until('minus lowers the key', (w) => document.querySelector('.keys span').textContent !== w, first);
  await until('and it keeps playing', () => document.querySelector('#play').textContent === 'Stop');
  await key('+');
  await until('plus raises it', (w) => document.querySelector('.keys span').textContent === w, first);
  await key('c');
  await until('C counts a clean rep', () => document.querySelectorAll('.pips .on').length === 1);
  await key('f');
  await until('F stars it', () => document.querySelector('[data-act=fav]'));
  await key('r');
  await until('R records', () => document.querySelector('#rec').textContent === 'Stop');
  await key('r');
  await until('R stops', () => document.querySelector('#rec').textContent === 'Record');
  const title = await $('.title').innerText();
  await key('n');
  await until('N opens the next lick', (t) => document.querySelector('.title') && document.querySelector('.title').textContent !== t, title);
  await key('Escape');
  await until('Escape goes back', () => document.querySelector('.go'));
  await key('1');
  await until('1 opens Discover', () => document.querySelector('.deal'));
}
check('no errors', !errors.length, errors.join());

// Chords: all there, on the right beat, never touching, on every size and every lick.
const packs = await (await fetch(`http://localhost:${port}/packs/packs.json`)).json();
for (const [name, width, height, touch] of [["mac", 1440, 820], ['framed', 1133, 610, true], ['landscape', 1133, 744, true], ['mini', 744, 1133, true], ['phone', 390, 690, true]]) {
  const c = await browser.newContext({ viewport: { width, height }, hasTouch: !!touch, isMobile: !!touch, serviceWorkers: 'block' }), p = await c.newPage();
  await p.goto(`http://localhost:${port}/classic.html`);
  if (touch) check(`${name}: no key caps on a touch screen`, await p.waitForSelector('.choose').then(() => p.locator('.choose kbd').first().isHidden()));
  const look = async (where, title) => {
    if (!packs.find((x) => title.startsWith(x.title)).timed.length) return;
    await p.waitForSelector('#tab .change');
    await p.waitForTimeout(350);
    const pack = packs.find((x) => title.startsWith(x.title));
    const seen = await p.evaluate(() => {
      const els = [...document.querySelectorAll('#tab .change')].map((e) => ({ r: e.getBoundingClientRect(), at: +e.dataset.at, name: e.children[0].textContent }));
      const host = document.querySelector('#tab').getBoundingClientRect(), box = document.querySelector('#tab').parentElement;
      const bad = els.filter((a, i) => els.some((b, j) => j > i && a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom && b.r.top < a.r.bottom) || a.r.right > host.right + 2 || a.r.top < host.top - 1).map((x) => x.name);
      return { at: els.map((e) => [e.name, e.at]), bad, twice: document.querySelectorAll('#tab .at-surface').length !== 1, hidden: box.scrollHeight - box.clientHeight };
    });
    const want = pack.timed.flatMap((bar, i) => { let t = 0; const cs = bar.split(' ').map((x) => [x.split(':')[0], +(x.split(':')[1] ?? 1)]), all = cs.reduce((s, x) => s + x[1], 0); return cs.map(([n, d]) => { const r = [n, i + t / all]; t += d; return r; }); });
    const missing = want.filter(([n, t], i) => (i === 0 || want[i - 1][0] !== n) && !seen.at.some(([m, u]) => m === n && Math.abs(t - u) < 0.01));
    check(`${name}, ${where}, ${pack.id}: chords on their beats, none touching${seen.hidden > 4 ? ` (scrolls ${seen.hidden}px)` : ''}`, !missing.length && !seen.bad.length && !seen.twice, JSON.stringify({ missing, bad: seen.bad, twice: seen.twice }));
    await p.screenshot({ path: `${out}/chords-${name}-${where}-${pack.id}.png` });
  };
  for (let i = 0; i < packs.length; i++) {
    const title = await p.waitForSelector('.card h1').then((h) => h.innerText());
    await look('card', title);
    await p.click('.choose [data-act=like]');
    await p.waitForFunction((t) => { const h = document.querySelector('.card h1'); return h && h.textContent !== t && !document.querySelector('.card').style.opacity; }, title);
    await p.waitForTimeout(100);
  }
  await p.click('.tabs [data-act=today]');
  for (const key of ['+', '-', ' ', 'ArrowRight', 'ArrowUp', 'c', 'r', 'n']) { // pressed while the recording is still opening
    const broke = [], hear = (e) => broke.push(e.message);
    p.on('pageerror', hear);
    await p.evaluate((k) => {
      document.querySelector('.lists [data-act=practise]').click();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    }, key);
    await p.waitForSelector('.deck');
    await p.waitForTimeout(100);
    check(`${name}: "${key}" while a lick opens does no harm`, !broke.length, broke.join());
    p.off('pageerror', hear);
    await p.click('.bar [data-act=today]');
  }
  for (let i = 0; i < packs.length; i++) {
    const row = p.locator('.lists [data-act=practise]').nth(i), title = await row.locator('strong').innerText();
    await row.click();
    await p.waitForSelector('.deck');
    await p.click('.bar [data-act=reveal]');
    await look('practice', title);
    await p.click('.bar [data-act=today]');
  }
  await c.close();
}
await browser.close();
process.exit();

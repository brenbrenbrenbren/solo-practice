// The front page, used the way a player would, on every screen size: node test/song.mjs [output folder]
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'test-output', port = Number(process.env.PORT ?? 4188);
mkdirSync(out, { recursive: true });
const server = await preview({ preview: { port } });
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
const check = (name, ok, seen = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : seen); if (!ok) process.exitCode = 1; };

for (const [name, width, height] of [['mini', 1133, 744], ['mini in a browser', 1133, 610], ['mini upright', 744, 1133], ['phone', 390, 690], ['mac', 1440, 820]]) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: name !== 'mac', serviceWorkers: 'block' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  // Listens to what reaches the speakers.
  await page.addInitScript(() => {
    const real = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...rest) {
      if (to === this.context.destination && !(this instanceof AnalyserNode)) { const a = (window.ears ??= new AnalyserNode(this.context, { fftSize: 8192 })); real.call(this, a); real.call(a, to); return to; }
      return real.call(this, to, ...rest);
    };
    window.loud = () => { if (!window.ears) return 0; const x = new Float32Array(8192); window.ears.getFloatTimeDomainData(x); return Math.max(...x.map(Math.abs)); };
  });
  await page.goto(`http://localhost:${port}/`);
  await page.waitForSelector('.fret');
  const tab = () => page.evaluate(() => [...document.querySelectorAll('.fret')].map((e) => e.textContent).join(' '));
  const chords = () => page.evaluate(() => [...document.querySelectorAll('.chord')].map((e) => e.firstChild.textContent).join(' '));
  const key = () => page.getAttribute('#key', 'data-key');
  const click = (q) => page.locator(q).first().click();
  const pick = async (q) => { await click('#menu-button'); await click(`#menu ${q}`); if (await page.locator('#menu[open]').count()) await click('[data-do=shut]'); };
  const has = (label, ok, seen) => check(`${name}: ${label}`, ok, seen);
  const same = async (label, act, want = true) => { const was = await tab(); await act(); const now = await tab(); has(label, (was === now) !== want, now.slice(0, 80)); };

  has('nothing sticks out sideways', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  has('every control is on screen', await page.evaluate(() => [...document.querySelectorAll('.song button, .song input, .deck button')].every((e) => { const b = e.getBoundingClientRect(); return !b.width || (b.left >= -1 && b.right <= innerWidth + 1 && b.top >= -1 && b.bottom <= innerHeight + 1); })), await page.evaluate(() => [...document.querySelectorAll('.song button, .deck button')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.textContent).join()));
  has('there is room for the tab', await page.evaluate(() => document.querySelector('.paper').clientHeight >= innerHeight * 0.6), await page.evaluate(() => document.querySelector('.paper').clientHeight));
  await page.screenshot({ path: `${out}/song-${name}.png` });

  has('few controls', (await page.evaluate(() => [...document.querySelectorAll('button, select, input')].filter((e) => e.offsetParent && !e.closest('dialog')).length)) <= 7);
  has('about four bars at once', await page.evaluate(() => { const p = document.querySelector('.paper').getBoundingClientRect(); return [...document.querySelectorAll('.back')].filter((e) => e.getBoundingClientRect().bottom <= p.bottom + 6).length >= 3; }));
  await click('#menu-button');
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${out}/song-${name}-menu.png` });
  has('the menu fits across', await page.evaluate(() => { const m = document.querySelector('#menu'); return m.scrollWidth <= m.clientWidth; }));
  await click('[data-do=shut]');
  await page.fill('#chords', 'Am F C E7');
  await page.press('#chords', 'Enter');
  has('typed chords go above the tab', (await chords()) === 'Am F C E7', await chords());
  has('the key follows them', (await key()) === 'Am', await key());
  await page.fill('#chords', 'Am Hello');
  await page.press('#chords', 'Enter');
  has('a chord it cannot read is named, and nothing is lost', (await page.innerText('#toast')).includes('Hello') && (await chords()) === 'Am F C E7');
  await page.fill('#chords', 'Am F C E7');
  await page.press('#chords', 'Enter');

  await same('a new line is new', () => click('[data-do=new]'));
  const before = await tab();
  await same('a higher key moves the tab', () => page.locator('[data-do=roll]').nth(22).click());
  has('and the chords', (await chords()) === 'Bbm Gb Db F7', await chords());
  await pick('#undo');
  has('undo brings it back', (await tab()) === before);
  await page.locator('#key').evaluate((e) => { e.scrollLeft += 104; });
  await page.waitForFunction(() => document.querySelector('#key').dataset.key === 'Bm', null, { timeout: 3000 }).then(() => has('rolling the key moves everything', true), async () => has('rolling the key moves everything', false, await key()));
  has('chords too', (await chords()) === 'Bm G D F#7', await chords());
  await pick('#undo');
  has('undo rolls it back', (await key()) === 'Am' && (await tab()) === before, await key());
  await click('#menu-button'); await page.selectOption('#ideas', '1');
  has('another song arrives in the same key', (await key()) === 'A' && (await chords()).startsWith('A A7 D A'), await chords());
  await pick('#undo');
  has('acoustic is on, with nothing to bend', (await page.getAttribute('#acoustic', 'aria-pressed')) === 'true' && !(await page.locator('text=full').count()));
  for (const s of ['sixths', 'steel', 'arpeggio', 'approach']) await same(`${s} rewrites the line`, () => pick(`[data-do=style][data-v=${s}]`));
  await pick('[data-do=style][data-v=mix]');

  const mark = page.locator('.back').nth(1);
  await mark.click({ position: { x: 150, y: 8 }, force: true });
  await same('one bar can be rewritten', () => click('[data-do=rebar]'));
  await click('[data-do=loop]');
  has('and looped', (await page.locator('.bar.looped').count()) === 1);
  await click('[data-do=loop]');
  await page.locator('.fret').first().click({ force: true });
  await page.waitForSelector('.fret.on');
  await same('a note can be changed', () => click('[data-do=edit][data-v=up]'));
  await page.screenshot({ path: `${out}/song-${name}-note.png` });
  await page.keyboard.press('Escape');

  await page.waitForTimeout(100);
  await page.keyboard.press('Escape');
  await click('#go');
  await page.waitForFunction(() => window.loud() > 0.02, null, { timeout: 15000 }).then(() => has('the guitar is heard', true), () => has('the guitar is heard', false));
  await page.waitForFunction(() => document.querySelector('.head')?.getAttribute('visibility') === 'visible');
  let peak = 0;
  for (let i = 0; i < 12; i++) { await page.waitForTimeout(120); peak = Math.max(peak, await page.evaluate(() => window.loud())); }
  has('without clipping', peak < 1 && peak > 0.05, peak);
  await pick('[data-do=style][data-v=thirds]');
  await page.waitForTimeout(400);
  has('a change is heard without stopping', (await page.getAttribute('#go', 'aria-label')) === 'Stop');
  await click('#go');
  await page.waitForTimeout(700);
  has('and it stops', (await page.evaluate(() => window.loud())) < 0.03, await page.evaluate(() => window.loud()));

  await page.keyboard.press('Escape');
  await click('#keep');
  const mine = await tab();
  await click('[data-do=new]');
  await page.reload();
  await page.waitForSelector('.fret');
  await pick('#shelf');
  await click('#dialog [data-do=open]');
  has('a kept line is still there after closing the app', (await tab()) === mine);

  await pick('[data-do=session]');
  await page.waitForSelector('[data-do=clean]');
  const pace = () => page.innerText('#speed'), step = () => page.innerText('.tools strong');
  const first = await step(), slow = await pace();
  await click('[data-do=clean]');
  has('a clean go speeds it up', parseInt(await pace()) === parseInt(slow) + 3, await pace());
  await click('[data-do=missed]'); await click('[data-do=missed]');
  has('two misses slow it down and halve it', parseInt(await pace()) === parseInt(slow) - 7 && (await page.locator('.bar.looped').count()) === 2, await pace());
  await page.screenshot({ path: `${out}/song-${name}-practice.png` });
  has('its buttons are on screen', await page.evaluate(() => [...document.querySelectorAll('.tools button')].every((e) => { const b = e.getBoundingClientRect(); return b.right <= innerWidth + 1 && b.bottom <= innerHeight; })));
  for (let i = 0; i < 3; i++) await click('[data-do=clean]');
  has('three clean moves on', (await step()) !== first, await step());
  await click('#menu-button');
  has('ending practice brings the song back', (await tab()) === mine);
  has('nothing broke', !errors.length, errors.join());
  await context.close();
}

// A line and a request written by someone else, through the claude.ai page's own storage.
const page = await browser.newPage({ viewport: { width: 1133, height: 744 } });
await page.addInitScript(() => {
  const docs = { requests: { a: { text: 'like the bridge of that song', at: 5, weights: {}, line: { title: 'For the bridge', chords: 'G C', key: 'G', tempo: 80, notes: [{ at: 0, d: 1, spots: [{ s: 3, f: 4 }, { s: 5, f: 3 }] }] } } }, routines: {}, licks: {}, swipes: {}, videos: {} };
  window.fake = docs;
  const snap = (c) => ({ docs: Object.entries(docs[c]).map(([id, d]) => ({ id, exists: true, data: () => d })) });
  window.claude = { use: async () => ({ doc: (p) => ({ set: async (v) => { const [c, id] = p.split('/'); docs[c][id] = v; } }), collection: (c) => ({ get: async () => snap(c), onSnapshot: (f) => { f(snap(c)); return () => {}; } }) }) };
});
await page.goto(`http://localhost:${port}/`);
await page.waitForSelector('.fret');
await page.click('#menu-button'); await page.click('#shelf');
check('a line written elsewhere is waiting', (await page.innerText('#dialog')).includes('For the bridge'));
await page.locator('#dialog [data-do=open]').first().click();
check('it plays exactly those notes, in the key in use', (await page.locator('.fret').allTextContents()).join() === '6,5' && (await page.getAttribute('#key', 'data-key')) === 'A', await page.locator('.fret').allTextContents());
await page.click('#keep');
check('keeping a line tells the taste review', await page.evaluate(() => Object.values(window.fake.swipes).some((s) => s.verdict === 'like' && s.about.chords === 'A D')));
await browser.close();
await server.close();

// Likes kept in a private GitHub repository, with GitHub played by this script: node test/likes.mjs
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const port = Number(process.env.PORT ?? 4187), server = await preview({ preview: { port } });
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 1133, height: 744 }, serviceWorkers: 'block' });
const check = (name, ok, seen = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : seen); if (!ok) process.exitCode = 1; };
const TOKEN = 'github_pat_test0123456789ABCDEF', files = {}, bad = [];
let sha = 0, offline = false, writing = 0, clash = 0;
const put = (path, v) => { files[path] = { sha: `s${++sha}`, text: JSON.stringify(v) }; };
put('requests/r1', { text: 'singing lines', weights: { 'skill:melody': 2 }, at: 1 });
put('routines/x', { name: 'Before dinner', steps: [{ kind: 'timer', label: 'Long tones', minutes: 5 }], at: 1 });
await context.route('https://api.github.com/**', async (r) => {
  const q = r.request(), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const reply = (status, json) => r.fulfill({ status, headers, json });
  if (q.method() === 'OPTIONS') return reply(200, {});
  if (offline) return r.abort();
  if (q.headers().authorization !== `Bearer ${TOKEN}`) return reply(401, {});
  if (q.url().endsWith('/graphql')) {
    const folder = (f) => ({ entries: Object.entries(files).filter(([p]) => p.startsWith(`${f}/`)).map(([p, v]) => ({ name: `${p.split('/')[1]}.json`, oid: v.sha, object: { text: v.text } })) });
    return reply(200, { data: { repository: Object.fromEntries(['requests', 'routines', 'videos', 'licks'].map((f) => [f, folder(f)])) } });
  }
  const path = decodeURIComponent(/repos\/me\/likes\/contents\/(.*)\.json/.exec(q.url())[1]), had = files[path];
  if (q.method() === 'GET') return had ? reply(200, { sha: had.sha }) : reply(404, {});
  if (writing++) clash++;
  await new Promise((ok) => setTimeout(ok, 60));
  writing--;
  const body = q.postDataJSON();
  if (had?.sha !== body.sha) return reply(had ? 409 : 422, {});
  try { put(path, JSON.parse(Buffer.from(body.content, 'base64').toString())); } catch (e) { bad.push(String(e)); }
  return reply(200, { content: { sha: files[path].sha } });
});
const page = await context.newPage();
page.on('pageerror', (e) => bad.push(e.message));
const open = async () => { await page.goto(`http://localhost:${port}/classic.html`); await page.waitForSelector('.card h1'); };
const type = async (code) => {
  await page.click('.tabs [data-act=today]');
  await page.click('[data-act=settings]');
  await page.fill('#link-code', code);
  await page.click('[data-act=link]');
};
const swipe = async (key) => { const was = await page.locator('.card h1').innerText(); await page.keyboard.press(key); await page.waitForFunction((w) => { const h = document.querySelector('.card h1'); return h && h.innerText !== w; }, was); };
const settled = async (ok) => { for (let i = 0; i < 60 && !ok(); i++) await page.waitForTimeout(100); };
const swipes = () => Object.keys(files).filter((p) => p.startsWith('swipes/'));

await open();
await type('nonsense');
check('a code in the wrong shape is refused', (await page.locator('#toast').innerText()).includes('isn’t a link code'));
await page.fill('#link-code', `me/likes:${TOKEN}X`);
await page.click('[data-act=link]');
await page.waitForFunction(() => document.querySelector('#toast').innerText.includes('didn’t open'));
check('a code that does not open the repository is not saved', (await page.evaluate(() => localStorage.length)) === 0);
await page.fill('#link-code', `me/likes:${TOKEN}`);
await Promise.all([page.waitForNavigation(), page.click('[data-act=link]')]);
await page.waitForSelector('.card h1');
await swipe('ArrowRight'); await swipe('ArrowLeft'); await swipe('ArrowRight');
await settled(() => swipes().length === 3 && Object.keys(files).some((p) => p.startsWith('licks/')));
check('every swipe becomes a file', swipes().length === 3, swipes().join());
check('it says what was liked', swipes().map((p) => JSON.parse(files[p].text)).every((s) => s.verdict && s.title && s.features.length && s.about.teaches), files[swipes()[0]]?.text);
check('writes go one at a time', clash === 0, clash);
offline = true;
await swipe('ArrowLeft');
await page.waitForTimeout(500);
offline = false;
await page.evaluate(() => window.dispatchEvent(new Event('online')));
await settled(() => swipes().length === 4);
check('a swipe made offline is sent later', swipes().length === 4);
const lick = Object.keys(files).find((p) => p.startsWith('licks/'));
await page.click('.tabs [data-act=routines]');
check('a routine from the repository shows', (await page.locator('.routines').innerText()).includes('Before dinner'));
await page.evaluate(() => new Promise((ok) => { const r = indexedDB.deleteDatabase('solo-practice'); r.onsuccess = r.onblocked = ok; }));
await open();
await page.waitForTimeout(800);
await page.click('.tabs [data-act=today]');
await page.waitForSelector('.lists [data-act=practise]');
check('kept licks come back on a new device', (await page.locator('.lists [data-act=practise]').count()) >= 1, lick);
check('nothing broke', !bad.length, bad.join());
await browser.close();
await server.close();

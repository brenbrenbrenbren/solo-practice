// Checks that recordings and tab files open: node test/imports.mjs <folder of audio files>
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { readdirSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as at from '@coderline/alphatab';

const dir = mkdtempSync(join(tmpdir(), 'tabs-'));
const importer = new at.importer.AlphaTexImporter();
importer.initFromString('\\title "Three bars" . \\tuning E4 B3 G3 D3 A2 E2 5.3.4 7.3{b (0 4)}.4 5.2.2 | 8.2.4 5.2.4 7.3.2 | 5.3.1', new at.Settings());
writeFileSync(join(dir, 'lick.gp'), new at.exporter.Gp7Exporter().export(importer.readScore(), new at.Settings()));
const note = (s, f, step, oct) => `<note><pitch><step>${step}</step><octave>${oct}</octave></pitch><duration>2</duration><type>half</type><notations><technical><string>${s}</string><fret>${f}</fret></technical></notations></note>`;
writeFileSync(join(dir, 'lick.musicxml'), `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>6</staff-lines>${['E2', 'A2', 'D3', 'G3', 'B3', 'E4'].map((t, i) => `<staff-tuning line="${i + 1}"><tuning-step>${t[0]}</tuning-step><tuning-octave>${t[1]}</tuning-octave></staff-tuning>`).join('')}</staff-details></attributes>${note(3, 7, 'D', 4)}${note(2, 5, 'E', 4)}</measure></part></score-partwise>`);
writeFileSync(join(dir, 'broken.gp'), 'not a tab');

const server = await preview({ preview: { port: 4180 } });
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1133, height: 744 } });
const check = (n, ok, seen = '') => { console.log(ok ? 'ok  ' : 'FAIL', n, seen); if (!ok) process.exitCode = 1; };
const choose = async (click, path) => { const [c] = await Promise.all([page.waitForEvent('filechooser'), page.click(click)]); await c.setFiles(path); };
const toast = () => page.locator('#toast').innerText();

await page.goto('http://localhost:4180/classic.html');
await page.click('.tabs [data-act=today]');
await page.waitForSelector('.go');
await choose('.lists [data-act=add-song]', 'public/packs/up-top/lead.mp3');
await page.waitForSelector('#zoom canvas');
await page.click('[data-act=today]');
for (const f of process.argv[2] ? readdirSync(process.argv[2]) : []) {
  await choose('.lists [data-act=add-song]', join(process.argv[2], f));
  const ok = await page.waitForSelector('#zoom canvas', { timeout: 4000 }).then(() => true, () => false);
  console.log(ok ? 'opens' : 'does not open in this browser', f);
  if (ok) await page.click('[data-act=today]');
}
for (const f of ['lick.gp', 'lick.musicxml']) {
  await page.click('[data-act=new-lick]');
  await page.waitForSelector('#zoom canvas');
  await choose('#tab-name', join(dir, f));
  await page.waitForFunction((n) => document.querySelector('#tab-name')?.textContent === n, f, { timeout: 8000 });
  await page.selectOption('#f-bars', '1');
  await page.click('[data-act=save-lick]');
  await page.waitForSelector('.deck');
  await page.click('[data-act=reveal] >> nth=0');
  check(`${f} draws`, await page.waitForSelector('#tab svg', { timeout: 8000 }).then(() => true, () => false), (await page.locator('#tab').innerText()).replace(/\s+/g, ' '));
  await page.click('[data-act=today]');
}
await page.click('[data-act=new-lick]');
await page.waitForSelector('#zoom canvas');
await choose('#tab-name', join(dir, 'broken.gp'));
await page.waitForTimeout(500);
check('a broken tab is refused', (await toast()).includes('no tab I can read'));
await browser.close();
await server.close();

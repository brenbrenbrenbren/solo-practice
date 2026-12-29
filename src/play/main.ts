/** Type a song's chords, get something good to play over them, change anything, and practise it. */
import '@fontsource/familjen-grotesk/latin-500.css';
import '@fontsource/familjen-grotesk/latin-600.css';
import '@fontsource/familjen-grotesk/latin-700.css';
import '@fontsource/libre-caslon-condensed/latin-600.css';
import './play.css';
import { chordName, keyName, nashville, noteName, parseKey, transposeChord, transposeKey, type Chord, type Key } from '../core/theory';
import * as sync from '../sync';
import { guessKey, mod12, pitch, readChords, role, spanAt, spans, writeChords, type Note } from './music';
import { Sheet } from './sheet';
import * as sound from './sound';
import { DRILLS, IDEAS as GROUPINGS, nudge, otherStrings, random, seedsFor, shifted, write, type Bar, type Style, type Wish } from './write';

interface Line { chords: Chord[][]; key: Key; beats: number; tempo: number; wish: Wish; bars: Bar[] }
interface Kept { id: string; at: number; line: Line; title: string; from?: string }

const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const read = <T>(k: string, or: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? '') as T; } catch { return or; } };
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage is blocked */ } };
const seed = () => Math.floor(Math.random() * 1e9);
const framed = window.top !== window;

/* ---------- Songs to start from ---------- */

const IDEAS: [string, string, string, number, number][] = [
  ['Slow song, four chords', 'G D Em C G D C,D G', 'G', 4, 72],
  ['Country waltz', 'D D7 G D D Bm A D', 'D', 3, 96],
  ['Singer-songwriter, descending', 'C G/B Am G F C/E Dm G', 'C', 4, 78],
  ['Minor, with a lift', 'Am F C G Am F E7 Am', 'Am', 4, 80],
  ['Country soul', 'A C#m D E A F#m Bm,E A', 'A', 4, 76],
  ['Borrowed minor four', 'E E7 A Am E B A,B E', 'E', 4, 70],
];
const STYLES: [Wish['style'], string][] = [['mix', 'Mix'], ['melody', 'Melody'], ['voices', 'Two voices'], ['sixths', 'Sixths'], ['thirds', 'Thirds'], ['steel', 'Steel moves'], ['open', 'Ringing chords'],
  ['arpeggio', 'Arpeggios'], ['scale', 'Scales'], ['skip', 'String skips'], ['approach', 'Approach notes']];
const named = (s: string) => STYLES.find(([v]) => v === s)?.[1] ?? '';
const TEACH: Record<Style, string> = {
  voices: 'Two voices: one note waits while the other walks, or they move apart and close in. Let the waiting note ring.',
  sixths: 'Sixths: two strings with one skipped between. Keep both ringing and slide the shape.',
  thirds: 'Thirds: neighbouring strings. Aim for both notes to start and stop together.',
  steel: 'Steel move: the lower note rises into the chord, by hammer-on or bend, while the upper one holds perfectly still.',
  melody: 'Melody: the line lands on the third or seventh as each chord changes.',
  open: 'Ringing chords: hold the shape down and let every note run into the next.',
  arpeggio: 'Arpeggios: stay in one position. When the chord changes, step to its nearest note and keep going.',
  scale: 'Scales: each chord starts on one of its own notes. Keep every note the same length and weight.',
  skip: 'String skips: pick lightly and stay close to the strings. Mute the one you jump over.',
  approach: 'Approach notes: circle the next chord note from above and below, and land on the beat.',
};
const WISH: Wish = { style: 'mix', busy: 2, where: 'middle', room: false, acoustic: true };

const blank = (n: number): Bar[] => seedsFor(n, random(seed())).map((s) => ({ seed: s, notes: [] }));
/** The shorter way round from one key note to another. */
const way = (from: number, to: number) => ((to - from + 17) % 12) - 5;
/** Everything the player opens arrives in the key they are already in. */
function inKey(l: Line, tonic: number): Line {
  const by = way(l.key.tonic, tonic);
  return by ? { ...l, key: transposeKey(l.key, by), chords: l.chords.map((b) => b.map((c) => transposeChord(c, by))), bars: shifted(l.bars, by, l.wish.acoustic ? 14 : 19) } : l;
}
function start(i: number): Line {
  const [, chords, key, beats, tempo] = IDEAS[i], was = parseKey(key)!, by = way(was.tonic, line ? line.key.tonic : 9), k = transposeKey(was, by), bars = readChords(chords, was).bars.map((b) => b.map((c) => transposeChord(c, by))), wish = line ? line.wish : { ...WISH };
  return { chords: bars, key: k, beats, tempo, wish, bars: write({ bars, key: k, beats }, wish, blank(bars.length)) };
}

let line: Line = null!;
let kept: Kept[] = read<Kept[]>('kept', []);
let gifts: Kept[] = [];
let seen: string[] = read<string[]>('seen', []);
let past: string[] = [];
let bar: number | null = null, note: Note | null = null;
let loop: [number, number] | null = null;
let speed = 100, mode: sound.Mode = 'both', feel: sound.Feel = 'gentle', climbing = false;
let heard = 0, since = 0;
line = read<Line | null>('line', null) ?? start(0);
// A line left open from before the writer learned better groupings is written afresh, unless something in it was changed or held by hand.
if (read('writer', 0) < 2) {
  if (line.wish.style === 'mix' && !line.bars.some((b) => b.kept)) line.bars = write({ bars: line.chords, key: line.key, beats: line.beats }, line.wish, blank(line.bars.length));
  save('writer', 2);
}

const song = () => ({ bars: line.chords, key: line.key, beats: line.beats });
const notes = () => line.bars.flatMap((b) => b.notes);
const allSpans = () => spans(line.chords, line.beats);
const plan = (): sound.Plan => ({ notes: notes(), spans: allSpans(), beats: line.beats, loop: loop ? [loop[0] * line.beats, loop[1] * line.beats] : [0, line.chords.length * line.beats], tempo: (line.tempo * speed) / 100, mode, feel });

/* ---------- Screen ---------- */

const ICON = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16M4 16h16"/></svg>',
  heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.500 15.400 12 20 12 20z"/></svg>',
  stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6h12v12H6z"/></svg>',
};
$('#app').innerHTML = `
<header class="song">
  <form id="chords-form"><label class="hide" for="chords">Your song’s chords</label><input id="chords" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done"></form>
  <div class="roller"><div class="reel" id="key" role="slider" tabindex="0" aria-label="Key" aria-valuemin="0" aria-valuemax="11"></div></div>
  <button class="menu" id="menu-button" data-do="menu" aria-label="Menu"></button>
</header>
<section class="paper"><div id="sheet"></div></section>
<aside class="tools" id="tools" aria-live="polite" hidden></aside>
<footer class="deck">
  <button class="go" data-do="play" id="go" aria-label="Play"></button>
  <div class="step" role="group" aria-label="Practice speed"><button data-do="speed" data-by="-5" aria-label="Slow down">−</button><output id="speed"></output><button data-do="speed" data-by="5" aria-label="Speed up">+</button></div>
  <span class="grow"></span>
  <button class="keep" data-do="keep" id="keep"></button>
  <button class="new" data-do="new">New line</button>
</footer>`;
const seg = (label: string, act: string, all: [string, string][]) => `<div class="seg" role="group" aria-label="${label}">${all.map(([v, t]) => `<button data-do="${act}" data-v="${v}">${t}</button>`).join('')}</div>`;
const menu = $<HTMLDialogElement>('#menu');
menu.innerHTML = `<div class="head"><button class="big" data-do="session">Practice</button><button class="big" data-do="shelf" id="shelf"></button><button class="quiet" data-do="shut">Done</button></div>
  <h3>Write me</h3>
  <div class="chips" role="group" aria-label="What to play">${STYLES.map(([s, t], i) => `${i === 7 ? '</div><h3>For my fingers</h3><div class="chips" role="group" aria-label="For my fingers">' : ''}<button data-do="style" data-v="${s}">${t}</button>`).join('')}</div>
  <h3>How</h3>
  <div class="rows">${seg('How many notes', 'busy', [['1', 'Few notes'], ['2', 'Some'], ['3', 'Many']])}${seg('Where on the neck', 'where', [['low', 'Low'], ['middle', 'Middle'], ['high', 'High']])}
  <button class="flip" data-do="acoustic" id="acoustic">Acoustic, no bends</button><button class="flip" data-do="room" id="room">Leave room for a singer</button></div>
  <h3>Hear</h3>
  <div class="rows">${seg('What to hear', 'mode', [['both', 'Line and band'], ['line', 'Line'], ['band', 'Band']])}${seg('How the band plays', 'feel', [['gentle', 'Gentle'], ['held', 'Held'], ['steady', 'Steady']])}
  <button class="flip" data-do="climb" id="climb">Speed up as it repeats</button></div>
  <h3>Song</h3>
  <div class="rows"><div class="step" role="group" aria-label="Tempo"><button data-do="tempo" data-by="-4" aria-label="Slower song">−</button><output id="tempo"></output><button data-do="tempo" data-by="4" aria-label="Faster song">+</button></div><button data-do="beats" id="beats" aria-label="Beats in a bar"></button>
  <select id="ideas" aria-label="Start from a song"><option value="">Start from a song</option>${IDEAS.map(([t], i) => `<option value="${i}">${esc(t)}</option>`).join('')}</select><button data-do="undo" id="undo">Undo</button></div>
  <details><summary>Help</summary>
    <p>Type chords with a space between bars: <b>G D Em C</b>. A comma puts two in one bar: <b>C,D</b>. Numbers work too: <b>1 5 6m 4</b>.</p>
    <p>Tap a bar or a note to change it. Swipe the tab left for a new line, right to go back.</p>
    <p><kbd>Space</kbd> play, <kbd>N</kbd> new line, <kbd>B</kbd> new bar, <kbd>K</kbd> keep, <kbd>Z</kbd> undo, <kbd>−</kbd> <kbd>+</kbd> key, <kbd>L</kbd> loop, <kbd>M</kbd> menu, <kbd>P</kbd> practice, <kbd>C</kbd> clean, <kbd>X</kbd> missed, <kbd>T</kbd> what to hear, <kbd>←</kbd> <kbd>→</kbd> next note, <kbd>↑</kbd> <kbd>↓</kbd> change the note, or the speed.</p>
    ${framed ? '' : '<p><a href="./classic.html">Practise your own recordings, routines and videos</a></p>'}
    <p class="soft">Guitar: <a href="https://github.com/facebookincubator/Meta-open-sound" target="_blank" rel="noopener">Meta Steel Guitar</a>, CC0.</p>
  </details>`;

const sheet = new Sheet($('#sheet'), {
  bar: (i) => { note = null; bar = bar === i ? null : i; paint(); },
  note: (n) => { bar = Math.floor(n.at / line.beats + 1e-6); note = note === n ? null : n; if (note && !sound.isPlaying()) void sound.hear(note).catch(silent); paint(); },
});
/* The key is a roller. Keys go round for ever: three turns are drawn, and it slips back to the middle one when it rests. */
const reel = $('#key'), FACE = 52;
let rolled = '', resting = 0;
const middle = () => (reel.scrollLeft + reel.clientWidth / 2) / FACE - 0.5;
function rollTo(k: Key) {
  const names = Array.from({ length: 12 }, (_, i) => keyName({ tonic: i, minor: k.minor })), id = names.join();
  if (id !== rolled) { rolled = id; reel.innerHTML = [0, 1, 2].flatMap(() => names).map((n, i) => `<span data-do="roll" data-v="${i % 12}">${n}</span>`).join(''); }
  reel.setAttribute('aria-valuenow', String(k.tonic));
  reel.setAttribute('aria-valuetext', keyName(k));
  reel.dataset.key = keyName(k);
  reel.querySelectorAll('span').forEach((s, i) => s.classList.toggle('on', i % 12 === k.tonic));
  if (Math.abs(middle() - (12 + k.tonic)) > 0.02) reel.scrollLeft = (12 + k.tonic + 0.5) * FACE - reel.clientWidth / 2;
}
reel.addEventListener('scroll', () => {
  const i = Math.round(middle());
  reel.querySelectorAll('span').forEach((s, j) => s.classList.toggle('on', j === i));
  clearTimeout(resting);
  resting = window.setTimeout(() => {
    if (held || Math.abs(middle() - Math.round(middle())) > 0.05) return;
    const by = way(line.key.tonic, Math.round(middle()) % 12);
    if (by) moveKey(by); else rollTo(line.key);
  }, 140);
});
// A finger that has stopped but not let go is still choosing. A mouse drags it as a finger does.
let held = false, grab: { x: number; from: number } | null = null, dragged = false;
reel.addEventListener('touchstart', () => { held = true; }, { passive: true });
for (const end of ['touchend', 'touchcancel']) reel.addEventListener(end, () => { held = false; reel.dispatchEvent(new Event('scroll')); });
reel.addEventListener('pointerdown', (e) => { dragged = false; if (e.pointerType === 'mouse') { grab = { x: e.clientX, from: reel.scrollLeft }; held = true; } });
addEventListener('pointermove', (e) => { if (!grab) return; if (Math.abs(e.clientX - grab.x) > 4) { dragged = true; reel.classList.add('dragging'); } if (dragged) reel.scrollLeft = grab.from - (e.clientX - grab.x); });
addEventListener('pointerup', () => { if (!grab) return; grab = null; held = false; reel.classList.remove('dragging'); if (dragged) { reel.scrollLeft = (Math.round(middle()) + 0.5) * FACE - reel.clientWidth / 2; reel.dispatchEvent(new Event('scroll')); } });
reel.addEventListener('click', (e) => { if (dragged) e.stopPropagation(); });
reel.addEventListener('keydown', (e) => { const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]; if (by) { e.preventDefault(); e.stopPropagation(); moveKey(by); } });
addEventListener('resize', () => rollTo(line.key));

const silent = (e?: unknown) => toast(e instanceof sound.Asleep ? 'The sound was asleep. Tap Play again.' : 'The guitar didn’t load. Check your connection and try again.');

const press = (q: string, on: (v: string) => boolean) => document.querySelectorAll<HTMLElement>(q).forEach((b) => b.setAttribute('aria-pressed', String(on(b.dataset.v ?? ''))));
function paint() {
  save('line', session ? JSON.parse(session.was) : line); // closing the app mid-practice must not lose the song
  const box = $<HTMLInputElement>('#chords');
  if (document.activeElement !== box) box.value = writeChords(line.chords, line.key);
  rollTo(line.key);
  $('#tempo').textContent = String(line.tempo);
  $('#beats').textContent = `${line.beats}/4`;
  $('#speed').textContent = `${speed}%`;
  $('#menu-button').innerHTML = session ? 'End' : ICON.menu;
  $('#menu-button').setAttribute('aria-label', session ? 'End practice' : gifts.some((g) => !seen.includes(g.id)) ? 'Menu, a new line is waiting' : 'Menu');
  $('#menu-button').classList.toggle('news', !session && gifts.some((g) => !seen.includes(g.id)));
  press('[data-do=feel]', (v) => v === feel);
  $('#shelf').textContent = `My lines${kept.length + gifts.length ? ` ${kept.length + gifts.length}` : ''}`;
  press('[data-do=style]', (v) => v === line.wish.style);
  press('[data-do=busy]', (v) => +v === line.wish.busy);
  press('[data-do=where]', (v) => v === line.wish.where);
  press('[data-do=mode]', (v) => v === mode);
  press('#room', () => line.wish.room);
  press('#acoustic', () => !!line.wish.acoustic);
  press('#climb', () => climbing);
  document.body.classList.toggle('session', !!session);
  $<HTMLButtonElement>('#undo').disabled = !past.length;
  $('#keep').innerHTML = ICON.heart;
  $('#keep').setAttribute('aria-label', isKept() ? 'Kept in My lines' : 'Keep this line');
  $('#keep').setAttribute('aria-pressed', String(isKept()));
  sheet.set({ bars: line.bars, spans: allSpans(), key: line.key, beats: line.beats, bar, note, loop });
  tools();
  playButton();
  clearTimeout(soon);
  soon = window.setTimeout(() => sound.ready(plan()), 250);
}
let soon = 0;
function playButton() {
  const on = sound.isPlaying();
  if ($('#go').dataset.on === String(on)) return;
  $('#go').dataset.on = String(on);
  $('#go').innerHTML = on ? ICON.stop : ICON.play;
  $('#go').setAttribute('aria-label', on ? 'Stop' : 'Play');
}

function tools() {
  const t = $('#tools');
  t.hidden = !session && !note && bar === null && !loop;
  if (session && !note && bar === null) { t.innerHTML = sessionTools(); return; }
  if (note && bar !== null) {
    const c = spanAt(allSpans(), note.at).chord;
    const names = note.spots.map((p, i) => { const q = pitch(p) + (i === 0 ? note!.bend ?? 0 : 0); return `<strong>${noteName(q, line.key)}</strong> ${role(q, c)}`; }).join(', ');
    t.innerHTML = `<p>${names}</p><div>${[['down', 'Lower'], ['up', 'Higher'], ['left', 'String down'], ['right', 'String up'], ...(line.wish.acoustic && !note.bend ? [] : [['bend', note.bend ? 'No bend' : 'Bend up']]), ['longer', 'Longer'], ['shorter', 'Shorter'], ['drop', 'Remove']].map(([a, l]) => `<button data-do="edit" data-v="${a}">${l}</button>`).join('')}</div>`;
  } else if (bar !== null) {
    const b = line.bars[bar], whole = loop && loop[0] <= bar && loop[1] > bar, chord = line.chords[bar].map((c) => `<strong>${chordName(c, line.key)}</strong> is the ${nashville(c, line.key)}`).join(', ');
    t.innerHTML = `<p>${chord}${b.idea && b.notes.length ? ` <span class="soft">${GROUPINGS[b.idea]}</span>` : ''}</p><div><button data-do="rebar">New bar</button><button data-do="loop">${whole ? 'Stop looping' : loop ? 'Loop to here' : 'Loop'}</button><button data-do="lock">${b.kept ? 'Let it change' : 'Hold'}</button><select id="restyle" aria-label="Play this bar as"><option value="">Play it as</option>${STYLES.slice(1).map(([s, l]) => `<option value="${s}">${l}</option>`).join('')}</select><button data-do="clear">Clear</button></div>`;
  } else if (loop) {
    t.innerHTML = `<p class="soft">Looping ${loop[1] - loop[0] === 1 ? `bar ${loop[0] + 1}` : `bars ${loop[0] + 1} to ${loop[1]}`}</p><div><button data-do="unloop">Play it all</button></div>`;
  }
}

let toastTimer = 0;
function toast(text: string) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('on'), 3200);
}

/* ---------- Changing the line ---------- */

const remember = () => { past.push(JSON.stringify(line)); past = past.slice(-60); };
/** Everything that alters the line goes through here, so it can be undone and is heard at once. */
function change(make: () => void) {
  remember();
  make();
  settle();
}
function settle() {
  if (bar !== null && bar >= line.chords.length) bar = null;
  if (note && !notes().includes(note)) note = null;
  if (loop && loop[1] > line.chords.length) loop = null;
  if (sound.isPlaying()) void sound.change(plan()).catch(silent);
  paint();
}
const rewrite = (only?: number[], wish = line.wish) => { line.bars = write(song(), wish, line.bars, only); };

function takeChords(text: string) {
  let { bars, bad } = readChords(text, line.key);
  if (bad.length) return toast(`I can’t read “${bad[0]}”. Try G, Em7, D/F# or a number such as 6m.`);
  if (!bars.length) return paint();
  bars = bars.slice(0, 32);
  if (writeChords(bars, line.key) === writeChords(line.chords, line.key)) return paint();
  change(() => {
    if (/[A-Ga-g]/.test(text)) line.key = guessKey(bars);
    const fresh = blank(bars.length);
    line.bars = bars.map((b, i) => (JSON.stringify(b) === JSON.stringify(line.chords[i]) && line.bars[i] ? line.bars[i] : fresh[i]));
    line.chords = bars;
    rewrite();
  });
}
function moveKey(by: number) {
  change(() => {
    const at = note ? [line.bars.findIndex((b) => b.notes.includes(note!)), line.bars[bar!].notes.indexOf(note)] : null;
    line = inKey(line, mod12(line.key.tonic + by));
    if (at) note = line.bars[at[0]].notes[at[1]];
  });
}
function wish(w: Partial<Wish>) { change(() => { line.wish = { ...line.wish, ...w }; rewrite(); }); }

function edit(what: string) {
  if (!note || bar === null) return;
  const list = line.bars[bar].notes, i = list.indexOf(note), c = spanAt(allSpans(), note.at).chord;
  const later = list.filter((n) => n.at > note!.at + 1e-6).sort((a, b) => a.at - b.at)[0], end = (bar + 1) * line.beats;
  let next: Note | null = note;
  if (what === 'up' || what === 'down') next = nudge(note, what === 'up' ? 1 : -1, c, line.key);
  if (what === 'left' || what === 'right') next = otherStrings(note, what === 'right' ? 1 : -1);
  if (what === 'bend') next = { ...note, bend: note.bend ? undefined : 2, how: undefined, scoop: undefined };
  if (what === 'longer') next = { ...note, d: Math.min(end - note.at, note.d + 0.5) };
  if (what === 'shorter') next = { ...note, d: Math.max(0.5, note.d - 0.5) };
  if (what === 'drop') next = null;
  if (next === note || (what === 'longer' && next?.d === note.d)) return toast(what === 'left' || what === 'right' ? 'That note isn’t within reach there.' : 'That’s as far as it goes.');
  change(() => {
    if (next && what === 'longer') line.bars[bar!].notes = list.filter((n) => n === note || n.at < note!.at + 1e-6 || n.at >= note!.at + next!.d - 1e-6 || note!.ring);
    const now = line.bars[bar!].notes;
    if (next) now[now.indexOf(note!)] = next; else now.splice(i, 1);
    if (later) { delete later.how; }
    line.bars[bar!].kept = true; // changed by hand, so new lines leave it alone
    note = next ?? later ?? null;
  });
  if (note && !sound.isPlaying()) void sound.hear(note).catch(silent);
}

/* ---------- Keeping ---------- */

const same = (a: Line, b: Line) => JSON.stringify(a.bars.map((x) => x.notes)) === JSON.stringify(b.bars.map((x) => x.notes));
const isKept = () => kept.some((k) => same(k.line, line));
const titleOf = (l: Line) => `${writeChords(l.chords.slice(0, 4), l.key)}${l.chords.length > 4 ? ' …' : ''}`;
/** What was kept and what was passed over teaches whoever helps with the music. */
function tell(verdict: 'like' | 'pass') {
  const styles = [...new Set(line.bars.filter((b) => b.notes.length).map((b) => b.style))].filter(Boolean) as string[];
  const secs = Math.round(heard + (since ? (Date.now() - since) / 1000 : 0));
  sync.sendSwipe({
    id: `line-${line.bars[0].seed}`, title: titleOf(line), verdict, at: Date.now(), where: 'discover', slow: speed < 85,
    features: ['written', ...styles.map((s) => `skill:${s}`), ['', 'spacious', 'medium', 'busy'][line.wish.busy], `where:${line.wish.where}`, ...(line.wish.room ? ['fills'] : []), line.key.minor ? 'minor' : 'major'],
    about: { source: 'Written by the app', player: 'You', teaches: styles.map((s) => TEACH[s as Style]).join(' '), chords: writeChords(line.chords, line.key), bars: JSON.stringify(line.bars.map((b) => b.notes)).slice(0, 6000) },
    played: { full: speed < 85 ? 0 : secs, slow: speed < 85 ? secs : 0 },
  });
}
function keep() {
  if (isKept()) { kept = kept.filter((k) => !same(k.line, line)); toast('Taken out of My lines.'); }
  else { kept = [{ id: seed().toString(36), at: Date.now(), line: structuredClone(line), title: titleOf(line) }, ...kept]; tell('like'); toast('Kept in My lines.'); }
  save('kept', kept);
  paint();
}
const dialog = $<HTMLDialogElement>('#dialog');
function shelf() {
  menu.close();
  seen = gifts.map((g) => g.id);
  save('seen', seen);
  paint();
  const row = (k: Kept) => `<li><button data-do="open" data-id="${esc(k.id)}"><strong>${esc(k.title)}</strong><span>${esc(k.from ?? `${keyName(k.line.key)}, ${k.line.chords.length} bars, ${STYLES.find(([s]) => s === k.line.wish.style)![1].toLowerCase()}`)}</span></button>${k.from ? '' : `<button class="quiet" data-do="forget" data-id="${esc(k.id)}" aria-label="Remove ${esc(k.title)}">Remove</button>`}</li>`;
  dialog.innerHTML = `<div class="head"><h2>My lines</h2><button data-do="close">Done</button></div>${gifts.length ? `<h3>Made for you</h3><ul>${gifts.map(row).join('')}</ul>` : ''}${kept.length ? `${gifts.length ? '<h3>Kept</h3>' : ''}<ul>${kept.map(row).join('')}</ul>` : gifts.length ? '' : '<p>Tap the heart on a line you like, and it waits for you here.</p>'}`;
  if (!dialog.open) dialog.showModal();
}
/* ---------- Guided practice ---------- */

/** How fast each kind of playing is clean, as a percentage of the song's tempo, and when it was last practised. */
interface Skill { pace: number; at: number }
const skills = read<Partial<Record<Style, Skill>>>('skills', {});
const paceOf = (s: Style) => skills[s]?.pace ?? 60;
interface Step { style: Style; busy: Wish['busy']; mode: sound.Mode; why: string }
let session: { steps: Step[]; i: number; clean: number; missed: number; was: string; mode: sound.Mode; speed: number } | null = null;

/** The least fluent and longest untouched come first. */
function plan5(): Step[] {
  const due = (all: Style[]) => [...all].sort((a, b) => need(b) - need(a)), days = (s: Style) => (skills[s] ? Math.min(14, (Date.now() - skills[s]!.at) / 864e5) : 14);
  const need = (s: Style) => 100 - paceOf(s) + days(s) * 3 + Math.random() * 6;
  const [one, two] = due(DRILLS), [shape, other] = due(['voices', 'sixths', 'thirds', 'steel', 'open']);
  return [
    { style: one, busy: 2, mode: 'both', why: 'Warm up slowly.' }, { style: shape, busy: 2, mode: 'both', why: 'Two notes at once.' },
    { style: two, busy: paceOf(two) > 90 ? 3 : 2, mode: 'both', why: 'Fingers again, a new way.' }, { style: other, busy: 2, mode: 'both', why: 'A new shape.' },
    { style: 'melody', busy: 2, mode: 'both', why: 'Finish with music.' },
  ];
}
function step(): void {
  const s = session!, now = s.steps[s.i], from = JSON.parse(s.was) as Line, n = Math.min(from.chords.length, 4);
  Object.assign(s, { clean: 0, missed: 0 });
  const chords = from.chords.slice(0, n), w: Wish = { style: now.style, busy: now.busy, where: s.i % 2 ? 'middle' : from.wish.where, room: false, acoustic: from.wish.acoustic };
  line = { ...from, chords, wish: w, bars: write({ bars: chords, key: from.key, beats: from.beats }, w, blank(n)) };
  mode = now.mode; loop = bar = note = null; speed = paceOf(now.style);
  if (sound.isPlaying()) halt();
  paint();
  void play();
}
function sessionTools() {
  const s = session!, now = s.steps[s.i];
  return `<p><strong>${now.why}</strong> ${TEACH[now.style]} <span class="dots" aria-label="${s.i + 1} of ${s.steps.length}, ${s.clean} clean in a row">${s.steps.map((_, i) => `<i class="${i < s.i ? 'done' : i === s.i ? 'here' : ''}"></i>`).join('')}</span></p><div><button data-do="missed">Missed</button><button class="clean" data-do="clean">Clean</button><button class="quiet" data-do="skipstep">Skip</button></div>`;
}
function rate(clean: boolean) {
  const s = session;
  if (!s) return;
  const kind = s.steps[s.i].style, pace = Math.max(35, Math.min(130, paceOf(kind) + (clean ? 3 : -5)));
  skills[kind] = { pace, at: Date.now() };
  save('skills', skills);
  s.clean = clean ? s.clean + 1 : 0;
  s.missed = clean ? 0 : s.missed + 1;
  if (s.clean >= 3) { toast(`${named(kind)}: now at ${pace}%.`); return ahead(); }
  // Two misses in a row: less to play, until it is clean.
  if (s.missed === 2 && line.chords.length > 1) { loop = [0, Math.ceil(line.chords.length / 2)]; toast('Just the first half, a little slower.'); }
  else if (clean && loop) { loop = null; toast('Now the whole thing.'); }
  setSpeed(pace);
}
function ahead() {
  const s = session!;
  if (++s.i < s.steps.length) return step();
  toast('That’s today’s practice done.');
  leave();
}
function leave() {
  const s = session;
  if (!s) return;
  halt();
  session = null;
  line = JSON.parse(s.was) as Line; mode = s.mode; speed = s.speed; loop = bar = note = null; past = [];
  paint();
}
function begin() {
  menu.close();
  if (session) return leave();
  halt();
  session = { steps: plan5(), i: 0, clean: 0, missed: 0, was: JSON.stringify(line), mode, speed };
  climbing = false;
  past = [];
  step();
}

/* ---------- Playing ---------- */

function halt() { sound.stop(); if (since) heard += (Date.now() - since) / 1000; since = 0; }
function round(n: number): sound.Plan | null {
  if (climbing && speed < 100 && n % 2 === 0) { speed = Math.min(100, speed + 5); $('#speed').textContent = `${speed}%`; if (speed === 100) toast('Up to full speed.'); return plan(); }
  return null;
}
/** Once it has been played, the rest of the guitar is saved quietly for use without a connection. */
let stowed = false;
async function stow() {
  if (stowed || framed || !navigator.serviceWorker?.controller) return;
  stowed = true;
  for (let f = 0; f <= 12; f++) for (let s = 0; s < 6; s++) for (const t of ['full', 'soft']) if (s || f !== 7) try { await fetch(new URL(`./guitar/s${s}-f${f}-${t}.mp3`, document.baseURI)); } catch { stowed = false; return; }
}
async function play() {
  if (sound.isPlaying()) { halt(); return paint(); }
  $('#go').classList.add('wait');
  try { await sound.play(plan(), round, !loop && bar !== null ? bar * line.beats : undefined); since = Date.now(); void stow(); } catch (e) { silent(e); }
  $('#go').classList.remove('wait');
  playButton();
}
const setSpeed = (to: number) => { speed = Math.max(30, Math.min(130, to)); if (sound.isPlaying()) void sound.change(plan()).catch(silent); paint(); };
function setLoop(to: [number, number] | null) { loop = to; if (sound.isPlaying()) void sound.change(plan()).catch(silent); paint(); }

const ACTS: Record<string, (el: HTMLElement) => void> = {
  play: () => void play(),
  new: () => {
    if (heard + (since ? (Date.now() - since) / 1000 : 0) > 4 && !isKept()) tell('pass');
    heard = 0; since = since && Date.now();
    change(() => { const s = blank(line.bars.length); line.bars = line.bars.map((b, i) => (b.kept ? b : s[i])); rewrite(); });
    if (line.bars.every((b) => b.kept)) toast('Every bar is held. Tap one and let it change.');
  },
  keep, shelf,
  menu: () => { if (session) return leave(); if (menu.open) menu.close(); else menu.showModal(); },
  shut: () => menu.close(),
  session: begin, clean: () => rate(true), missed: () => rate(false), skipstep: () => ahead(),
  undo: () => { const was = past.pop(); if (was) { line = JSON.parse(was); note = null; settle(); } },
  roll: (el) => { const by = way(line.key.tonic, +el.dataset.v!); if (by) moveKey(by); },
  tempo: (el) => change(() => { line.tempo = Math.max(40, Math.min(200, line.tempo + +el.dataset.by!)); }),
  beats: () => change(() => { line.beats = line.beats === 4 ? 3 : 4; line.bars.forEach((b) => { b.kept = false; }); rewrite(); }),
  style: (el) => wish({ style: el.dataset.v as Wish['style'] }),
  busy: (el) => wish({ busy: +el.dataset.v! as Wish['busy'] }),
  where: (el) => wish({ where: el.dataset.v as Wish['where'] }),
  acoustic: () => wish({ acoustic: !line.wish.acoustic }),
  room: () => wish({ room: !line.wish.room }),
  speed: (el) => setSpeed(speed + +el.dataset.by!),
  climb: () => { climbing = !climbing; if (climbing) { toast('5% faster every second time round.'); if (speed > 95) return setSpeed(60); } paint(); },
  mode: (el) => { mode = el.dataset.v as sound.Mode; if (sound.isPlaying()) void sound.change(plan()).catch(silent); paint(); },
  feel: (el) => { feel = el.dataset.v as sound.Feel; if (sound.isPlaying()) void sound.change(plan()).catch(silent); paint(); },
  rebar: () => { if (bar === null) return; const i = bar; change(() => { line.bars[i] = { seed: seed(), notes: [] }; rewrite([i], { ...line.wish, room: false }); }); },
  restyle: (el) => { if (bar === null) return; const i = bar; change(() => { line.bars[i] = { seed: seed(), notes: [] }; rewrite([i], { ...line.wish, room: false, style: (el as HTMLSelectElement).value as Style }); line.bars[i].kept = true; }); },
  lock: () => { if (bar !== null) { const i = bar; change(() => { line.bars[i].kept = !line.bars[i].kept; }); } },
  clear: () => { if (bar !== null) { const i = bar; change(() => { line.bars[i] = { ...line.bars[i], notes: [], kept: true }; }); } },
  loop: () => { if (bar === null) return; setLoop(loop && loop[0] <= bar && loop[1] > bar ? null : loop ? [Math.min(loop[0], bar), Math.max(loop[1], bar + 1)] : [bar, bar + 1]); },
  unloop: () => setLoop(null),
  edit: (el) => edit(el.dataset.v!),
  close: () => dialog.close(),
  open: (el) => { const k = [...gifts, ...kept].find((x) => x.id === el.dataset.id); if (!k) return; leave(); dialog.close(); halt(); remember(); line = inKey(structuredClone(k.line), line.key.tonic); bar = note = loop = null; heard = 0; settle(); },
  forget: (el) => { kept = kept.filter((k) => k.id !== el.dataset.id); save('kept', kept); paint(); shelf(); },
};
document.addEventListener('click', (e) => {
  const el = (e.target as Element).closest<HTMLElement>('[data-do]');
  if (el) ACTS[el.dataset.do!]?.(el);
  else if (e.target === dialog) dialog.close();
  else if (e.target === menu) menu.close();
  // A clicked button lets go of the keyboard, or Space would press it again.
  if (e.detail && (document.activeElement instanceof HTMLButtonElement || document.activeElement === reel) && !dialog.open && !menu.open) (document.activeElement as HTMLElement).blur();
});
$('#ideas').addEventListener('change', (e) => { const s = e.target as HTMLSelectElement; if (s.value) { leave(); halt(); change(() => { line = start(+s.value); bar = note = loop = null; }); menu.close(); } s.value = ''; s.blur(); });
$('#tools').addEventListener('change', (e) => { const s = e.target as HTMLSelectElement; if (s.id === 'restyle' && s.value) ACTS.restyle(s); });
$('#chords-form').addEventListener('submit', (e) => { e.preventDefault(); $('#chords').blur(); });
$('#chords').addEventListener('blur', (e) => takeChords((e.target as HTMLInputElement).value));

document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || dialog.open || menu.open || /^(INPUT|SELECT)$/.test((document.activeElement ?? document.body).tagName)) return;
  const k = e.key.toLowerCase(), modes: sound.Mode[] = ['both', 'line', 'band'];
  const hop = (by: number) => { const all = notes().sort((a, b) => a.at - b.at || a.spots[0].s - b.spots[0].s), i = note ? all.indexOf(note) + by : all.findIndex((n) => n.at >= (bar ?? 0) * line.beats); note = all[(i + all.length) % all.length] ?? null; if (note) { bar = Math.floor(note.at / line.beats + 1e-6); if (!sound.isPlaying()) void sound.hear(note).catch(silent); } paint(); };
  const act = ({
    ' ': () => void play(), n: () => ACTS.new($('#go')), b: () => { if (bar === null) toast('Tap a bar first.'); else ACTS.rebar($('#go')); }, k: keep, c: () => rate(true), x: () => rate(false), p: begin, z: () => ACTS.undo($('#go')),
    '-': () => moveKey(-1), _: () => moveKey(-1), '+': () => moveKey(1), '=': () => moveKey(1),
    l: () => { if (loop) setLoop(null); else if (bar !== null) setLoop([bar, bar + 1]); else toast('Tap a bar first.'); },
    t: () => { mode = modes[(modes.indexOf(mode) + 1) % 3]; toast({ both: 'Line and band', line: 'Just the line', band: 'Just the band' }[mode]); if (sound.isPlaying()) void sound.change(plan()).catch(silent); paint(); }, m: () => ACTS.menu($('#go')),
    arrowleft: () => hop(-1), arrowright: () => hop(1), arrowup: () => (note ? edit('up') : setSpeed(speed + 5)), arrowdown: () => (note ? edit('down') : setSpeed(speed - 5)),
    backspace: () => edit('drop'), delete: () => edit('drop'), escape: () => { note = bar = null; paint(); }, '?': () => { menu.showModal(); menu.querySelector('details')!.open = true; },
  } as Record<string, () => void>)[k];
  if (!act || (k === ' ' && document.activeElement instanceof HTMLButtonElement)) return;
  e.preventDefault();
  act();
});

(function frame() { requestAnimationFrame(frame); sheet.move(sound.place()); })();
// A swipe across the tab turns to a new line, or back to the last one.
let swipe: { x: number; y: number } | null = null;
$('.paper').addEventListener('touchstart', (e) => { swipe = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
$('.paper').addEventListener('touchend', (e) => {
  if (!swipe || session) return;
  const x = e.changedTouches[0].clientX - swipe.x, y = e.changedTouches[0].clientY - swipe.y;
  if (Math.abs(x) > 70 && Math.abs(y) < 45) ACTS[x < 0 ? 'new' : 'undo']($('#go'));
}, { passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden && sound.isPlaying()) { halt(); paint(); } });

/* ---------- Lines sent by whoever helps ---------- */

/** Reads a line written outside the app. Without notes of its own, the app writes them. */
function gift(id: string, text: string, at: number, d: Record<string, unknown>): Kept | null {
  const key = parseKey(String(d.key ?? '')), chords = readChords(String(d.chords ?? ''), key ?? { tonic: 7, minor: false });
  if (!chords.bars.length || chords.bad.length) return null;
  const k = key ?? guessKey(chords.bars), beats = d.beats === 3 ? 3 : 4, w = { ...WISH, ...(d.wish as Partial<Wish>) };
  if (!STYLES.some(([s]) => s === w.style)) w.style = 'mix';
  const n = chords.bars.length, own = Array.isArray(d.notes) ? (d.notes as Note[]).filter((x) => x && x.at >= 0 && x.at < n * beats && x.d > 0 && Array.isArray(x.spots) && x.spots.length && x.spots.every((p) => p.s >= 0 && p.s <= 5 && p.f >= 0 && p.f <= 22)) : null;
  const bars = own?.length ? blank(n).map((b, i) => ({ ...b, kept: true, notes: own.filter((x) => Math.floor(x.at / beats + 1e-6) === i) })) : write({ bars: chords.bars, key: k, beats }, w, seedsFor(n, random(Number(d.seed) || at)).map((s) => ({ seed: s, notes: [] })));
  return { id: `gift-${id}`, at, title: String(d.title ?? text).slice(0, 80), from: text.slice(0, 120), line: { chords: chords.bars, key: k, beats, tempo: Math.max(40, Math.min(200, Number(d.tempo) || 76)), wish: w, bars } };
}
void sync.connect({
  requests: (all) => { gifts = all.flatMap((r) => (r.line ? gift(r.id, r.text, r.at, r.line) ?? [] : [])); paint(); },
  routines: () => {}, videos: () => {}, licks: () => {},
}).catch(() => {});
if ('serviceWorker' in navigator && !framed && import.meta.env.PROD) {
  // Answers the service worker, so an update never reloads the page while someone is playing.
  navigator.serviceWorker.addEventListener('message', (e) => e.ports[0]?.postMessage('fine'));
  navigator.serviceWorker.startMessages();
}
if ('serviceWorker' in navigator && !framed && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => {});
paint();

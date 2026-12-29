import '@fontsource/familjen-grotesk/latin-500.css';
import '@fontsource/familjen-grotesk/latin-600.css';
import '@fontsource/familjen-grotesk/latin-700.css';
import '@fontsource/libre-caslon-condensed/latin-600.css';
import './style.css';
import * as audio from './audio';
import { isDue, isMastered, localDate, newProgress, rep, RULES, setOtherKey, useKey } from './core/gate';
import { chordName, chordStarts, DEFAULT_KEYS, keyName, nashville, parseChart, parseKey, transposeChord, transposeKey } from './core/theory';
import { answers, appeal, barStarts, chartOf, features, generate, learn, lickLength, phraseOf, recipeId, recipeNotes, OPEN, SKILLS, skills, title, toTex, type Pack, type Recipe, type Skill, type Weights } from './core/generate';
import { loadPacks, renderRecipe, type Mix } from './packs';
import * as sync from './sync';
import { toVideo, type Request, type Routine, type Step, type Video } from './sync';
import * as store from './store';
import { GitHub, readCode, saveCode, savedCode } from './github';
import type { Lick, Settings, Song, Take } from './store';
import { Score, strings, type Shape } from './score';
import { drawTab, inspect, type Change, type TabView } from './tab';
import { Wave } from './wave';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const app = $('#app');
const dialog = $<HTMLDialogElement>('#dialog');
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const TAGS = ['Pick blocking', 'Palm blocking', 'Volume swells', 'Bar slants', 'Hybrid picking', 'Fingerstyle'];
const KEY_CHOICES = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F'].flatMap((k) => [k, keyName(parseKey(k + 'm')!)]);

/* ---------- State ---------- */

let songs: Song[] = [];
let licks: Lick[] = [];
let settings: Settings = {
  keys: { play: 'PageDown', loop: 'l', slower: 'PageUp', next: 'n', clean: 'c', miss: 'x', record: 'r' },
  earSpeed: 70,
  minor: 'sixth',
  key: 0,
  recordOverTrack: true,
  taste: {},
  seen: [],
  videos: {},
  marks: {},
};
let view: 'today' | 'discover' | 'routines' | 'timer' | 'practice' | 'edit' = 'today';
let mix: Mix = 'both';
/** Whether the open lick has a backing part of its own. */
let hasBand = false;
/** Bumped on every screen change, so late results from an old screen are dropped. */
let visit = 0;

let open: { song: Song; buffer: AudioBuffer; peaks: Float32Array } | null = null;
let lick: Lick | null = null;
let keyIndex = 0;
let ear = true;
let speed = RULES.start;
let take: Take | null = null;
let heard: 'original' | 'mine' | 'both' | null = null;
let recording: 'no' | 'starting' | 'yes' = 'no';
let stopRecording = false;
let tab: TabView | null = null;
let waves: Wave[] = [];
const revealed = new Set<string>();

const today = () => localDate();
const songOf = (l: Lick) => songs.find((s) => s.id === l.songId);
const queue = () => licks.filter((l) => l.shelf !== 'later' && isDue(l.progress, today()))
  .sort((a, b) => a.progress.due.localeCompare(b.progress.due) || Number(b.shelf === 'favourite') - Number(a.shelf === 'favourite'));
const saveLick = (given: Lick) => {
  const l = { ...given, updated: Date.now() };
  if (lick?.id === l.id) lick = l;
  licks = licks.some((x) => x.id === l.id) ? licks.map((x) => (x.id === l.id ? l : x)) : [...licks, l];
  sync.sendLick(l, songOf(l));
  return store.put('licks', l);
};
const saveSettings = () => store.put('settings', { id: 'main', value: settings });

let toastTimer = 0;
function toast(text: string) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('on'), 2600);
}

function leave() {
  if (view === 'discover') countHeard();
  audio.stop();
  if (recording !== 'no') stopRecording = true;
  tab?.destroy();
  tab = null;
  waves.forEach((w) => w.destroy());
  waves = [];
  heard = null;
  visit++;
}

async function openSong(id: string) {
  if (open?.song.id === id && !open.song.recipe) return open;
  const song = songs.find((s) => s.id === id)!, here = visit;
  let buffer: AudioBuffer;
  if (song.recipe) {
    const pack = await packOf(song.recipe);
    hasBand = pack.backings > 0;
    buffer = await renderRecipe(song.recipe, pack, mix);
  } else {
    const row = await store.get('audio', id);
    if (!row) throw new Error('missing audio');
    buffer = await audio.decode(row.file);
  }
  const ready = { song, buffer, peaks: audio.peaks(buffer) };
  // A slow recording must not replace the one opened after it.
  if (here === visit) open = ready;
  return ready;
}

const packOf = async (r: Recipe): Promise<Pack> => {
  const p = (await loadPacks()).find((x) => x.id === r.pack);
  if (!p) throw new Error('missing pack');
  return p;
};

/** A lick made of recorded performances, ready to save. */
function lickFrom(r: Recipe, pack: Pack, skill?: Skill): { song: Song; lick: Lick } {
  const id = recipeId(r), duration = lickLength(r, pack), tex = toTex(r, pack);
  const name = title(r, pack, skill), same = licks.filter((l) => l.id !== 'lick-' + id && l.name.replace(/ \(\d+\)$/, '') === name).length;
  return {
    song: { id: 'song-' + id, title: pack.name, duration, recipe: r },
    lick: {
      id: 'lick-' + id, songId: 'song-' + id, name: same ? `${name} (${same + 1})` : name, start: 0, end: duration, key: pack.key, chart: chartOf(r, pack),
      bars: barStarts(r, pack), tags: [], ...(tex ? { tab: { name: 'The fingering you hear', firstBar: 1, tex } } : {}), progress: newProgress(today(), pack.shifts ? [Math.max(...pack.shifts), Math.min(...pack.shifts)] : DEFAULT_KEYS),
    },
  };
}

async function keep(song: Song, l: Lick) {
  if (!songs.some((s) => s.id === song.id)) songs.push(song);
  await store.put('songs', song);
  await saveLick({ ...(licks.find((x) => x.id === l.id) ?? l), shelf: l.shelf });
}

/** A small key cap. Only shown to someone with a keyboard. */
const kbd = (k: string) => `<kbd aria-hidden="true">${esc(k)}</kbd>`;
/** The cap for a job that can be given another key in Settings. */
const capOf = (a: string) => (settings.keys[a] ? kbd(keyLabel(settings.keys[a])) : '');

const TABS = [['discover', 'Discover'], ['today', 'Practice'], ['routines', 'Routines']];
const nav = () => `<nav class="tabs">${TABS.map(([a, t], i) => `<button data-act="${a}" ${view === a ? 'aria-current="page"' : ''}>${t}${kbd(String(i + 1))}</button>`).join('')}<button class="help" data-act="shortcuts">All keys${kbd('?')}</button></nav>`;

/* ---------- Today ---------- */

const keyOf = (l: Lick, shift: number) => { const k = parseKey(l.key); return k ? keyName(transposeKey(k, shift)) : shift ? `${shift > 0 ? '+' : ''}${shift}` : 'Home'; };

const ladder = (l: Lick) => `<div class="ladder">${l.progress.keys.map((k) => `
  <div class="rung"><span>${esc(keyOf(l, k.shift))}</span><i><b style="width:${k.tempo}%"></b></i><span class="num">${k.done ? 'Done' : k.tempo + '%'}</span></div>`).join('')}</div>`;

function status(l: Lick) {
  if (isMastered(l.progress)) return 'Mastered';
  if (isDue(l.progress, today())) return '<span class="due">Due</span>';
  const [y, m, d] = l.progress.due.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

let shelf: 'all' | 'favourite' | 'later' = 'all';
function showToday() {
  leave();
  view = 'today';
  const due = queue(), first = due[0] ?? licks.find((l) => l.shelf !== 'later') ?? licks[0];
  const kept = Object.entries(settings.videos).flatMap(([id, on]) => { const v = videos.find((x) => x.id === id); return v ? [{ v, on }] : []; });
  const on = (x: string | undefined) => shelf === 'all' || x === shelf;
  const rows = [...licks].sort((a, b) => Number(b.shelf === 'favourite') - Number(a.shelf === 'favourite') || Number(a.shelf === 'later') - Number(b.shelf === 'later')).filter((l) => on(l.shelf))
    .map((l) => `<button class="row" data-act="practise" data-id="${l.id}"><span><strong>${esc(l.name)}</strong><span class="soft">${esc(songOf(l)?.title ?? '')}</span></span>${l.shelf === 'favourite' ? `<span class="fav">${ICONS.star}</span>` : ''}<span>${l.shelf === 'later' ? 'Later' : status(l)}</span><span class="num">${l.progress.keys[0].tempo}%</span></button>`);
  const seenVideos = kept.filter((k) => on(k.on)).map(({ v, on: s }) => `<button class="row" data-act="open-video" data-id="${esc(v.id)}"><span><strong>${esc(v.title)}</strong><span class="soft">${esc(v.player)}</span></span>${s === 'favourite' ? `<span class="fav">${ICONS.star}</span>` : ''}<span>${s === 'later' ? 'Later' : 'Video'}</span></button>`);
  app.innerHTML = `<div class="page"><div class="today">
    <section class="next ${first ? hueOf(first) : ''}">${first ? `
      <p>${due.length ? `${due.length} lick${due.length > 1 ? 's' : ''} to play today` : 'Nothing is due today. Play one anyway?'}</p>
      <h1>${esc(first.name)}</h1>
      <p>${esc(songOf(first)?.title ?? '')}${first.tags.length ? ' · ' + first.tags.map(esc).join(', ') : ''}</p>
      <button class="go" data-act="practise" data-id="${first.id}">Practice</button>
      <p class="changes" aria-label="Chords">${parseChart(first.chart).bars.flat().map((c) => chordName(c, parseKey(first.key) ?? { tonic: 0, minor: false })).filter((c, i, all) => c !== all[i - 1]).slice(0, 8).map((c) => `<span>${esc(c)}</span>`).join(' ')}</p>${ladder(first)}` : `
      <h1>Find your first lick</h1><p>Swipe through a few and keep the ones you want to play.</p>
      <button class="go" data-act="discover">Discover</button>`}
    </section>
    <section class="lists">
      <div><div class="head"><h2>Your collection</h2><button class="plain" data-act="settings">Settings</button></div>
<div class="seg wide" role="group" aria-label="Show">${(['all', 'favourite', 'later'] as const).map((x) => `<button data-act="shelf" data-s="${x}" aria-pressed="${x === shelf}">${{ all: 'Everything', favourite: 'Favorites', later: 'Later' }[x]}</button>`).join('')}</div>
        ${[...rows, ...seenVideos].join('') || `<p class="soft pad">${{ all: 'What you keep shows up here.', favourite: 'Tap the star on a card to put it here.', later: 'Swipe a card up to put it here.' }[shelf]}</p>`}
      </div>
      <div><div class="head"><h2>Recordings</h2><button class="main" data-act="add-song">Open a recording</button></div>
        ${songs.filter((s) => !s.recipe).map((s) => `<button class="row" data-act="new-lick" data-id="${s.id}"><span><strong>${esc(s.title)}</strong><span class="soft">${clock(s.duration)}</span></span><span>Pick a phrase</span></button>`).join('')}
        <p class="soft" style="margin-top:12px">CD rips and Bandcamp downloads work well. Files stay on this device.${store.persistent ? '' : ' Storage is blocked here, so nothing will be kept after you close this page.'}</p>
      </div>
    </section></div>${nav()}</div>`;
}

function pickFile(accept: string, done: (f: File) => void) {
  const i = document.createElement('input');
  i.type = 'file';
  i.accept = accept;
  i.onchange = () => i.files?.[0] && done(i.files[0]);
  i.click();
}

async function addSong(file: File) {
  toast('Reading the recording…');
  try {
    const buffer = await audio.decode(file);
    const song: Song = { id: store.newId(), title: file.name.replace(/\.[^.]+$/, ''), duration: buffer.duration };
    await store.put('audio', { id: song.id, file: new Blob([await file.arrayBuffer()], { type: file.type }) });
    await store.put('songs', song);
    songs.push(song);
    open = { song, buffer, peaks: audio.peaks(buffer) };
    await showEdit(song.id);
  } catch (e) {
    toast(e instanceof DOMException && e.name === 'QuotaExceededError'
      ? 'There is no room left on this device for that recording.'
      : 'This device can’t open that file. Try MP3, M4A, WAV or FLAC. Protected Apple Music tracks won’t open.');
  }
}

/* ---------- Practice ---------- */

const shift = () => lick!.progress.keys[keyIndex].shift;
/** The keys a lick can be played in and still sound like the guitar it was recorded on. */
const keysOf = (pack?: Pack | null) => (pack ? [0, ...(pack.shifts ?? [])].sort((a, b) => a - b) : Array.from({ length: 13 }, (_, i) => i - 6));
/** The key chosen for every card, or the closest one this lick has. */
const chosenKey = (pack: Pack) => keysOf(pack).reduce((a, b) => (Math.abs(b - settings.key) < Math.abs(a - settings.key) ? b : a));
const stepper = (name: string, now: number, all: number[]) => `<div class="keys" role="group" aria-label="Key"><button data-act="key-step" data-by="-1" aria-label="Lower the key" ${now <= all[0] ? 'disabled' : ''}>♭</button><span aria-live="polite">${esc(name)}</span><button data-act="key-step" data-by="1" aria-label="Raise the key" ${now >= all[all.length - 1] ? 'disabled' : ''}>♯</button></div>`;
/** The tab for a key: the one fingered for it when there is one, or else moved along the neck. */
const inKey = (l: Lick, r: Recipe | undefined, pack: Pack | null, by: number): [Lick, number] => {
  const tex = by && pack && r ? toTex(r, pack, by) : '';
  return tex ? [{ ...l, tab: { ...l.tab!, tex } }, 0] : [l, by];
};
/** Where the open lick came from, if it came with the app. */
let openPack: Pack | null = null;
function setKey(to: number) {
  const { progress, index } = useKey(lick!.progress, to);
  lick = { ...lick!, progress };
  keyIndex = index;
}
/** Up or down a semitone. On licks that came with the app, every other card follows. */
async function stepKey(by: number) {
  if (recording !== 'no') return;
  const pack = view === 'practice' ? openPack : cards[0]?.kind === 'lick' ? cards[0].pack : null;
  if (view === 'discover' && !pack) return;
  const all = keysOf(pack), now = view === 'practice' ? shift() : chosenKey(pack!), to = all[all.indexOf(now) + by];
  if (to === undefined) return;
  if (pack) { settings.key = to; void saveSettings(); }
  const on = audio.playing() && !heard, at = audio.progress();
  if (view === 'practice') {
    setKey(to);
    if (!ear) speed = lick!.progress.keys[keyIndex].tempo;
    paintPractice();
    if (on) await playLoop(at);
  } else {
    paintCardKey();
    void drawCardTab(cards[0] as LickCard);
    if (on) await playCard(at);
  }
}
const songKey = () => open!.song.id + (open!.song.recipe ? mix : '');
/** The phrase at the current speed and key. */
const phraseNow = (atSpeed = speed) => phraseAt(atSpeed / 100, shift());
async function phraseAt(rate: number, semitones: number): Promise<AudioBuffer> {
  const { song, buffer } = open!, l = lick!, r = song.recipe;
  if (!r) return audio.renderPhrase(buffer, songKey(), l.start, l.end, rate, semitones, false);
  // Start from the take nearest this speed and key, so there is little or nothing left to stretch.
  const pack = await packOf(r), slow = !!pack.slow && rate < 0.82, near = !semitones || !!pack.shifts?.includes(semitones), base = slow ? pack.slow! : 1;
  const b = await renderRecipe(r, pack, mix, { slow, shift: near ? semitones : 0 });
  return near && Math.abs(rate - base) < 0.001 ? b : audio.renderPhrase(b, `${songKey()}|${slow}|${near ? semitones : 0}`, 0, b.duration, rate / base, near ? 0 : semitones, true);
}

async function showPractice(id: string, autoplay = false, plan: { tempo?: number; shift?: number; ear?: boolean } = {}) {
  leave();
  mix = 'both';
  const here = visit;
  view = 'practice';
  lick = licks.find((l) => l.id === id)!;
  app.innerHTML = '<p class="boot">Opening the recording…</p>';
  await new Promise((r) => setTimeout(r, 20));
  try {
    await openSong(lick.songId);
  } catch {
    if (here !== visit) return;
    toast(songOf(lick)?.recipe ? 'That lick needs a connection the first time it plays.' : 'That recording is missing from this device. Open it again to practise this lick.');
    return showToday();
  }
  if (here !== visit) return;
  if (open!.song.recipe) await timeChords(lick, open!.song.recipe);
  if (here !== visit) return;
  const nextKey = lick.progress.keys.findIndex((k) => !k.done);
  openPack = open!.song.recipe ? await packOf(open!.song.recipe) : null;
  if (here !== visit) return;
  setKey(plan.shift ?? (openPack ? chosenKey(openPack) : lick.progress.keys[lick.progress.keys[0].done && nextKey > 0 ? nextKey : 0].shift));
  ear = plan.ear ?? !revealed.has(lick.id + today());
  speed = plan.tempo ?? (ear ? settings.earSpeed : lick.progress.keys[keyIndex].tempo);
  take = (await store.all('takes')).filter((t) => t.lickId === lick!.id).sort((a, b) => b.at - a.at)[0] ?? null;
  if (here !== visit) return;
  paintPractice();
  if (autoplay) playLoop();
  else void phraseNow();
}

/** A chord's name and its Nashville number, in the key being played. */
const splitNumber = (n: string) => {
  const [, degree, rest] = /^(b?\d)(.*)$/.exec(n)!, [, minor, extra] = /^(m(?!aj)|)(.*)$/.exec(rest)!;
  return [degree + minor, extra];
};

/** Every chord of a lick with the beat it comes in on, for writing above the tab. */
function changesOf(l: Lick, by = 0, numbers = false): Change[] {
  const key = parseKey(l.key), now = transposeKey(key ?? { tonic: 0, minor: false }, by);
  return parseChart(l.chart).bars.slice(0, l.bars.length).flatMap((bar, i) => {
    const starts = chordStarts(bar);
    return bar.map((c, j) => {
      const moved = transposeChord(c, by);
      return { bar: i, at: starts[j], name: chordName(moved, now), number: key && numbers ? splitNumber(nashville(moved, now, settings.minor)) : undefined };
    });
  });
}

/** Licks kept before chords had lengths get them from the lick they came from. */
async function timeChords(l: Lick, r: Recipe) {
  const pack = await packOf(r), chart = chartOf(r, pack);
  if (l.chart !== chart && l.chart === chart.replace(/:[\d.]+/g, '')) await saveLick({ ...l, chart });
}

function chordLane(l: Lick, by: number) {
  const key = parseKey(l.key), { bars } = parseChart(l.chart);
  if (!bars.length) return '';
  const home = key ?? { tonic: 0, minor: false }, now = transposeKey(home, by);
  return `<div class="chords">${l.bars.map((_, i) => `<div data-bar="${i}">${(bars[i] ?? []).map((c) => {
    const moved = transposeChord(c, by), n = nashville(moved, now, settings.minor);
    const [degree, extra] = splitNumber(n);
    return `<span><span class="big">${esc(chordName(moved, now))}</span>${key ? `<span class="nash">${degree}${extra ? `<sup>${esc(extra)}</sup>` : ''}</span>` : ''}</span>`;
  }).join('')}</div>`).join('')}</div>`;
}

function paintPractice() {
  if (open?.song.id !== lick!.songId) return; // still opening
  const l = lick!, k = l.progress.keys[keyIndex];
  tab?.destroy();
  tab = null;
  waves.forEach((w) => w.destroy());
  app.innerHTML = `<div class="practice ${hueOf(l)}">
    <header class="bar">
      <button class="plain" data-act="today" aria-label="Back to today">‹ Today</button>
      <span class="title">${esc(l.name)}</span>
      ${stepper(keyOf(l, k.shift), k.shift, keysOf(openPack))}
      <div class="seg" role="group" aria-label="View"><button data-act="ear" aria-pressed="${ear}">By ear</button><button data-act="reveal" aria-pressed="${!ear}">Tab${kbd('T')}</button></div>
      <button class="plain icon ${l.shelf === 'favourite' ? 'on' : ''}" data-act="fav" aria-label="Favorite" aria-pressed="${l.shelf === 'favourite'}">${ICONS.star}</button><button class="plain" data-act="edit">Edit</button><button class="plain" data-act="next">Next${capOf('next') || ' ›'}</button><button class="plain help" data-act="shortcuts">All keys${kbd('?')}</button>
    </header>
    ${(ear || !l.tab) && chordLane(l, k.shift) || '<div></div>'}
    <section class="sheet" id="sheet">${ear ? `<div class="ear"><p class="big">${esc(keyOf(l, k.shift))}</p><p>Find it by ear first, then check yourself.</p><button data-act="reveal">Show the tab</button></div>` : '<div id="tab"></div><div id="head"></div>'}</section>
    <div class="wave" id="wave"></div>
    <footer class="deck">
      <div class="hand"><button class="play" data-act="play"><span id="play">Play</span>${kbd('Space')}</button><button data-act="loop">Restart${capOf('loop')}</button><button data-act="slower">−10%${kbd('⇧↓')}</button></div>
      <div class="meter">
        <div class="speed"><button data-act="nudge" data-by="-1" aria-label="1% slower">−</button><span class="big" id="speed"></span><button data-act="nudge" data-by="1" aria-label="1% faster">+</button></div>
        <div class="pips" id="pips"></div>
        <div class="ab" id="ab"></div>
      </div>
      <div class="hand"><button data-act="miss">Miss${capOf('miss')}</button><button class="clean" data-act="clean">Clean${capOf('clean')}</button><button class="rec" data-act="record"><span id="rec">Record</span>${capOf('record')}</button></div>
    </footer></div>`;
  const pad = (l.end - l.start) * 0.04;
  waves = [new Wave($('#wave'), {
    peaks: open!.peaks, duration: open!.song.duration, view: [l.start - pad, l.end + pad], phrase: [l.start, l.end], bars: l.bars, draw: false,
    onTap: (t) => { if (t >= l.start && t < l.end) playLoop((t - l.start) / (l.end - l.start)); },
  })];
  paintMeter();
  if (!ear) void paintTab();
}

function paintMeter() {
  if (view !== 'practice') return;
  const k = lick!.progress.keys[keyIndex];
  $('#speed').textContent = speed + '%';
  $('#pips').innerHTML = Array.from({ length: RULES.cleanReps }, (_, i) => `<i class="${i < k.streak ? 'on' : ''}"></i>`).join('')
    + `<span>${k.done ? 'This key is done' : speed === k.tempo ? `clean at ${k.tempo}%` : `Goal is ${k.tempo}%. <button data-act="goal">Go there</button>`}</span>`;
  $('#play').textContent = audio.playing() && !heard && recording === 'no' ? 'Stop' : 'Play';
  const r = $('#rec');
  r.textContent = recording === 'no' ? 'Record' : 'Stop';
  r.parentElement!.classList.toggle('on', recording === 'yes');
  const parts = !open!.song.recipe || !hasBand || recording !== 'no' ? '' : `<div class="seg" role="group" aria-label="What plays">${(['both', 'band', 'lead'] as const).map((m) => `<button data-act="mix" data-m="${m}" aria-pressed="${mix === m}">${{ both: 'Band and lead', band: 'Band', lead: 'Lead' }[m]}</button>`).join('')}</div>`;
  $('#ab').innerHTML = parts + (recording === 'yes' ? '<span>Recording. Play along now.</span>' : take
    ? (['original', 'mine', 'both'] as const).map((w) => `<button data-act="hear" data-w="${w}" aria-pressed="${heard === w}">${{ original: 'Original', mine: 'My take', both: 'Back to back' }[w]}</button>`).join('')
    : '');
}

function tabColors() {
  const soft = document.createElement('i');
  soft.style.color = 'var(--soft)';
  document.body.append(soft);
  const colors = { ink: getComputedStyle(document.body).color, soft: getComputedStyle(soft).color };
  soft.remove();
  return colors;
}

async function paintTab() {
  const host = $('#tab'), here = visit, l = lick!, at = keyIndex;
  if (!l.tab) {
    host.innerHTML = '<div class="ear"><p>This lick has no tab yet. The chords and your ears will do, or add a Guitar Pro or MusicXML file.</p><button data-act="add-tab">Add a tab file</button></div>';
    return;
  }
  try {
    await document.fonts.ready;
    const [moved, by] = inKey(l, songOf(l)?.recipe, openPack, shift());
    const v = await drawTab(host, moved, by, tabColors(), changesOf(l, shift(), true));
    if (here !== visit || !host.isConnected || at !== keyIndex) return v?.destroy();
    tab = v;
  } catch (e) {
    console.error(e);
    if (host.isConnected) host.innerHTML = '<div class="ear"><p>The tab couldn’t be drawn. Try another file from Edit.</p></div>';
  }
}

let starting = 0;
async function playLoop(from = 0) {
  if (!lick || recording !== 'no') return;
  const here = visit, mine = ++starting;
  await audio.wake();
  const b = await phraseNow();
  if (here !== visit || mine !== starting || recording !== 'no') return;
  heard = null;
  audio.play(b, { loop: true, from: from * b.duration });
  paintMeter();
}

async function setSpeed(n: number) {
  speed = Math.min(110, Math.max(30, Math.round(n)));
  paintMeter();
  if (!audio.playing() || heard || recording !== 'no') return;
  // Render first, so the loop carries on from wherever it has got to by then.
  const here = visit, wanted = speed;
  await phraseNow();
  if (here === visit && wanted === speed && audio.playing() && !heard) await playLoop(audio.progress());
}

const SAY = { faster: 'Three clean. Up 3%.', slower: 'Down 5%. Take your time.', keyDone: 'This key is done.', mastered: 'Mastered in three keys.', rep: '' };
async function score(clean: boolean) {
  const l = lick!;
  const { progress, event } = rep(l.progress, keyIndex, clean, today());
  lick = { ...l, progress, shelf: l.shelf === 'later' ? undefined : l.shelf };
  await saveLick(lick);
  if (SAY[event]) toast(SAY[event]);
  const goal = progress.keys[keyIndex].tempo;
  if (event === 'faster' || event === 'slower') await setSpeed(goal);
  else paintMeter();
  if (event === 'keyDone' || event === 'mastered') paintPractice();
}

async function record() {
  if (recording !== 'no') { stopRecording = true; return; }
  const here = visit, l = lick!, atSpeed = speed, by = shift();
  starting++;
  audio.stop();
  heard = null;
  recording = 'starting';
  stopRecording = false;
  paintMeter();
  try {
    await audio.wake();
    const b = await phraseNow();
    const mic = await audio.openMic();
    if (here !== visit || stopRecording) { mic.getTracks().forEach((t) => t.stop()); return; }
    recording = 'yes';
    paintMeter();
    const r = await audio.recordPass(mic, b, settings.recordOverTrack, () => stopRecording);
    if (!r) return;
    const old = (await store.all('takes')).filter((t) => t.lickId === l.id).sort((x, y) => y.at - x.at).slice(2);
    await Promise.all(old.map((t) => store.remove('takes', t.id)));
    const fresh: Take = { id: store.newId(), lickId: l.id, at: Date.now(), tempo: atSpeed, shift: by, ...r };
    await store.put('takes', fresh);
    if (here !== visit) return;
    take = fresh;
    recording = 'no';
    await hear('both');
  } catch (e) {
    const name = e instanceof DOMException ? e.name : '';
    toast(name === 'NotAllowedError' ? 'The microphone isn’t allowed here. Allow it in Safari, then try again.'
      : name === 'NotFoundError' ? 'No microphone was found.' : 'The recording didn’t work. Try once more.');
  } finally {
    recording = 'no';
    if (here === visit) paintMeter();
  }
}

/** Plays the original, your take, or one after the other, at matched loudness. */
async function hear(what: 'original' | 'mine' | 'both') {
  if (!take || recording !== 'no') return;
  if (heard === what) { audio.stop(); heard = null; return paintMeter(); }
  const here = visit, t = take, mine = ++starting;
  await audio.wake();
  const original = await phraseAt(t.tempo / 100, t.shift);
  if (here !== visit || mine !== starting) return;
  const my = audio.toBuffer([t.samples], t.rate);
  const gain = Math.min(8, audio.loudness(original) / Math.max(1e-4, audio.loudness(my)));
  const finish = () => { heard = null; if (here === visit) paintMeter(); };
  const second = () => { audio.play(my, { gain, ended: finish }); };
  heard = what;
  if (what === 'mine') second();
  else audio.play(original, { ended: what === 'both' ? second : finish });
  paintMeter();
}

function nextLick() {
  if (run) return void advance();
  const due = queue().filter((l) => l.id !== lick?.id);
  const i = licks.findIndex((l) => l.id === lick?.id);
  const next = due[0] ?? licks[(i + 1) % licks.length];
  if (next) void showPractice(next.id, audio.playing());
}

/* ---------- Discover ---------- */

/** How a card came up and how it was heard, kept for whoever reads the likes later. */
interface Dealt { pick: string; dealt: 'opening' | 'surprise' | 'request' | 'taste'; request?: string; full: number; slow: number; opened?: boolean }
interface LickCard { told?: Dealt; kind: 'lick'; id: string; recipe: Recipe; pack: Pack; song: Song; lick: Lick; features: string[]; tip: string; audio: Promise<AudioBuffer> }
interface VideoCard { told?: Dealt; kind: 'video'; id: string; video: Video; features: string[] }
type Card = LickCard | VideoCard;
let cards: Card[] = [];
let art: Score | null = null;
/** Sound may only start after a tap, so the first card waits for one. */
let armed = false;
let requests: Request[] = [];
let videos: Video[] = [];
/** YouTube's player is blocked inside claude.ai, where a video card links out instead. */
const embeds = window.top === window;

/** The row of quick picks: one tap changes what the deck deals. */
const PICKS: { id: string; name: string; only?: string[] }[] = [
  { id: 'you', name: 'For you' },
  { id: 'double', name: 'Double stops', only: ['skill:sixths', 'skill:thirds', 'skill:double-stops'] },
  { id: 'fast', name: 'Fast', only: ['skill:speed'] },
  { id: 'bends', name: 'Bends', only: ['bends'] },
  { id: 'minor', name: 'Minor', only: ['minor'] },
  { id: 'long', name: 'Longer', only: ['length:long'] },
  { id: 'video', name: 'Videos', only: ['video'] },
];
let mood = PICKS[0];
/** Only the kinds there are licks for. */
let kinds: Set<string> | null = null;
const picks = () => PICKS.filter((p) => !p.only || p.id === 'video' || !kinds || p.only.some((k) => kinds!.has(k)));

function pull(): Weights {
  const w = { ...settings.taste };
  requests.slice(0, 4).forEach((r, i) => { for (const k in r.weights) w[k] = (w[k] ?? 0) + r.weights[k] * 0.6 ** i; });
  return w;
}

const videoFeatures = (v: Video) => [
  'any', 'video', v.instrument === 'guitar' ? 'voice:electric' : `voice:${v.instrument}`, `length:${v.level || 'solo'}`,
  ...v.skills.map((s) => `skill:${s}`), ...(v.skills.some((s) => ['sixths', 'thirds', 'double-stops'].includes(s)) ? ['double-stops'] : []),
];

function lickCard(recipe: Recipe, pack: Pack): LickCard {
  const sound = cardSound({ recipe, pack });
  sound.catch(() => {});
  const down = phraseOf(recipe, pack)?.octave, found = skills(recipe, pack);
  // When a skill is picked, the card talks about that one.
  const point = found.find((k) => k.strength >= 1 && mood.only?.includes(`skill:${k.skill}`)) ?? found[0];
  return {
    kind: 'lick', id: recipeId(recipe), recipe, pack, ...lickFrom(recipe, pack, point.skill), features: features(recipe, pack),
    tip: point.tip + (down ? ` The tab sits ${down === -1 ? 'an octave' : 'two octaves'} below the violin.` : ''), audio: sound,
  };
}

const videoCard = (video: Video): VideoCard => ({ kind: 'video', id: video.id, video, features: videoFeatures(video) });

/** The deck starts in the order the licks are listed in. */
const opening = async () => (await loadPacks()).flatMap((pack) => (pack.kind ? pack.phrases!.map((p) => {
  const r: Recipe = { pack: pack.id, voice: pack.voice!, backing: 0, from: p.from, parts: [{ player: 0, bar: p.from, bars: p.bars }] };
  return { id: recipeId(r), features: features(r, pack), make: (): Card => lickCard(r, pack) };
}) : []));
/** A request made since the app was opened goes ahead of the chosen cards. */
const OPENED = Date.now(), answered = new Set<string>();

async function deal(): Promise<Card> {
  const pick = mood.id, [card, chosen] = await choose();
  const asked = chosen === 'taste' ? requests.slice(0, 4).find((r) => answers(card.features, r.weights)) : undefined;
  card.told = { pick, dealt: asked ? 'request' : chosen, request: asked?.id, full: 0, slow: 0 };
  return card;
}

async function choose(): Promise<[Card, 'opening' | 'surprise' | 'taste']> {
  const only = mood.only, waiting = new Set(cards.map((c) => c.id));
  if (mood.id === 'you' && !requests.some((r) => r.at > OPENED)) {
    const next = (await opening()).find((c) => !settings.seen.includes(c.id) && !waiting.has(c.id));
    if (next) return [next.make(), 'opening'];
  }
  // The first card after a new request answers it.
  const fresh = mood.id === 'you' && requests[0]?.at > OPENED && !answered.has(requests[0].id) ? requests[0] : undefined;
  if (fresh) answered.add(fresh.id);
  const unseen = fresh ? [] : videos.filter((v) => !settings.seen.includes(v.id) && !settings.videos[v.id] && !waiting.has(v.id) && (!only || videoFeatures(v).some((f) => only.includes(f))));
  if (unseen.length && mood.id === 'video') {
    const w = pull(), best = unseen.map((v) => ({ v, s: appeal(videoFeatures(v), w) + Math.random() * 3 + (v.tab ? 1.5 : 0) + (v.instrument === 'violin' ? 0.7 : 0) })).sort((a, b) => b.s - a.s);
    return [videoCard(best[0].v), 'taste'];
  }
  const packs = await loadPacks();
  const known = new Set([...settings.seen, ...waiting, ...songs.flatMap((s) => (s.recipe ? [recipeId(s.recipe)] : []))]);
  const recent = [...recentSkills, ...cards.map((c) => c.features.find((f) => f.startsWith('skill:')) ?? '')];
  // One lick in five ignores taste, so it can still surprise.
  const explore = !fresh && Math.random() < 0.2;
  const recipe = generate(packs, pull(), known, { explore, asked: fresh?.weights, recent, only: mood.id === 'video' ? undefined : only })!;
  return [lickCard(recipe, packs.find((p) => p.id === recipe.pack)!), explore ? 'surprise' : 'taste'];
}
let recentSkills: string[] = [];

const SAY_WHY: Record<string, string> = {
  bends: 'bends', spacious: 'space', busy: 'busy lines', 'double-stops': 'double stops', high: 'high notes', low: 'low notes', minor: 'minor keys', major: 'major keys',
  slow: 'slow tempos', 'voice:electric': 'electric guitar', 'voice:acoustic': 'acoustic guitar', 'voice:violin': 'violin', 'skill:ear': 'learning by ear',
  'skill:sixths': 'sixths', 'skill:thirds': 'thirds', 'skill:leaps': 'wide leaps', 'skill:arpeggio': 'broken chords', 'skill:speed': 'fast playing', 'skill:chromatic': 'the notes in between',
  'skill:voicings': 'chord voicings', 'skill:changes': 'playing the changes',
};
function why(c: Card) {
  if (mood.only) return mood.name;
  const asked = requests.find((r) => answers(c.features, r.weights));
  if (asked) return `You asked for ${asked.text}`;
  const top = c.features.filter((k) => SAY_WHY[k] && (settings.taste[k] ?? 0) > 0.3).sort((a, b) => settings.taste[b] - settings.taste[a])[0];
  return top ? `Because you like ${SAY_WHY[top]}` : 'Something new';
}

const HUES: Record<string, string> = {
  sixths: 'teal', thirds: 'teal', 'double-stops': 'teal', voicings: 'teal', bends: 'red', speed: 'red', leaps: 'red', space: 'blue', melody: 'blue', ear: 'plum', changes: 'brown', chromatic: 'brown', arpeggio: 'plum', position: 'blue',
};
const hue = (c: Card) => HUES[c.features.find((f) => f.startsWith('skill:'))?.slice(6) ?? ''] ?? 'red';
/** A kept lick wears the colour its card had. */
const hueOf = (l: Lick) => HUES[Object.keys(SKILLS).find((k) => l.name.startsWith(SKILLS[k as Skill])) ?? ''] ?? 'red';
const icon = (d: string, fill = false) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
const ICONS = {
  pass: icon('M6 6l12 12M18 6L6 18'), like: icon('M12 20S4 15 4 9.2A4.2 4.2 0 0 1 12 7a4.2 4.2 0 0 1 8 2.2C20 15 12 20 12 20z', true),
  star: icon('M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.700l5.9-.8z', true), later: icon('M12 7.500V12l3 2M12 3.500a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17z'),
  play: icon('M8 5.500l11 6.5-11 6.500z', true), stop: icon('M7 7h10v10H7z', true),
};

async function showDiscover() {
  leave();
  view = 'discover';
  const here = visit;
  app.innerHTML = `<div class="page"><section class="deal">
      <div class="top"><div class="picks" role="group" aria-label="What to deal">${picks().map((p) => `<button data-act="mood" data-id="${p.id}" aria-pressed="${p === mood}">${p.name}</button>`).join('')}</div><div id="card-key"></div></div>
      <div class="table"><p class="boot">Finding you something good…</p></div>
      <div class="choose">
        <button data-act="later" class="small">${ICONS.later}<span>Later${kbd('↑')}</span></button>
        <button data-act="pass">${ICONS.pass}<span>Pass${kbd('←')}</span></button>
        <button data-act="like">${ICONS.like}<span>Keep${kbd('→')}</span></button>
        <button data-act="favourite" class="small star">${ICONS.star}<span>Favorite${kbd('F')}</span></button>
      </div></section>${nav()}</div>`;
  $('.picks [aria-pressed=true]').scrollIntoView({ block: 'nearest', inline: 'center' });
  await showCard(here);
}

/** Only the card changes between swipes, so the rest of the screen holds still. */
async function showCard(here = visit) {
  try {
    if (!cards.length) {
      const c = await deal();
      if (here !== visit) return;
      if (!cards.length) cards.push(c);
    }
  } catch {
    if (here === visit) $('.table').innerHTML = '<div class="ear"><p>Discover needs a connection the first time.</p><button data-act="discover">Try again</button></div>';
    return;
  }
  if (here !== visit) return;
  paintCard();
  if (armed && cards[0].kind === 'lick') await playCard();
  else if (cards.length < 2) dealAhead();
}

/** Cards dealt before the quick pick changed are dropped. */
const dealAhead = () => {
  const was = mood;
  void deal().then((n) => was === mood && cards.length < 2 && !cards.some((c) => c.id === n.id) && cards.push(n)).catch(() => {});
};

const SOURCE: Record<string, string> = { electric: 'Electric guitar', acoustic: 'Acoustic guitar', guitar: 'Fingerstyle guitar', violin: 'Violin', steel: 'Pedal steel', other: 'Video' };

/** The card's notes in seconds, for its picture. */
function picture(c: LickCard) {
  const long = c.song.duration, starts = [...c.lick.bars, 1].map((f) => f * long);
  const notes: Shape[] = recipeNotes(c.recipe, c.pack).flatMap((bar, i) => {
    const slot = (starts[i + 1] - starts[i]) / 16;
    return bar.map((n) => ({ at: starts[i] + n[0] * slot, long: Math.max(0.5, n[3]) * slot, pitch: OPEN[n[1]] + n[2], bend: n[4] }));
  });
  return { notes, duration: long, bars: c.lick.bars.map((f) => f * long) };
}

function paintCard() {
  const c = cards[0];
  const [name, who, tip] = c.kind === 'video'
    ? [c.video.title, `${c.video.player} · ${c.video.instrument === 'guitar' ? 'Guitar' : SOURCE[c.video.instrument] ?? 'Video'}`, c.video.why]
    : [c.lick.name, `${c.pack.name} · ${Math.round(c.song.duration)} seconds${c.pack.draft ? ' · Draft tab' : ''}`, c.tip];
  const from = c.kind === 'video' ? Math.floor(settings.marks[c.id] ?? c.video.start) : 0;
  const media = c.kind === 'lick'
    ? `<div class="media" id="media"><div class="art" id="wave"></div><button class="tap" data-act="replay" id="card-play" aria-label="Play">${ICONS.play}</button><button class="rate" data-act="slow" aria-pressed="${cardSpeed < 1}">Slow${kbd('S')}</button></div>`
    : embeds
      ? `<div class="media video"><iframe id="tube" title="${esc(c.video.title)}" src="https://www.youtube.com/embed/${c.video.video}?playsinline=1&rel=0&enablejsapi=1&start=${from}&origin=${encodeURIComponent(location.origin)}" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`
      : `<div class="media">${strings(c.video.instrument)}<a class="tap wide" target="_blank" rel="noopener" href="https://www.youtube.com/watch?v=${c.video.video}${from ? `&t=${from}s` : ''}">${ICONS.play}<span>Watch on YouTube</span></a></div>`;
  const links = c.kind !== 'video' ? '' : [
    c.video.tab ? `<a target="_blank" rel="noopener" href="${esc(c.video.tab.url)}">${c.video.tab.kind === 'guitar tab' ? 'Open the guitar tab' : 'Open the notation'}</a>` : '',
    c.video.slow ? '<button data-act="slow-video" aria-pressed="false">Slow version</button>' : '',
    embeds ? `<button data-act="mark-video" class="mark">${settings.marks[c.id] ? `Starts at ${clock(settings.marks[c.id])}` : 'Start here next time'}</button>` : '',
    c.video.tab?.note ? `<p>${esc(c.video.tab.note)}</p>` : '',
  ].join('');
  const notes = c.kind === 'video' ? links && `<div class="links">${links}</div>`
    : c.lick.tab ? '<div id="tab"></div><div id="head"></div>' : '';
  $('.table').innerHTML = `<article class="card ${hue(c)}" id="card" data-id="${esc(c.id)}">
      ${media}
      <div class="about"><p class="why">${esc(why(c))}</p><h1>${esc(name)}</h1><p class="who">${esc(who)}</p><p class="tip">${esc(tip)}</p></div>
      ${notes ? `<div class="notes ${c.kind === 'video' ? 'few' : ''}">${notes}</div>` : ''}
      <b class="stamp yes">Keep</b><b class="stamp no">Pass</b><b class="stamp up">Later</b>
    </article>`;
  waves.forEach((w) => w.destroy());
  waves = [];
  art?.destroy();
  art = c.kind === 'lick' ? new Score($('#wave'), picture(c)) : null;
  counted = audio.listened();
  if (c.kind === 'video') {
    listen();
    document.querySelector('.card a.tap')?.addEventListener('click', () => { if (c.told) c.told.opened = true; });
  }
  if (c.kind === 'lick' && c.lick.tab) void drawCardTab(c);
  drag($('#card'));
  paintCardKey();
  paintPlay();
}

function paintCardKey() {
  const c = cards[0], by = c?.kind === 'lick' ? chosenKey(c.pack) : 0;
  $('#card-key').innerHTML = c?.kind === 'lick' ? stepper(keyOf(c.lick, by), by, keysOf(c.pack)) : '';
}

function paintPlay() {
  const b = document.getElementById('card-play');
  if (!b) return;
  const on = audio.playing();
  b.innerHTML = on ? ICONS.stop : ICONS.play;
  b.setAttribute('aria-label', on ? 'Stop' : 'Play');
  b.classList.toggle('on', on);
}

/** The tab for the card on top. It follows the music, so a long solo scrolls itself. */
async function drawCardTab(c: LickCard) {
  const here = visit, host = $('#tab');
  tab?.destroy();
  tab = null;
  try {
    const by = chosenKey(c.pack), [moved, rest] = inKey(c.lick, c.recipe, c.pack, by);
    const v = await drawTab(host, moved, rest, tabColors(), changesOf(c.lick, by));
    if (here !== visit || cards[0] !== c || by !== chosenKey(c.pack) || !host.isConnected) return v?.destroy();
    tab = v;
  } catch (e) {
    console.error(e);
  }
}

/** Slow is a choice about how to listen, so it stays on from card to card. */
let cardSpeed = 1;
/** Adds what was heard since the last count to the card on top. */
let counted = 0;
function countHeard() {
  const now = audio.listened(), t = cards[0]?.told;
  if (t) t[cardSpeed < 1 ? 'slow' : 'full'] += now - counted;
  counted = now;
}
async function setCardSpeed() {
  countHeard();
  cardSpeed = cardSpeed < 1 ? 1 : 0.65;
  $('.rate').setAttribute('aria-pressed', String(cardSpeed < 1));
  armed = true;
  return playCard(audio.playing() ? audio.progress() : 0);
}

function slowVideo(el: HTMLElement) {
  const c = cards[0], f = document.getElementById('tube') as HTMLIFrameElement | null;
  if (c?.kind !== 'video' || !c.video.slow) return;
  if (!f) return void window.open(`https://www.youtube.com/watch?v=${c.video.slow}`, '_blank', 'noopener');
  const on = el.getAttribute('aria-pressed') !== 'true';
  el.setAttribute('aria-pressed', String(on));
  f.src = f.src.replace(/embed\/[\w-]{11}/, `embed/${on ? c.video.slow : c.video.video}`);
}

let misses = 0;
const cardSound = (c: { recipe: Recipe; pack: Pack }) => renderRecipe(c.recipe, c.pack, 'both', { slow: cardSpeed < 1, shift: chosenKey(c.pack) });
async function playCard(from = 0) {
  const c = cards[0], here = visit, mine = ++starting;
  if (c?.kind !== 'lick') return;
  await audio.wake();
  let b: AudioBuffer;
  try {
    b = await cardSound(c);
  } catch {
    if (here !== visit || cards[0] !== c) return;
    cards.shift();
    if (++misses < 3) return showCard(here);
    misses = 0;
    return toast('The music isn’t loading. Check your connection.');
  }
  if (here !== visit || cards[0] !== c || mine !== starting) return;
  misses = 0;
  audio.play(b, { loop: true, from: from * b.duration });
  paintPlay();
  if (cards.length < 2) dealAhead();
}

/* YouTube's player reports its position to the page that holds it. */
let videoAt = 0, videoOn = false;
function listen() {
  videoAt = 0;
  videoOn = false;
  const f = document.getElementById('tube') as HTMLIFrameElement | null;
  f?.addEventListener('load', () => f.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 'tube' }), 'https://www.youtube.com'));
}
window.addEventListener('message', (e) => {
  if (e.origin !== 'https://www.youtube.com' || typeof e.data !== 'string') return;
  try {
    const info = JSON.parse(e.data)?.info;
    if (typeof info?.currentTime === 'number') videoAt = info.currentTime;
    if (typeof info?.playerState === 'number') videoOn = info.playerState === 1 || info.playerState === 3;
  } catch { /* not a position report */ }
});
function markVideo(el: HTMLElement) {
  const c = cards[0];
  if (c?.kind !== 'video') return;
  if (videoAt < 1) return toast('Play the video to the good part first.');
  settings.marks = { ...settings.marks, [c.id]: Math.floor(videoAt) };
  void saveSettings();
  el.textContent = `Starts at ${clock(videoAt)}`;
}

/** Enough about a card for someone reading the likes later to know what it was. */
const aboutCard = (c: Card) => c.kind === 'video'
  ? { source: c.video.title, player: c.video.player, teaches: c.video.why, video: `https://www.youtube.com/watch?v=${c.video.video}` }
  : {
    source: c.pack.name, player: SOURCE[c.recipe.voice], teaches: c.tip, chords: c.lick.chart.replace(/:[\d.]+/g, ''),
    bars: c.recipe.parts.map((p) => `player ${p.player + 1}, bars ${p.bar + 1} to ${p.bar + p.bars}`).join('; '),
  };

type Verdict = 'like' | 'pass' | 'favourite' | 'later';
let swiping = false;
async function swipe(verdict: Verdict) {
  const c = cards[0];
  if (!c || swiping || view !== 'discover' || !document.getElementById('card')) return;
  swiping = true;
  armed = true;
  countHeard();
  const here = visit;
  // A favourite counts double. Setting something aside says nothing about taste yet.
  for (let n = { like: 1, pass: 1, favourite: 2, later: 0 }[verdict]; n > 0; n--) settings.taste = learn(settings.taste, c.features, verdict !== 'pass');
  settings.seen = [...settings.seen.filter((x) => x !== c.id), c.id].slice(-600);
  recentSkills = [...recentSkills, c.features.find((f) => f.startsWith('skill:')) ?? ''].slice(-3);
  const shelf = verdict === 'favourite' || verdict === 'later' ? verdict : undefined;
  if (c.kind === 'video') {
    const { [c.id]: _, ...rest } = settings.videos;
    settings.videos = verdict === 'pass' ? rest : { ...rest, [c.id]: shelf ?? 'kept' };
  }
  void saveSettings();
  const t = c.told;
  sync.sendSwipe({
    where: 'discover', pick: t?.pick, dealt: t?.dealt, request: t?.request, slow: cardSpeed < 1,
    ...(c.kind === 'video' ? { opened: !!t?.opened } : { played: { full: Math.round(t?.full ?? 0), slow: Math.round(t?.slow ?? 0) } }),
    id: c.id, title: c.kind === 'video' ? `${c.video.title}, ${c.video.player}` : c.lick.name, verdict, features: c.features, at: Date.now(), about: aboutCard(c),
  });
  audio.stop();
  const card = $('#card');
  card.style.transition = 'transform .24s ease-in, opacity .24s';
  card.style.transform = verdict === 'later' ? 'translateY(-110%)' : verdict === 'favourite' ? 'translate(30%, 90%) scale(.2)' : `translateX(${verdict === 'pass' ? '-' : ''}120%) rotate(${verdict === 'pass' ? -12 : 12}deg)`;
  card.style.opacity = '0';
  if (verdict !== 'pass' && c.kind === 'lick') await keep(c.song, { ...c.lick, shelf });
  await new Promise((r) => setTimeout(r, 210));
  swiping = false;
  cards.shift();
  if (here !== visit) return;
  if ((verdict === 'like' || verdict === 'favourite') && run?.step.kind === 'discover' && ++run.kept >= run.step.keep) return advance();
  await showCard(here);
}

function drag(card: HTMLElement) {
  let from: { x: number; y: number } | null = null, dx = 0, dy = 0;
  card.onpointerdown = (e) => {
    if ((e.target as HTMLElement).closest('.notes button, .rate, a')) return;
    from = { x: e.clientX, y: e.clientY };
    card.setPointerCapture(e.pointerId);
    card.style.transition = 'none';
  };
  card.onpointermove = (e) => {
    if (!from) return;
    dx = e.clientX - from.x;
    dy = Math.min(0, e.clientY - from.y);
    const up = -dy > Math.abs(dx);
    card.style.transform = up ? `translateY(${dy}px)` : `translateX(${dx}px) rotate(${dx / 40}deg)`;
    card.style.setProperty('--yes', String(up ? 0 : Math.max(0, dx / 110)));
    card.style.setProperty('--no', String(up ? 0 : Math.max(0, -dx / 110)));
    card.style.setProperty('--up', String(up ? Math.max(0, -dy / 110) : 0));
  };
  card.onpointerup = card.onpointercancel = (e) => {
    if (!from) return;
    from = null;
    const go: Verdict | null = e.type === 'pointerup' ? (-dy > 110 && -dy > Math.abs(dx) ? 'later' : dx > 90 ? 'like' : dx < -90 ? 'pass' : null) : null;
    const tapped = Math.abs(dx) < 6 && Math.abs(dy) < 6 && e.type === 'pointerup';
    dx = dy = 0;
    if (go) return void swipe(go).catch(console.error);
    card.style.transition = 'transform .2s';
    card.style.transform = '';
    for (const k of ['--yes', '--no', '--up']) card.style.setProperty(k, '0');
    if (tapped) void runAction('replay', app);
  };
}

async function openVideo(id: string) {
  const v = videos.find((x) => x.id === id);
  if (!v) return toast('That video is no longer in the list.');
  cards = [videoCard(v), ...cards.filter((c) => c.id !== id)].slice(0, 2);
  return showDiscover();
}

/* ---------- Routines ---------- */

const BUILT_IN: Routine = {
  id: 'built-in', name: 'Twelve good minutes',
  steps: [
    { kind: 'timer', label: 'Warm up over the band', minutes: 3, note: 'Long notes and slow bends. Leave space.' },
    { kind: 'licks', label: 'Two licks, by ear first', count: 2, ear: true, minutes: 3 },
    { kind: 'licks', label: 'One lick in a new key', count: 1, key: 'new', minutes: 2 },
    { kind: 'discover', label: 'Find one to keep', keep: 1 },
  ],
};
let routines: Routine[] = [];
let run: { routine: Routine; i: number; step: Step; licks: Lick[]; done: number; until: number | null; kept: number } | null = null;

const aboutStep = (s: Step) => s.kind === 'timer' ? `${s.minutes} min` : s.kind === 'discover' ? `Keep ${s.keep}`
  : [`${s.count} lick${s.count > 1 ? 's' : ''}`, s.tempo && `${s.tempo}%`, s.minutes && `${s.minutes} min each`].filter(Boolean).join(', ');

function showRoutines() {
  leave();
  view = 'routines';
  const list = [...routines.sort((a, b) => (b.at ?? 0) - (a.at ?? 0)), BUILT_IN];
  app.innerHTML = `<div class="page"><section class="routines"><h1>Routines</h1>
    <p class="soft">${sync.linked() ? 'Ask your assistant for a routine, and it shows up here.' : 'Link your likes in Settings, and routines you ask your assistant for show up here.'}</p>
    ${list.map((r) => `<article><div class="head"><h2>${esc(r.name)}</h2><button class="main" data-act="run" data-id="${esc(r.id)}">Start</button></div>
      <ol>${r.steps.map((s) => `<li><span>${esc(s.label)}</span><span class="soft">${esc(aboutStep(s))}</span></li>`).join('')}</ol></article>`).join('')}
    </section>${nav()}</div>`;
}

function startRun(id: string) {
  const routine = [...routines, BUILT_IN].find((r) => r.id === id);
  if (!routine) return;
  armed = true;
  run = { routine, i: -1, step: routine.steps[0], licks: [], done: 0, until: null, kept: 0 };
  return nextStep();
}

function endRun() {
  run = null;
  paintRun();
}

/** On to the next lick in this step, or the next step. */
async function advance() {
  if (!run) return;
  run.done++;
  if (run.step.kind === 'licks' && run.done < run.licks.length) return openRunLick();
  return nextStep();
}

async function nextStep(): Promise<void> {
  if (!run) return;
  run.i++;
  if (run.i >= run.routine.steps.length) {
    endRun();
    showToday();
    return toast('Routine done. Good work.');
  }
  const s = (run.step = run.routine.steps[run.i]);
  Object.assign(run, { done: 0, kept: 0, until: null, licks: [] });
  if (s.kind === 'timer') {
    run.until = Date.now() + s.minutes * 60_000;
    return showTimer(s);
  }
  if (s.kind === 'discover') { paintRun(); return showDiscover(); }
  const used = new Set<string>();
  const order = [...queue(), ...licks.slice().sort((a, b) => (a.progress.last ?? '').localeCompare(b.progress.last ?? ''))];
  run.licks = order.filter((l) => !used.has(l.id) && used.add(l.id)).slice(0, s.count);
  if (!run.licks.length) { toast('Keep a lick in Discover first.'); endRun(); return showDiscover(); }
  return openRunLick();
}

function openRunLick(): Promise<void> {
  const s = run!.step, l = licks.find((x) => x.id === run!.licks[run!.done].id);
  if (s.kind !== 'licks' || !l) return nextStep();
  run!.until = s.minutes ? Date.now() + s.minutes * 60_000 : null;
  paintRun();
  const other = l.progress.keys.findIndex((k) => k.shift !== 0 && !k.done);
  return showPractice(l.id, false, { tempo: s.tempo, shift: s.key === 'new' ? l.progress.keys[other > 0 ? other : 1]?.shift : undefined, ear: s.ear ?? false });
}

function showTimer(s: Extract<Step, { kind: 'timer' }>) {
  leave();
  view = 'timer';
  app.innerHTML = `<div class="ear full"><h1>${esc(s.label)}</h1><p class="big" id="clock"></p>${s.note ? `<p>${esc(s.note)}</p>` : ''}<div class="tags"><button data-act="jam" id="jam">Play a band loop</button><button class="main" data-act="advance">Next step</button></div></div>`;
  paintRun();
}

/** A backing part on its own, to warm up over. */
async function jam() {
  if (audio.playing()) { audio.stop(); $('#jam').textContent = 'Play a band loop'; return; }
  const here = visit;
  await audio.wake();
  const packs = await loadPacks(), ours = new Set(packs.map((p) => p.id));
  const l = queue().concat(licks).find((x) => ours.has(songOf(x)?.recipe?.pack ?? '')), r = l ? songOf(l)!.recipe! : generate(packs, pull(), new Set())!;
  const pack = await packOf(r), b = await renderRecipe(r, pack, 'band');
  if (here !== visit) return;
  audio.play(b, { loop: true });
  $('#jam').textContent = `Stop, ${pack.key} at ${pack.tempo} bpm`;
}

function paintRun() {
  const strip = $('#run');
  strip.hidden = !run;
  if (!run) return;
  strip.innerHTML = `<span><strong>${esc(run.step.label)}</strong> Step ${run.i + 1} of ${run.routine.steps.length}</span><span class="num" id="left"></span><button data-act="advance">Next</button><button data-act="end-run">End</button>`;
}

/* ---------- Phrase editor ---------- */

let draft: Lick;
let zoom: [number, number];
let playFrom = 0;
let taps: number[] | null = null;

const evenBars = (n: number) => Array.from({ length: n }, (_, i) => i / n);

async function showEdit(songId: string, existing?: Lick) {
  leave();
  const here = visit;
  view = 'edit';
  app.innerHTML = '<p class="boot">Opening the recording…</p>';
  await new Promise((r) => setTimeout(r, 20));
  try { await openSong(songId); } catch {
    if (here === visit) { toast('That recording is missing from this device.'); showToday(); }
    return;
  }
  if (here !== visit) return;
  const { song, peaks } = open!;
  const len = Math.min(8, song.duration);
  draft = existing ? structuredClone(existing) : {
    id: store.newId(), songId, name: '', start: 0, end: len, key: '', chart: '', bars: evenBars(4), tags: [], progress: newProgress(today(), DEFAULT_KEYS),
  };
  taps = null;
  const isNew = !existing;
  app.innerHTML = `<div class="edit">
    <header class="bar"><button class="plain" data-act="${isNew ? 'today' : 'practise'}" data-id="${draft.id}">‹ ${isNew ? 'Today' : 'Practice'}</button><h2 style="flex:1">${esc(song.title)}</h2>
      ${isNew ? '<button class="plain" data-act="delete-song">Delete recording</button>' : '<button class="plain" data-act="delete-lick">Delete lick</button>'}<button class="main" data-act="save-lick">Save lick</button></header>
    <div><div class="wave" id="whole"></div><div class="wave zoom" id="zoom"></div>
      <div class="tools"><button class="main" data-act="edit-song" id="edit-song">Play song</button><button data-act="edit-loop" id="edit-loop">Loop phrase</button><button data-act="mark" data-end="0">Start here</button><button data-act="mark" data-end="1">End here</button><button data-act="tap" id="tap">Tap bar lines</button><span class="soft" id="where" style="align-self:center"></span></div></div>
    <form class="form" id="form">
      <label class="w6">Name<input id="f-name" value="${esc(draft.name)}" placeholder="First phrase of the outro" autocomplete="off"></label>
      <label class="w3">Bars<select id="f-bars">${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<option ${n === draft.bars.length ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="w3">Key<select id="f-key"><option value="">Not sure</option>${KEY_CHOICES.map((k) => `<option ${k === draft.key ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
      <label class="w8">Chords<input id="f-chart" value="${esc(draft.chart)}" placeholder="Bm | G A | D | A7" autocomplete="off" autocapitalize="off" spellcheck="false"><small id="chart-note">One bar between each line. Nashville numbers appear when you choose a key.</small></label>
      <div class="w4 field">Tab<button type="button" data-act="add-tab" id="tab-name"></button><small id="tab-note"></small></div>
      ${[1, 2].map((i) => `<label class="w3">Also learn in<select id="f-key${i}">${Array.from({ length: 11 }, (_, n) => n - 5).filter(Boolean).map((n) => `<option value="${n}" ${n === draft.progress.keys[i].shift ? 'selected' : ''}></option>`).join('')}</select></label>`).join('')}
      <label class="w6" id="first-bar" hidden>Phrase starts at tab bar<input id="f-first" type="number" min="1" value="${draft.tab?.firstBar ?? 1}"></label>
      <div class="w12 field">Technique<div class="tags">${TAGS.map((t) => `<button type="button" data-act="tag" aria-pressed="${draft.tags.includes(t)}">${t}</button>`).join('')}</div></div>
    </form></div>`;
  const shared = { peaks, duration: song.duration, phrase: [draft.start, draft.end] as [number, number] };
  setZoom();
  waves = [
    new Wave($('#whole'), { ...shared, view: [0, song.duration], draw: true, onPhrase: movePhrase, onTap: playSong }),
    new Wave($('#zoom'), { ...shared, view: zoom, bars: draft.bars, draw: false, onPhrase: movePhrase, onTap: playSong }),
  ];
  $('#form').addEventListener('input', readForm);
  $('#form').addEventListener('submit', (e) => e.preventDefault());
  paintEdit();
}

function setZoom() {
  const pad = Math.max(1, (draft.end - draft.start) * 0.3), d = open!.song.duration;
  zoom = [Math.max(0, draft.start - pad), Math.min(d, draft.end + pad)];
}

function movePhrase([a, b]: [number, number], done: boolean) {
  draft.start = a;
  draft.end = b;
  if (done) {
    setZoom();
    if (looped) void loopDraft();
  }
  waves[0].set({ phrase: [a, b] });
  waves[1].set({ phrase: [a, b], view: zoom });
  paintEdit();
}

function readForm() {
  const v = (id: string) => $<HTMLInputElement>(id).value;
  draft.name = v('#f-name');
  draft.key = v('#f-key');
  draft.chart = v('#f-chart');
  if (+v('#f-bars') !== draft.bars.length) { draft.bars = evenBars(+v('#f-bars')); taps = null; }
  [1, 2].forEach((i) => { draft.progress = setOtherKey(draft.progress, i, +v('#f-key' + i)); });
  if (draft.tab) draft.tab.firstBar = Math.max(1, Math.round(+v('#f-first')) || 1);
  waves[1].set({ bars: draft.bars });
  paintEdit();
}

function paintEdit() {
  const { bad, bars } = parseChart(draft.chart), note = $('#chart-note');
  note.textContent = bad.length ? `Can’t read ${bad.join(', ')}` : bars.length && bars.length !== draft.bars.length
    ? `${bars.length} bar${bars.length > 1 ? 's' : ''} of chords for ${draft.bars.length} bars of music` : 'One bar between each line. Nashville numbers appear when you choose a key.';
  note.classList.toggle('bad', bad.length > 0);
  $('#where').textContent = `${clock(draft.start)} to ${clock(draft.end)}, ${(draft.end - draft.start).toFixed(1)} seconds`;
  $('#tab-name').textContent = draft.tab ? draft.tab.name : 'Add a tab file';
  $('#tab-note').textContent = draft.tab ? 'Tap to replace it' : 'Guitar Pro or MusicXML';
  $('#first-bar').hidden = !draft.tab;
  $('#edit-song').textContent = audio.playing() && !looped ? 'Stop' : 'Play song';
  $('#edit-loop').textContent = audio.playing() && looped ? 'Stop' : 'Loop phrase';
  $('#tap').textContent = taps ? `Tap bar ${taps.length + 1}` : 'Tap bar lines';
  [1, 2].forEach((i) => {
    const s = $<HTMLSelectElement>('#f-key' + i);
    s.value = String(draft.progress.keys[i].shift);
    for (const o of s.options) {
      const n = +o.value, name = keyOf(draft, n);
      o.textContent = draft.key ? `${name} (${n > 0 ? '+' : ''}${n})` : `${name} semitones`;
    }
  });
}

let looped = false;
async function playSong(from: number) {
  const here = visit;
  await audio.wake();
  if (here !== visit) return;
  looped = false;
  playFrom = from;
  audio.play(open!.buffer, { from, ended: paintEdit });
  paintEdit();
}
async function loopDraft() {
  const here = visit;
  await audio.wake();
  const b = await audio.renderPhrase(open!.buffer, open!.song.id, draft.start, draft.end, 1, 0, !!open!.song.recipe);
  if (here !== visit) return;
  looped = true;
  audio.play(b, { loop: true });
  paintEdit();
}

/** The first tap marks bar 2, because bar 1 is where the phrase starts. */
async function tapBar() {
  if (draft.bars.length < 2) return toast('Choose two or more bars first.');
  if (!taps) {
    taps = [0];
    if (!audio.playing() || !looped) await loopDraft();
    toast('Tap at the start of bar 2, then each bar after it.');
    return paintEdit();
  }
  const at = audio.position() / (draft.end - draft.start);
  if (at <= taps[taps.length - 1] + 0.02) return;
  taps.push(at);
  if (taps.length === draft.bars.length) {
    draft.bars = taps;
    taps = null;
    waves[1].set({ bars: draft.bars });
    toast('Bar lines set.');
  }
  paintEdit();
}

function addTab() {
  const target = view === 'edit' ? draft : structuredClone(lick!);
  pickFile('.gp,.gp3,.gp4,.gp5,.gpx,.gp7,.xml,.musicxml,.mxl', async (f) => {
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const info = await inspect(bytes);
      target.tab = { name: f.name, firstBar: 1, bytes };
      if (view === 'edit') { paintEdit(); toast(`${info.bars} bars of tab. Choose the bar where your phrase starts.`); }
      else { lick = target; await saveLick(target); paintPractice(); }
    } catch {
      toast('That file has no tab I can read. Try Guitar Pro or MusicXML.');
    }
  });
}

/* ---------- Settings ---------- */

const PEDALS: [string, string][] = [['play', 'Play or stop'], ['loop', 'Restart the loop'], ['slower', '10% slower'], ['next', 'Next lick'], ['clean', 'Clean rep'], ['miss', 'Missed rep'], ['record', 'Record a take']];
let learning: string | null = null;
const keyLabel = (k: string) => (k === ' ' ? 'Space' : k.length === 1 ? k.toUpperCase() : k.replace(/([a-z])([A-Z])/g, '$1 $2'));


/** Asks for every recording once, and the service worker keeps each one. */
async function downloadAll() {
  const packs = await loadPacks(), label = (t: string) => { const b = document.getElementById('download'); if (b) b.textContent = t; };
  const files = packs.flatMap((p) => [0, ...(p.shifts ?? [])].flatMap((k) => ['', ...(p.slow ? ['slow-'] : [])].flatMap((v) =>
    ['lead', ...(p.backings ? ['backing-0'] : [])].map((f) => `${p.id}/${v}${k ? `key${k}-` : ''}${f}`))));
  for (const [i, f] of files.entries()) {
    label(`Saving ${i + 1} of ${files.length}`);
    const r = await fetch(`./packs/${f}.mp3`);
    if (!r.ok) throw new Error(f);
    await r.arrayBuffer();
  }
  label('All saved');
}

/** Every key, in the words on the buttons. */
function showShortcuts() {
  const k = (a: string) => (settings.keys[a] ? keyLabel(settings.keys[a]) : '');
  const groups: [string, [string, string][]][] = [
    ['Discover', [['Space', 'Play or stop'], ['→', 'Keep'], ['←', 'Pass'], ['↑', 'Later'], ['F', 'Favorite'], ['S', 'Slow'], ['− +', 'Lower or raise the key'], ['P', 'Next kind of lick']]],
    ['Practice', [['Space', 'Play or stop'], ['← →', 'Back or on a bar'], ['↑ ↓', 'Speed by 1%'], ['⇧ ↑ ↓', 'Speed by 10%'], ['T', 'Tab or by ear'], ['− +', 'Lower or raise the key'], ['B', 'Band, lead or both'],
      [k('clean'), 'Clean rep'], [k('miss'), 'Missed rep'], [k('loop'), 'Restart'], [k('record'), 'Record a take'], [k('next'), 'Next lick'], ['F', 'Favorite'], ['Esc', 'Back to the list']]],
    ['Anywhere', [['1', 'Discover'], ['2', 'Practice'], ['3', 'Routines'], ['?', 'Show or hide this list']]],
  ];
  dialog.innerHTML = `<div class="stack shortcuts"><div class="head"><h2>Keys</h2><button data-act="close">Done</button></div>
    <div class="cols">${groups.map(([name, rows]) => `<section><h3>${name}</h3>${rows.filter(([key]) => key).map(([key, does]) => `<p><span>${does}</span><kbd>${esc(key)}</kbd></p>`).join('')}</section>`).join('')}</div>
    <div class="tags"><button data-act="settings">Change the practice keys</button></div></div>`;
  if (!dialog.open) dialog.showModal();
}

/** Only outside claude.ai, which keeps likes itself. */
const linkSettings = () => savedCode()
  ? `<div class="map"><span>Likes are saved to ${esc(readCode(savedCode()!)?.repo ?? 'your repository')}</span><button data-act="unlink">Unlink</button></div>`
  : `<div class="stack"><label for="link-code">Link code for saving likes</label><div class="linkbox"><input id="link-code" type="password" autocomplete="off" placeholder="Paste it here"><button data-act="link">Link</button></div></div>`;
async function linkLikes() {
  const code = $<HTMLInputElement>('#link-code').value, link = readCode(code);
  if (!link) return toast('That isn’t a link code.');
  try { await new GitHub(link).load(); } catch { return toast('That code didn’t open the repository. Check it and your connection.'); }
  saveCode(code);
  location.reload();
}

function showSettings() {
  dialog.innerHTML = `<div class="stack"><div class="head"><h2>Settings</h2><button data-act="close">Done</button></div>
    <div><strong>Footswitch and keys</strong><p class="soft">Press Set, then press the key or pedal. Connect a pedal over Bluetooth first.</p></div>
    ${PEDALS.map(([a, t]) => `<div class="map"><span>${t}</span><span class="num">${settings.keys[a] ? esc(keyLabel(settings.keys[a])) : 'Not set'}</span><button data-act="learn" data-a="${a}">${learning === a ? 'Press it now' : 'Set'}</button></div>`).join('')}
    <label class="map"><span>By-ear speed</span><select id="s-ear" style="width:110px">${[65, 70, 75].map((n) => `<option value="${n}" ${n === settings.earSpeed ? 'selected' : ''}>${n}%</option>`).join('')}</select></label>
    <label class="map"><span>In a minor key, call the home chord</span><select id="s-minor" style="width:110px"><option value="sixth">6m</option><option value="one" ${settings.minor === 'one' ? 'selected' : ''}>1m</option></select></label>
    <label class="check"><input type="checkbox" id="s-over" ${settings.recordOverTrack ? 'checked' : ''}>Play the track while I record (use headphones)</label>
    <div class="tags"><button data-act="backup">Save a backup</button><button data-act="restore">Restore a backup</button></div>
    <p class="soft">A backup holds your licks, tabs and progress. It leaves out recordings and takes.</p>
${embeds ? '<div class="tags"><button data-act="download" id="download">Save all the music for offline</button></div>' : ''}
    ${embeds ? linkSettings() : ''}
    <details><summary>Who is playing</summary><div class="stack soft" id="credits"></div></details></div>`;
  if (!dialog.open) dialog.showModal();
  void loadPacks().then((all) => { $('#credits').replaceChildren(...[...new Set(all.map((p) => p.credit).filter(Boolean))].map((t) => Object.assign(document.createElement('p'), { textContent: t }))); }, () => {});
}
dialog.addEventListener('change', () => {
  if (!document.getElementById('s-ear')) return;
  settings.earSpeed = +$<HTMLSelectElement>('#s-ear').value;
  settings.minor = $<HTMLSelectElement>('#s-minor').value as Settings['minor'];
  settings.recordOverTrack = $<HTMLInputElement>('#s-over').checked;
  void saveSettings();
});
dialog.addEventListener('close', () => { learning = null; if (view === 'practice' && recording === 'no') paintPractice(); });

async function backup() {
  const data = { app: 'solo-practice', version: 1, songs, settings, licks: licks.map((l) => ({ ...l, tab: l.tab && { ...l.tab, bytes: l.tab.bytes && Array.from(l.tab.bytes) } })) };
  const file = new File([JSON.stringify(data)], `solo-practice-${today()}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  if (window.top !== window) return toast('Backups work once the app is installed, not from this link.');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function restore() {
  pickFile('.json,application/json', async (f) => {
    try {
      const d = JSON.parse(await f.text());
      if (d.app !== 'solo-practice' || !Array.isArray(d.licks) || !Array.isArray(d.songs)) throw new Error('not a backup');
      for (const s of d.songs as Song[]) { await store.put('songs', s); songs = [...songs.filter((x) => x.id !== s.id), s]; }
      for (const l of d.licks) await saveLick({ ...l, tab: l.tab && { ...l.tab, bytes: l.tab.bytes && Uint8Array.from(l.tab.bytes) } });
      settings = { ...settings, ...d.settings };
      await saveSettings();
      dialog.close();
      showToday();
      toast('Backup restored.');
    } catch {
      toast('That isn’t a Solo practice backup.');
    }
  });
}

function confirmDelete(what: string, act: string) {
  dialog.innerHTML = `<div class="stack"><h2>Delete ${esc(what)}?</h2><p>This can’t be undone.</p><div class="tags"><button class="main" data-act="${act}">Delete</button><button data-act="close">Keep it</button></div></div>`;
  dialog.showModal();
}
async function dropLicks(gone: Lick[]) {
  const ids = new Set(gone.map((l) => l.id));
  for (const t of await store.all('takes')) if (ids.has(t.lickId)) await store.remove('takes', t.id);
  for (const id of ids) { await store.remove('licks', id); sync.sendGone(id); }
  licks = licks.filter((l) => !ids.has(l.id));
}

/* ---------- Input ---------- */

const actions: Record<string, (el: HTMLElement) => unknown> = {
  today: () => { endRun(); showToday(); },
  // The tap itself unlocks sound on an iPad, so the first lick can play by itself.
  discover: () => { endRun(); armed = true; void audio.wake(); return showDiscover(); },
  mood: (el) => {
    mood = PICKS.find((p) => p.id === el.dataset.id) ?? PICKS[0];
    cards = [];
    armed = true;
    void audio.wake();
    return showDiscover();
  },
  shelf: (el) => { shelf = el.dataset.s as typeof shelf; showToday(); },
  fav: async () => {
    await saveLick({ ...lick!, shelf: lick!.shelf === 'favourite' ? undefined : 'favourite' });
    const b = $('.icon[data-act=fav]'), on = lick!.shelf === 'favourite', recipe = open!.song.recipe;
    if (recipe) {
      const c = lickCard(recipe, await packOf(recipe));
      sync.sendSwipe({ where: 'practice', id: c.id, title: lick!.name, verdict: on ? 'favourite' : 'like', features: c.features, at: Date.now(), about: aboutCard(c) });
    }
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  },
  'open-video': (el) => openVideo(el.dataset.id!),
  'mark-video': markVideo,
  'slow-video': slowVideo,
  slow: setCardSpeed,
  download: downloadAll,
  routines: () => { endRun(); showRoutines(); },
  like: () => swipe('like'),
  pass: () => swipe('pass'),
  favourite: () => swipe('favourite'),
  later: () => swipe('later'),
  'play-video': () => {
    const f = document.getElementById('tube') as HTMLIFrameElement | null;
    if (!f) return document.querySelector<HTMLElement>('.card a.tap')?.click();
    videoOn = !videoOn;
    f.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: videoOn ? 'playVideo' : 'pauseVideo', args: [] }), 'https://www.youtube.com');
  },
  'key-step': (el) => stepKey(+el.dataset.by!),
  'next-mix': () => press(`[data-act=mix][data-m=${{ both: 'band', band: 'lead', lead: 'both' }[mix]}]`),
  'next-mood': () => press(`[data-act=mood][data-id=${picks()[(picks().indexOf(mood) + 1) % picks().length].id}]`),
  replay: () => { armed = true; if (audio.playing()) { audio.stop(); paintPlay(); } else return playCard(); },
  run: (el) => startRun(el.dataset.id!),
  advance: () => advance(),
  'end-run': () => { endRun(); showToday(); },
  jam: () => jam(),
  mix: async (el) => {
    const on = audio.playing() && !heard;
    mix = el.dataset.m as Mix;
    const here = visit;
    await openSong(lick!.songId);
    if (here !== visit) return;
    paintMeter();
    if (on) return playLoop(audio.progress());
  },
  practise: (el) => { endRun(); return showPractice(el.dataset.id!); },
  'add-song': () => pickFile('audio/*,.m4a,.mp3,.wav,.flac,.aif,.aiff', addSong),
  'new-lick': (el) => showEdit(el.dataset.id!),
  edit: () => showEdit(lick!.songId, lick!),
  settings: showSettings,
  link: () => void linkLikes(),
  unlink: () => { saveCode(null); location.reload(); },
  shortcuts: showShortcuts,
  close: () => dialog.close(),

  play: () => {
    starting++;
    if (recording !== 'no') { stopRecording = true; return; }
    if (audio.playing() && !heard) { audio.stop(); paintMeter(); } else return playLoop();
  },
  loop: () => playLoop(),
  slower: () => setSpeed(speed - 10),
  nudge: (el) => setSpeed(speed + +el.dataset.by!),
  goal: () => setSpeed(lick!.progress.keys[keyIndex].tempo),
  clean: () => score(true),
  miss: () => score(false),
  next: nextLick,
  record,
  hear: (el) => hear(el.dataset.w as 'original'),
  ear: () => { if (ear) return; ear = true; paintPractice(); return setSpeed(settings.earSpeed); },
  reveal: () => {
    if (!ear) return;
    ear = false;
    revealed.add(lick!.id + today());
    paintPractice();
    return setSpeed(lick!.progress.keys[keyIndex].tempo);
  },
  'add-tab': addTab,

  'edit-song': () => { if (audio.playing() && !looped) { audio.stop(); paintEdit(); } else return playSong(playFrom || Math.max(0, draft.start - 2)); },
  'edit-loop': () => { if (audio.playing() && looped) { audio.stop(); paintEdit(); } else return loopDraft(); },
  mark: (el) => {
    const t = looped && audio.playing() ? draft.start + audio.position() : audio.playing() ? audio.position() : playFrom;
    const p: [number, number] = el.dataset.end === '1' ? [draft.start, t] : [t, draft.end > t + 0.2 ? draft.end : Math.min(open!.song.duration, t + 8)];
    if (p[1] - p[0] < 0.2) return toast('The end has to come after the start.');
    movePhrase(p, true);
  },
  tap: tapBar,
  tag: (el) => {
    const t = el.textContent!, on = !draft.tags.includes(t);
    draft.tags = on ? [...draft.tags, t] : draft.tags.filter((x) => x !== t);
    el.setAttribute('aria-pressed', String(on));
  },
  'save-lick': async () => {
    readForm();
    if (parseChart(draft.chart).bad.length) return toast('Fix the chord marked in red first.');
    if (draft.end - draft.start > 60) return toast('Keep a lick under a minute. Two to four bars works best.');
    draft.name = draft.name.trim() || `${open!.song.title}, ${clock(draft.start)}`;
    await saveLick(draft);
    return showPractice(draft.id);
  },
  'delete-lick': () => confirmDelete(draft.name || 'this lick', 'really-delete-lick'),
  'really-delete-lick': async () => { dialog.close(); await dropLicks([draft]); showToday(); },
  'delete-song': () => confirmDelete(`${open!.song.title} and its licks`, 'really-delete-song'),
  'really-delete-song': async () => {
    const { id } = open!.song;
    dialog.close();
    await dropLicks(licks.filter((l) => l.songId === id));
    await store.remove('audio', id);
    await store.remove('songs', id);
    songs = songs.filter((s) => s.id !== id);
    open = null;
    showToday();
  },

  learn: (el) => { learning = el.dataset.a!; showSettings(); },
  backup,
  restore,
};

const runAction = (name: string, el: HTMLElement) =>
  Promise.resolve(actions[name](el)).catch((e) => { console.error(e); toast('Something went wrong. Try that again.'); });

document.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]');
  if (el && !el.disabled) void runAction(el.dataset.act!, el);
});

document.addEventListener('keydown', (e) => {
  if (learning) {
    e.preventDefault();
    if (e.key !== 'Escape') {
      for (const a in settings.keys) if (settings.keys[a] === e.key) settings.keys[a] = '';
      settings.keys[learning] = e.key;
      void saveSettings();
    }
    learning = null;
    return showSettings();
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if ((e.target as HTMLElement).closest('input, select, summary')) return;
  document.documentElement.classList.add('keyboard');
  if (e.key === 'Tab') { tabbing = true; return; }
  if (dialog.open) {
    if (e.key === '?' && document.querySelector('.shortcuts')) { e.preventDefault(); dialog.close(); }
    return;
  }
  const act = actFor(e);
  if (!act) return;
  // Someone moving through the buttons with Tab means the button they are on.
  if ((e.key === ' ' || e.key === 'Enter') && tabbing && (e.target as HTMLElement).closest('button, a')) return;
  e.preventDefault();
  if (typeof act === 'function') act();
  else if (!e.repeat) void runAction(act, app);
});

/** Whether the person is moving between buttons with the Tab key. */
let tabbing = false;
/** A clicked button must not hold on to the keyboard, or Space would press it again. */
document.addEventListener('pointerdown', () => { tabbing = false; window.focus(); });
document.addEventListener('click', () => {
  const el = document.activeElement;
  if (!tabbing && el instanceof HTMLButtonElement && !dialog.open) el.blur();
});
const press = (sel: string) => document.querySelector<HTMLElement>(sel)?.click();

/** What a key does on this screen. Keys chosen in Settings win. */
function actFor(e: KeyboardEvent): string | (() => void) | undefined {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const mapped = PEDALS.map(([a]) => a).find((a) => settings.keys[a] && settings.keys[a].toLowerCase() === key.toLowerCase());
  // Nothing to play or change until the recording has opened.
  if ((view === 'practice' || view === 'edit') && app.querySelector('.boot')) return ({ '?': 'shortcuts', Escape: 'today', 1: TABS[0][0], 2: TABS[1][0], 3: TABS[2][0] } as Record<string, string>)[key];
  if (view === 'practice' && mapped) return mapped;
  if (key === '?') return 'shortcuts';
  if ((view === 'practice' || view === 'discover') && ['-', '_', '+', '='].includes(key)) return () => void stepKey(key === '-' || key === '_' ? -1 : 1);
  if (key === '1' || key === '2' || key === '3') return recording === 'no' && view !== 'edit' ? TABS[+key - 1][0] : undefined;
  if (view === 'discover') {
    const video = cards[0]?.kind === 'video';
    if (key === ' ' || mapped === 'play') return video ? 'play-video' : 'replay';
    return ({
      ArrowLeft: 'pass', ArrowRight: 'like', ArrowUp: 'later', f: 'favourite', p: 'next-mood',
      s: video ? () => press('[data-act=slow-video]') : 'slow',
    } as Record<string, string | (() => void)>)[key];
  }
  if (view === 'practice') {
    if (key.startsWith('Arrow')) return key === 'ArrowLeft' || key === 'ArrowRight' ? () => jump(key === 'ArrowLeft' ? -1 : 1) : () => void setSpeed(speed + (key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1));
    return ({ ' ': 'play', t: ear ? 'reveal' : 'ear', b: 'next-mix', f: 'fav', Escape: 'today' } as Record<string, string>)[key];
  }
  if (view === 'edit') return key === ' ' ? 'edit-song' : key === 'ArrowLeft' || key === 'ArrowRight' ? () => scrub(key === 'ArrowLeft' ? -1 : 1) : undefined;
  if (view === 'timer') return key === ' ' ? 'jam' : key === 'n' ? 'advance' : undefined;
  if (view === 'today' && (key === ' ' || key === 'Enter')) return () => press('.next .go');
}

/** To the start of the bar before or after. Early in a bar, back means the bar before it. */
function jump(by: number) {
  if (recording !== 'no') return;
  const { bars } = lick!, f = audio.playing() && !heard ? audio.progress() : 0;
  let bar = bars.length - 1;
  while (bar > 0 && bars[bar] > f + 1e-3) bar--;
  const late = f - bars[bar] > ((bars[bar + 1] ?? 1) - bars[bar]) * 0.25;
  void playLoop(bars[(bar + (by > 0 ? 1 : late ? 0 : -1) + bars.length) % bars.length]);
}

/** In the phrase editor, moves through the recording by a second. */
const scrub = (by: number) => void playSong(Math.min(open!.song.duration - 0.1, Math.max(0, (audio.playing() && !looped ? audio.position() : playFrom) + by)));

// Inside claude.ai the page is a frame, and keys go to it only once it has been focused.
const focused = () => document.documentElement.classList.toggle('asleep', !document.hasFocus());
window.addEventListener('focus', focused);
window.addEventListener('blur', () => setTimeout(focused));

/* ---------- Playhead ---------- */

/** Moves the playhead on the tab, and keeps the line being played in view. */
function placeHead(l: Lick, f: number, on: boolean) {
  const head = document.getElementById('head');
  if (!head) return;
  let bar = l.bars.length - 1;
  while (bar > 0 && l.bars[bar] > f) bar--;
  const from = l.bars[bar], to = l.bars[bar + 1] ?? 1, p = on ? tab?.place(bar, (f - from) / (to - from)) : null;
  const now = bar + (f - from) / (to - from);
  let lit: Element | null = null;
  const names = document.querySelectorAll<HTMLElement>('#tab .change');
  if (on) for (const el of names) if (+el.dataset.at! <= now + 1e-3) lit = el;
  names.forEach((el) => el.classList.toggle('now', el === lit));
  head.style.display = p ? 'block' : 'none';
  if (!p) return;
  const host = $('#tab'), y = p.y + host.offsetTop, box = head.parentElement!;
  head.style.height = p.h + 'px';
  head.style.transform = `translate(${p.x + host.offsetLeft}px, ${y}px)`;
  if (head.dataset.y === String(y)) return;
  head.dataset.y = String(y);
  if (box.scrollHeight > box.clientHeight + 4) box.scrollTo({ top: Math.max(0, y - 36), behavior: 'smooth' });
}

function frame() {
  requestAnimationFrame(frame);
  const on = audio.playing();
  if (run?.until) {
    const left = Math.max(0, Math.ceil((run.until - Date.now()) / 1000)), t = clock(left);
    for (const id of ['left', 'clock']) { const el = document.getElementById(id); if (el && el.textContent !== t) el.textContent = t; }
    if (!left && recording === 'no') { run.until = null; toast('Time. Tap Next when you’re ready.'); }
  }
  if (view === 'discover' && art && cards[0]?.kind === 'lick') {
    const f = Math.min(0.9999, audio.progress()), { lick: l, song } = cards[0];
    const at = on ? f * song.duration : null;
    if (at !== art.head) { art.head = at; art.paint(); }
    placeHead(l, f, on);
  }
  if (view === 'edit' && waves[1]) {
    const t = !on ? null : looped ? draft.start + audio.position() : audio.position();
    if (t !== null && !looped) playFrom = t;
    if (on || waves[1].head !== null) for (const w of waves) { w.head = t; w.paint(); }
  }
  if (view !== 'practice' || !waves[0] || !lick) return;
  const inPhrase = on && heard !== 'mine';
  if (!inPhrase && waves[0].head === null) return;
  const f = inPhrase ? Math.min(0.9999, audio.progress()) : 0;
  waves[0].head = inPhrase ? lick.start + f * (lick.end - lick.start) : null;
  waves[0].paint();
  let bar = lick.bars.length - 1;
  while (bar > 0 && lick.bars[bar] > f) bar--;
  document.querySelectorAll<HTMLElement>('.chords div').forEach((d) => d.classList.toggle('now', inPhrase && +d.dataset.bar! === bar));
  placeHead(lick, f, inPhrase);
}

/* ---------- Start ---------- */

let ours: Set<string> | null = null;
const stays = (s?: Song) => !ours || !s?.recipe || ours.has(s.recipe.pack);
async function start() {
  await store.openStore();
  settings = { ...settings, ...(await store.get('settings', 'main'))?.value };
  // Swipes made before every lick was on one guitar judged the old sound, so they say nothing about taste.
  if (!settings.oneGuitar) { settings = { ...settings, taste: {}, oneGuitar: true }; await saveSettings(); }
  songs = await store.all('songs');
  licks = await store.all('licks');
  // Early versions had a synthetic demo song. Real playing replaces it.
  for (const l of licks.filter((x) => x.songId === 'demo')) await store.remove('licks', l.id);
  await store.remove('songs', 'demo');
  songs = songs.filter((x) => x.id !== 'demo');
  licks = licks.filter((x) => x.songId !== 'demo');
  // Licks played on a guitar sound that was taken out stay out of sight, so the app never mixes sounds.
  ours = await loadPacks().then((p) => new Set(p.map((x) => x.id)), () => null);
  kinds = await opening().then((all) => new Set(all.flatMap((c) => c.features)), () => null);
  licks = licks.filter((l) => stays(songOf(l)));
  songs = songs.filter(stays);
  videos = (await fetch('./videos.json').then((r) => r.json() as Promise<Record<string, unknown>[]>).catch(() => [])).flatMap((d) => toVideo(d) ?? []);
  // Without a connection new cards may have no music, but kept licks play.
  if (navigator.onLine || !licks.length) void showDiscover(); else showToday();
  requestAnimationFrame(frame);
  window.focus();
  focused();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (view === 'practice' && recording === 'no') paintPractice(); });
  void sync.connect({
    requests: (r) => {
      const news = r[0]?.id !== requests[0]?.id && !!r.length;
      requests = r;
      // Cards dealt before the request no longer fit it. The one on screen stays.
      cards = cards.slice(0, 1);
      if (news && sync.linked() && view === 'discover') toast('Got it. New licks will lean that way.');
    },
    videos: (v) => { videos = [...videos.filter((x) => !v.some((y) => y.id === x.id)), ...v]; },
    routines: (r) => { routines = r; if (view === 'routines') showRoutines(); },
    licks: async (rows) => {
      let changed = false;
      for (const x of rows) {
        const mine = licks.find((l) => l.id === x.id);
        if (mine && (mine.updated ?? 0) >= x.updated) continue;
        if (!x.lick && !mine) continue;
        if (x.lick && !stays(x.song ?? songs.find((s) => s.id === x.lick!.songId))) continue;
        changed = true;
        licks = licks.filter((l) => l.id !== x.id);
        if (!x.lick) { await store.remove('licks', x.id); continue; }
        const l = { ...x.lick, updated: x.updated };
        licks.push(l);
        await store.put('licks', l);
        if (x.song && !songs.some((s) => s.id === x.song!.id)) { songs.push(x.song); await store.put('songs', x.song); }
      }
      if (changed && view === 'today') showToday();
      const known = new Map(rows.map((x) => [x.id, x.updated]));
      for (const l of licks) if ((known.get(l.id) ?? -1) < (l.updated ?? 0)) sync.sendLick(l, songOf(l));
    },
  });
  if ('serviceWorker' in navigator && window.top === window) {
    navigator.serviceWorker.addEventListener('message', (e) => e.ports[0]?.postMessage('fine')); // or the page is taken for an old one and reloaded
    navigator.serviceWorker.startMessages();
  }
  if ('serviceWorker' in navigator && window.top === window && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => {});
}
void start();

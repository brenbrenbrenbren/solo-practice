/**
 * The line and the band, played on a recorded steel-string acoustic: Meta Steel Guitar, CC0. tools/guitar/build.py makes the files.
 *
 * Every string and fret has its own recording, so the tab is heard exactly as written and nothing is ever bent, stretched or moved
 * to another pitch. As on a guitar, a new note stops the one before it on the same string, and only that one.
 */
import { chordTones, mod12, OPEN, pitch, type Note, type Span, type Spot } from './music';

type Touch = 'full' | 'soft';
let ctx: AudioContext | null = null, out: AudioNode, sides: Record<'line' | 'band', AudioNode>;
const loaded = new Map<string, AudioBuffer>(), coming = new Map<string, Promise<void>>(), starts = new Map<string, number>();

/** The device has put the sound to sleep and only another tap can wake it. */
export class Asleep extends Error {}
/**
 * Call it from the tap itself. An iPhone keeps a page silent until a sound starts inside a tap, and puts it back to sleep after a
 * call, a lock or another app's audio.
 */
function wake() {
  const c = open();
  if (c.state !== 'running') void c.resume().catch(() => {});
  const tick = new AudioBufferSourceNode(c, { buffer: new AudioBuffer({ length: 1, sampleRate: c.sampleRate }) });
  tick.connect(c.destination);
  tick.start();
}
/** Waits until the clock really runs. If it won't, the next tap gets a new one. */
async function awake() {
  const c = ctx!, was = c.currentTime;
  for (let i = 0; i < 40; i++) {
    if (c.state === 'running' && c.currentTime > was) return;
    if (i === 10 && c.state !== 'running') void c.resume().catch(() => {});
    await new Promise((ok) => { setTimeout(ok, 50); });
  }
  if (ctx === c) { ctx = null; live = []; void c.close().catch(() => {}); }
  throw new Asleep();
}
function open() {
  if (ctx) return ctx;
  const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = 'playback'; // plays even when the iPad is on silent
  ctx = new AudioContext({ latencyHint: 'interactive' });
  // Only catches the rare peak. The picking must stay sharp.
  const guard = new DynamicsCompressorNode(ctx, { threshold: -5, knee: 4, ratio: 12, attack: 0.002, release: 0.12 });
  out = new GainNode(ctx, { gain: 1.9 });
  out.connect(guard).connect(ctx.destination);
  const at = (pan: number) => { const p = new StereoPannerNode(ctx!, { pan }); p.connect(out); return p; };
  sides = { line: at(0.12), band: at(-0.45) };
  return ctx;
}
/** Where this pitch was recorded: here, or on the next string if this fret is missing. */
function recorded(p: Spot): Spot {
  if (p.s === 0 && p.f === 7) return { s: 1, f: 2 };
  let q = p;
  while (q.f > 19 && q.s < 5) q = { s: q.s + 1, f: pitch(q) - OPEN[q.s + 1] };
  return q.f > 19 ? { s: q.s, f: 19 } : q;
}
const nameOf = (p: Spot, touch: Touch) => { const q = recorded(p); return `s${q.s}-f${q.f}-${touch}`; };
const files = new Map<string, Promise<ArrayBuffer | null>>();
async function get(name: string) {
  const r = await fetch(new URL(`./guitar/${name}.mp3`, document.baseURI));
  if (!r.ok) throw new Error(`guitar ${r.status}`);
  return r.arrayBuffer();
}
function fetchOne(name: string): Promise<void> {
  if (loaded.has(name)) return Promise.resolve();
  let p = coming.get(name);
  if (!p) {
    p = (async () => {
      const early = await files.get(name);
      files.delete(name);
      const b = await open().decodeAudioData(early ?? await get(name)), x = b.getChannelData(0);
      let i = 0; // decoders put different amounts of silence in front
      while (i < x.length && Math.abs(x[i]) < 0.004) i++;
      starts.set(name, Math.max(0, i / b.sampleRate - 0.003));
      loaded.set(name, b);
    })().finally(() => coming.delete(name));
    coming.set(name, p);
  }
  return p;
}
/** The recordings a plan is made of. */
function needs(plan: Plan) {
  const need = new Set<string>();
  for (const n of plan.notes) for (const [i, p] of n.spots.entries()) need.add(nameOf(i === 0 && n.bend ? { s: p.s, f: p.f + n.bend } : p, touchOf(n)));
  for (const s of plan.spans) for (const p of shape(s)) need.add(nameOf(p, 'soft'));
  return need;
}
/** Loads just the strings and frets this plan needs. Forgets old ones when there are many, to spare an iPad's memory. */
async function load(plan: Plan) {
  const need = needs(plan);
  if (loaded.size > 110) for (const k of loaded.keys()) if (!need.has(k)) { loaded.delete(k); if (loaded.size < 60) break; }
  await Promise.all([...need].map((n) => fetchOne(n).catch(() => fetchOne(n))));
}
/** Fetches a line's sounds before they are asked for, so Play answers at once. It needs no tap: nothing is opened or heard. */
export function ready(plan: Plan) {
  if (files.size > 120) files.clear();
  for (const n of needs(plan)) if (!loaded.has(n) && !files.has(n)) files.set(n, get(n).catch(() => { files.delete(n); return null; }));
}

type Side = 'line' | 'band';
let live: { side: Side; s: number; node: AudioBufferSourceNode; gain: GainNode; from: number; end: number }[] = [];
/** One pluck. `skip` leaves out the pick itself, for notes the left hand makes. */
function pluck(side: Side, p: Spot, when: number, length: number, loud: number, touch: Touch, skip = 0) {
  const name = nameOf(p, touch), b = loaded.get(name);
  if (!b || !ctx) return;
  for (const l of live) if (l.side === side && l.s === p.s && l.from < when && l.end > when) { l.gain.gain.cancelScheduledValues(when); l.gain.gain.setTargetAtTime(0, when, 0.01); l.end = when; l.node.stop(when + 0.08); }
  const node = new AudioBufferSourceNode(ctx, { buffer: b }), gain = new GainNode(ctx, { gain: skip ? 0 : loud }), end = when + length;
  if (skip) gain.gain.setTargetAtTime(loud, when, 0.004);
  gain.gain.setTargetAtTime(0, end, 0.035);
  node.connect(gain).connect(sides[side]);
  node.start(when, starts.get(name)! + skip);
  node.stop(end + 0.3);
  live = live.filter((l) => l.end > ctx!.currentTime - 0.1);
  live.push({ side, s: p.s, node, gain, from: when, end });
}

export type Mode = 'both' | 'line' | 'band';
export type Feel = 'gentle' | 'held' | 'steady';
export interface Plan {
  notes: Note[];
  spans: Span[];
  beats: number;
  /** Beats, from and to. */
  loop: [number, number];
  /** Beats a minute, already slowed down. */
  tempo: number;
  mode: Mode;
  feel: Feel;
}
interface Hit { at: number; run(when: number, beat: number): void }

const shapes = new Map<string, Spot[]>();
/** A chord as a second guitarist would hold it: low on the neck, bass note first, leaving the top string to the line when it can. */
export function shape(span: Span): Spot[] {
  const c = span.chord, tones = chordTones(c), bass = c.bass ?? c.root, key = `${tones}/${bass}`, had = shapes.get(key);
  if (had) return had;
  const on = (s: number, set: number[]) => [0, 1, 2, 3, 4, 5].filter((f) => set.includes(mod12(OPEN[s] + f))).map((f) => ({ s, f }));
  let best: Spot[] = [], top = -1e9;
  for (const low of [...on(0, [bass]), ...on(1, [bass]), ...on(2, [bass])]) {
    const rest = (low.s === 2 ? [3, 4, 5] : [2, 3, 4]).map((s) => on(s, tones));
    for (const a of rest[0]) for (const b of rest[1] ?? [null]) for (const d of rest[2] ?? [null]) {
      const all = [low, a, b, d].filter((x) => x !== null), held = all.map((x) => x.f).filter((f) => f > 0), has = (n: number) => all.some((x) => mod12(pitch(x)) === tones[n]);
      const reach = held.length ? Math.max(...held) - Math.min(...held) : 0;
      if (reach > 3) continue;
      const score = (has(1) ? 6 : 0) + (tones.length > 3 && has(3) ? 4 : 0) + (has(2) ? 1 : 0) + all.length * 1.5 - reach * 0.8 - Math.max(0, ...held) * 0.35 - low.s * 0.6;
      if (score > top) { top = score; best = all; }
    }
  }
  shapes.set(key, best);
  return best;
}
/** The band stays out of the way: a bass note, a soft strum, and space for the line. */
function bandHits(p: Plan): Hit[] {
  const hits: Hit[] = [];
  for (const s of p.spans) {
    if (s.at >= p.loop[1] || s.at + s.d <= p.loop[0]) continue;
    const [low, ...hand] = shape(s);
    if (!low) continue;
    const put = (at: number, spots: Spot[], loud: number) => {
      if (at < s.d - 1e-6 && s.at + at >= p.loop[0] - 1e-6 && s.at + at < p.loop[1] - 1e-6) hits.push({ at: s.at + at, run: (w, b) => spots.forEach((x, i) => pluck('band', x, w + i * 0.014, (s.d - at) * b - i * 0.014, loud * (0.94 + Math.random() * 0.12), 'soft')) });
    };
    if (p.feel === 'held') put(0, [low, ...hand], 0.22);
    else if (p.feel === 'steady') for (let t = 0; t < s.d; t++) put(t, t % (p.beats === 3 ? 3 : 2) ? hand : [low], t % (p.beats === 3 ? 3 : 2) ? 0.2 : 0.25);
    else { put(0, [low], 0.25); put(p.beats === 3 ? 1 : 2, hand, 0.22); }
  }
  return hits;
}
const touchOf = (n: Note): Touch => (n.how ? 'soft' : 'full');
function leadHits(p: Plan): Hit[] {
  return p.notes.filter((n) => n.at >= p.loop[0] - 1e-6 && n.at < p.loop[1] - 1e-6).map((n) => ({
    at: n.at,
    run: (w, b) => {
      const long = n.d * b + (n.ring ? 0.4 : 0), loud = (0.98 + (n.at % 1 ? -0.1 : 0.02) + Math.random() * 0.06) / (n.spots.length > 1 ? 1.25 : 1);
      n.spots.forEach((s, i) => pluck('line', i === 0 && n.bend ? { s: s.s, f: s.f + n.bend } : s, w + i * 0.008, long, n.how ? loud * 0.85 : loud, touchOf(n), n.how ? 0.02 : 0));
    },
  }));
}

let timer = 0, playing: { start: number; from: number; beat: number; plan: Plan; hits: Hit[]; i: number; turn: number; count: number } | null = null;
export const isPlaying = () => playing !== null;
/** Told each time the loop comes round, with how many times it has been played. It may hand back a new plan. */
let round: (n: number) => Plan | null = () => null;

export async function play(plan: Plan, onRound: (n: number) => Plan | null, from = plan.loop[0]) {
  stop();
  const mine = ++request;
  wake();
  await Promise.all([load(plan), awake()]);
  if (mine !== request) return;
  round = onRound;
  const beat = 60 / plan.tempo, count = plan.mode === 'band' ? plan.beats : 0, start = ctx!.currentTime + 0.08;
  // Counted in on damped strings, so you know when to start.
  if (count) for (let i = 0; i < count; i++) for (const x of shape(plan.spans[0]).slice(1)) pluck('band', x, start + i * beat, 0.02, i ? 0.4 : 0.6, 'soft');
  playing = { start: start + count * beat, from, beat, plan, hits: hitsOf(plan).filter((h) => h.at >= from - 1e-6), i: 0, turn: 0, count };
  timer = window.setInterval(feed, 40);
  feed();
}
let request = 0;
const hitsOf = (p: Plan) => [...(p.mode === 'line' ? [] : bandHits(p)), ...(p.mode === 'band' ? [] : leadHits(p))].sort((a, b) => a.at - b.at);

function feed() {
  const p = playing;
  if (!p || !ctx) return;
  const until = ctx.currentTime + 0.25;
  for (;;) {
    const h = p.hits[p.i];
    if (h) {
      const when = p.start + (h.at - p.from) * p.beat;
      if (when > until) return;
      h.run(Math.max(when, ctx.currentTime), p.beat);
      p.i++;
      continue;
    }
    const end = p.start + (p.plan.loop[1] - p.from) * p.beat;
    if (end > until) return;
    p.turn++;
    p.plan = round(p.turn) ?? p.plan;
    Object.assign(p, { start: end, from: p.plan.loop[0], beat: 60 / p.plan.tempo, i: 0, hits: hitsOf(p.plan) });
    if (!p.hits.length) return stop();
  }
}
let changes = 0;
/** Swaps in a changed line without stopping. */
export async function change(plan: Plan) {
  const mine = ++changes;
  await load(plan);
  const p = playing;
  if (!p || !ctx || mine !== changes) return;
  const now = place();
  if (now === null || plan.tempo !== p.plan.tempo || plan.loop[0] !== p.plan.loop[0] || plan.loop[1] !== p.plan.loop[1] || plan.mode !== p.plan.mode) return void play(plan, round);
  const sent = (ctx.currentTime + 0.25 - p.start) / p.beat + p.from;
  p.plan = plan;
  p.hits = hitsOf(plan).filter((h) => h.at > sent);
  p.i = 0;
}
export function stop() {
  request++;
  clearInterval(timer);
  playing = null;
  if (!ctx) return;
  const now = ctx.currentTime;
  for (const l of live) { l.gain.gain.cancelScheduledValues(now); l.gain.gain.setTargetAtTime(0, now, 0.03); try { l.node.stop(now + 0.2); } catch { /* already over */ } }
  live = [];
}
/** Where the music is, in beats. Null while it is stopped or counting in. */
export function place(): number | null {
  if (!playing || !ctx) return null;
  const late = ctx.outputLatency || 0, at = (ctx.currentTime - late - playing.start) / playing.beat + playing.from;
  return at < playing.from ? (playing.turn ? playing.plan.loop[1] + (at - playing.from) : null) : at;
}
/** One note, when it is tapped or changed. */
export async function hear(n: Note) {
  wake();
  const p: Plan = { notes: [n], spans: [], beats: 4, loop: [n.at, n.at + 4], tempo: 80, mode: 'line', feel: 'held' };
  await Promise.all([load(p), awake()]);
  leadHits(p)[0]?.run(ctx!.currentTime + 0.02, 0.75);
}

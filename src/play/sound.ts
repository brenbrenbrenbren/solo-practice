/**
 * The band and the line, played on a recorded grand piano: Salamander Grand Piano by Alexander Holm, CC BY 3.0.
 *
 * It plays whatever notes it is given, so any chord, key, tempo or edit is heard at once. It is a piano on purpose.
 * The guitar is the player's. A better guitar engine can replace `lead` later without touching anything else.
 */
import { chordTones, mod12, pitch, type Note, type Span } from './music';

const NAMES = ['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B'];
const HAVE = Array.from({ length: 18 }, (_, i) => 36 + i * 3);

let ctx: AudioContext | null = null, out: GainNode, room: GainNode, ready: Promise<void> | null = null;
const samples = new Map<number, AudioBuffer>();

function open() {
  if (ctx) return ctx;
  const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = 'playback'; // plays even when the iPad is on silent
  ctx = new AudioContext({ latencyHint: 'interactive' });
  const squeeze = new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 3, attack: 0.005, release: 0.2 });
  out = new GainNode(ctx, { gain: 0.9 });
  out.connect(squeeze).connect(ctx.destination);
  const tail = new AudioBuffer({ length: ctx.sampleRate * 1.6, numberOfChannels: 2, sampleRate: ctx.sampleRate });
  for (let c = 0; c < 2; c++) { const x = tail.getChannelData(c); for (let i = 0, low = 0; i < x.length; i++) { low += ((Math.random() * 2 - 1) - low) * 0.35; x[i] = low * Math.exp((-5 * i) / x.length); } }
  room = new GainNode(ctx, { gain: 0.1 });
  room.connect(new ConvolverNode(ctx, { buffer: tail })).connect(squeeze);
  return ctx;
}
/** Loads the piano once. Call it from a tap, so the browser allows sound. */
export function wake(): Promise<void> {
  const c = open();
  void c.resume();
  return (ready ??= Promise.all(HAVE.map(async (p) => {
    const r = await fetch(new URL(`./piano/${NAMES[p % 12]}${Math.floor(p / 12) - 1}.mp3`, document.baseURI));
    if (!r.ok) throw new Error(`piano ${r.status}`);
    const b = await c.decodeAudioData(await r.arrayBuffer()), x = b.getChannelData(0);
    let i = 0; // decoders put different amounts of silence in front
    while (i < x.length && Math.abs(x[i]) < 0.003) i++;
    starts.set(p, Math.max(0, i / b.sampleRate - 0.002));
    samples.set(p, b);
  })).then(() => {}).catch((e) => { ready = null; throw e; }));
}
const starts = new Map<number, number>();

let live: { node: AudioBufferSourceNode; gain: GainNode; end: number }[] = [];
function strike(p: number, when: number, length: number, loud: number) {
  const near = HAVE.reduce((a, b) => (Math.abs(b - p) < Math.abs(a - p) ? b : a)), b = samples.get(near);
  if (!b || !ctx) return;
  const node = new AudioBufferSourceNode(ctx, { buffer: b, playbackRate: 2 ** ((p - near) / 12) }), gain = new GainNode(ctx, { gain: loud }), end = when + length;
  gain.gain.setValueAtTime(loud, end);
  gain.gain.setTargetAtTime(0, end, 0.09);
  node.connect(gain);
  gain.connect(out);
  gain.connect(room);
  node.start(when, starts.get(near));
  node.stop(end + 0.7);
  live = live.filter((l) => l.end > ctx!.currentTime);
  live.push({ node, gain, end: end + 0.7 });
}
function tick(when: number, strong: boolean) {
  if (!ctx) return;
  const g = new GainNode(ctx, { gain: 0 }), o = new OscillatorNode(ctx, { frequency: strong ? 1500 : 1100, type: 'triangle' });
  g.gain.setValueAtTime(strong ? 0.22 : 0.13, when);
  g.gain.exponentialRampToValueAtTime(0.001, when + 0.05);
  o.connect(g).connect(ctx.destination);
  o.start(when);
  o.stop(when + 0.06);
}

export type Mode = 'both' | 'band' | 'turns';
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

/** Left hand low, right hand just under the line: three notes that move as little as they can. */
function bandHits(p: Plan): Hit[] {
  const hits: Hit[] = [];
  let hand = [55, 59, 62];
  for (const s of p.spans) {
    if (s.at >= p.loop[1] || s.at + s.d <= p.loop[0]) continue;
    const bass = 36 + mod12((s.chord.bass ?? s.chord.root) - 0), low = bass > 43 ? bass - 12 + (bass - 12 < 33 ? 12 : 0) : bass, tones = chordTones(s.chord).slice(0, 4);
    const upper = tones.length > 3 ? tones.filter((_, i) => i !== 0) : tones;
    hand = upper.map((t) => { let best = 48; for (let n = 48; n <= 65; n++) if (mod12(n) === t && Math.abs(n - 57) < Math.abs(best - 57) + (mod12(best) === t ? 0 : 99)) best = n; return best; }).sort((a, b) => a - b);
    const put = (at: number, d: number, notes: number[], loud: number) => {
      if (s.at + at >= p.loop[0] - 1e-6 && s.at + at < p.loop[1] - 1e-6 && at < s.d) hits.push({ at: s.at + at, run: (w, b) => notes.forEach((n, i) => strike(n, w + i * 0.006 + Math.random() * 0.006, Math.min(d, s.d - at) * b, loud * (0.92 + Math.random() * 0.16))) });
    };
    if (p.feel === 'held') { put(0, s.d, [low], 0.34); put(0, s.d, hand, 0.2); }
    else if (p.feel === 'steady') { put(0, s.d, [low], 0.36); for (let t = 0; t < s.d; t++) put(t, 0.9, hand, t % 2 ? 0.15 : 0.2); }
    else {
      put(0, s.d, [low], 0.34);
      const roll = [low + 12 > 52 ? hand[0] : low + 12, ...hand];
      for (let t = 0.5, i = 0; t < s.d; t += 0.5, i++) put(t, Math.min(2, s.d - t), [roll[[1, 2, 3, 2, 1, 2, 3][i % 7]] ?? hand[0]], t % 1 ? 0.15 : 0.19);
    }
  }
  return hits;
}
function leadHits(p: Plan): Hit[] {
  return p.notes.filter((n) => n.at >= p.loop[0] - 1e-6 && n.at < p.loop[1] - 1e-6).map((n) => ({
    at: n.at,
    run: (w, b) => {
      const long = Math.min(n.d + (n.ring ? 1 : 0), p.loop[1] - n.at + 0.5) * b, loud = (0.62 + (n.at % 1 ? -0.07 : 0.03) + Math.random() * 0.05) / (n.spots.length > 1 ? 1.2 : 1);
      n.spots.forEach((s, i) => {
        const to = pitch(s) + (i === 0 ? n.bend ?? 0 : 0), grace = i === 0 && n.bend ? pitch(s) : n.scoop ? to - 1 : null, wait = Math.min(0.09, b * 0.2);
        if (grace !== null) strike(grace, w, wait, loud * 0.7);
        strike(to, w + (grace !== null ? wait : 0), long - (grace !== null ? wait : 0), loud);
      });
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
  await wake();
  if (mine !== request) return;
  round = onRound;
  const beat = 60 / plan.tempo, count = plan.mode === 'both' ? 0 : plan.beats, start = ctx!.currentTime + 0.08;
  for (let i = 0; i < count; i++) tick(start + i * beat, i === 0);
  playing = { start: start + count * beat, from, beat, plan, hits: hitsOf(plan, 0).filter((h) => h.at >= from - 1e-6), i: 0, turn: 0, count };
  timer = window.setInterval(feed, 40);
  feed();
}
let request = 0;
const hitsOf = (p: Plan, turn: number) => [...bandHits(p), ...(p.mode === 'both' || (p.mode === 'turns' && turn % 2 === 0) ? leadHits(p) : [])].sort((a, b) => a.at - b.at);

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
    Object.assign(p, { start: end, from: p.plan.loop[0], beat: 60 / p.plan.tempo, i: 0, hits: hitsOf(p.plan, p.turn) });
    if (!p.hits.length) return stop();
  }
}
/** Swaps in a changed line without stopping. */
export function change(plan: Plan) {
  const p = playing;
  if (!p || !ctx) return;
  const now = place();
  if (now === null || plan.tempo !== p.plan.tempo || plan.loop[0] !== p.plan.loop[0] || plan.loop[1] !== p.plan.loop[1] || plan.mode !== p.plan.mode) return void play(plan, round);
  const sent = (ctx.currentTime + 0.25 - p.start) / p.beat + p.from;
  p.plan = plan;
  p.hits = hitsOf(plan, p.turn).filter((h) => h.at > sent);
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
export const yourTurn = () => !!playing && (playing.plan.mode === 'band' || (playing.plan.mode === 'turns' && playing.turn % 2 === 1));
/** One note, when it is tapped or changed. */
export async function hear(n: Note) {
  await wake();
  leadHits({ notes: [n], spans: [], beats: 4, loop: [n.at, n.at + 4], tempo: 80, mode: 'both', feel: 'held' })[0]?.run(ctx!.currentTime + 0.02, Math.min(0.75, 0.75));
}

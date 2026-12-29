/**
 * Writes what a guitarist would play over a set of chords.
 *
 * Every bar has a rhythm and a contour, and neighbouring bars share them, so the line says something and then answers it.
 * Each note is then chosen among real hand shapes on the neck: the search weighs how well a shape fits the chord, how
 * smoothly it leads from the one before, and how far the hand has to move. The result can always be played.
 */
import { OPEN, chordTones, mod12, pitch, scaleFor, spanAt, spans, type Note, type Span, type Spot } from './music';
import type { Chord, Key } from '../core/theory';

export type Drill = 'arpeggio' | 'scale' | 'skip' | 'approach';
export type Style = 'voices' | 'sixths' | 'thirds' | 'steel' | 'melody' | 'open' | Drill;
export interface Wish {
  style: Style | 'mix';
  busy: 1 | 2 | 3;
  where: 'low' | 'middle' | 'high';
  /** Fills answer a singer every second bar. */
  room: boolean;
  /** Heavier strings and no cutaway: no bends, and nothing far up the neck. */
  acoustic?: boolean;
}
export interface Bar { seed: number; notes: Note[]; kept?: boolean; style?: Style; /** What a melody bar is built from, for the player to learn. */ idea?: Idea }

type Random = () => number;
export function random(seed: number): Random {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = <T>(r: Random, a: readonly T[]) => a[Math.floor(r() * a.length)];

/* ---------- Rhythm ---------- */

const RHYTHMS: Record<number, Record<number, number[][]>> = {
  4: {
    1: [[0, 2, 3], [0, 1.5, 3], [0, 2.5, 3], [0, 1, 3], [0.5, 1.5, 3]],
    2: [[0, 1, 1.5, 2, 3], [0, 1.5, 2, 2.5, 3], [0, 0.5, 1, 2, 3.5], [0, 1.5, 2, 3, 3.5], [0.5, 1, 1.5, 2, 3], [0, 0.5, 1.5, 2, 3]],
    3: [[0, 0.5, 1, 1.5, 2, 2.5, 3], [0, 0.75, 1, 1.5, 2, 2.75, 3, 3.5], [0, 0.5, 0.75, 1, 2, 2.5, 2.75, 3], [0, 0.5, 1, 1.25, 1.5, 2, 3, 3.5], [0, 0.25, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]],
  },
  3: {
    1: [[0, 2], [0, 1.5], [0, 1]],
    2: [[0, 1, 1.5, 2], [0, 0.5, 1, 2], [0, 1.5, 2, 2.5], [0, 1, 2, 2.5]],
    3: [[0, 0.5, 1, 1.5, 2, 2.5], [0, 0.75, 1, 1.5, 2, 2.5], [0, 0.5, 1, 1.25, 1.5, 2]],
  },
};
const ENDINGS: Record<number, Record<number, number[][]>> = {
  4: { 1: [[0], [0, 1]], 2: [[0, 1, 1.5, 2], [0, 0.5, 1], [0, 0.5, 1, 2]], 3: [[0, 0.5, 1, 1.5, 2], [0, 0.25, 0.5, 1, 1.5, 2], [0, 0.5, 0.75, 1, 1.5, 2]] },
  3: { 1: [[0], [0, 1]], 2: [[0, 0.5, 1], [0, 1]], 3: [[0, 0.5, 1, 1.5], [0, 0.25, 0.5, 1]] },
};
/** Where the top note wants to be through a bar, from -1 to 1. */
const CONTOURS: ((x: number) => number)[] = [
  (x) => 1 - 2 * x, (x) => 2 * x - 1, (x) => Math.sin(Math.PI * x) * 1.6 - 0.6, (x) => 0.7 - Math.sin(Math.PI * x) * 1.5, (x) => Math.cos(x * Math.PI * 2) * 0.8,
];
/** Bars one to four of a phrase, in kinds of playing that sit well next to each other. Single notes lead; pairs answer. */
const MIXES: Style[][] = [
  ['melody', 'melody', 'voices', 'melody'], ['melody', 'voices', 'melody', 'voices'], ['voices', 'voices', 'melody', 'melody'],
  ['melody', 'melody', 'melody', 'voices'], ['open', 'melody', 'open', 'voices'], ['melody', 'melody', 'sixths', 'steel'], ['thirds', 'voices', 'melody', 'melody'],
];

/* ---------- Melody ---------- */

/** A tune breathes: fewer notes, some of them long, and often a rest of the ear before the next bar. */
const TUNES: Record<number, Record<number, number[][]>> = {
  4: { 1: [[0, 2, 3], [0, 1.5, 3], [0, 3], [0, 1, 2.5]], 2: [[0, 0.5, 1, 1.5, 2, 3], [0, 0.5, 1.5, 2, 3, 3.5], [0, 1, 1.5, 2, 3.5], [0, 1.5, 2, 3, 3.5], [0, 0.5, 1, 2.5, 3], [0.5, 1, 1.5, 2, 3], [1, 1.5, 2, 3, 3.5], [0, 0.5, 1.5, 2, 3], [0, 2, 2.5, 3, 3.5], [0, 1.5, 2, 2.5, 3.5]], 3: RHYTHMS[4][3] },
  3: { 1: [[0, 2], [0, 1.5]], 2: [[0, 1, 1.5, 2], [0, 1.5, 2, 2.5], [0, 0.5, 1, 2]], 3: RHYTHMS[3][3] },
};
const LANDINGS: Record<number, number[][]> = { 1: [[0], [0, 1]], 2: [[0, 0.5, 1], [0, 1], [0, 0.5], [0, 1, 1.5]], 3: [[0, 0.5, 1, 1.5], [0, 0.25, 0.5, 1], [0, 0.5, 1]] };
/**
 * What a bar of melody is built from. These are the groupings that turn up across fine improvisers on any instrument, and the reason
 * a line doesn't sound like a scale being run: docs/vocabulary.md says where each comes from.
 */
export type Idea = 'turn' | 'four' | 'triad' | 'pedal' | 'threes' | 'leap' | 'shadow' | 'fall' | 'stairs' | 'pairs';
export const IDEAS: Record<Idea, string> = {
  turn: 'A short turn around one note, said again from a new place.',
  four: 'Root, second, third and fifth, out of order, so it never sounds like a scale.',
  triad: 'A second triad laid over the chord, broken up. It brings out the seventh and ninth.',
  pedal: 'One note keeps coming back while the line walks past it, as fiddlers and pianists do.',
  threes: 'Groups of three across the beat, so the accent keeps moving.',
  leap: 'A wide leap, then steps back the other way.',
  fall: 'A long walk down with one extra fret slipped in.',
  stairs: 'A step down, then a drop, and again from there.',
  pairs: 'Pairs of neighbours that climb, each pair a skip above the last.',
  shadow: 'The note, the fret just below, and back, before the line opens out.',
};
const TURNS = [[0, 1, -1, 0, 2, 1, 0], [0, -1, 1, 0, -2, 0, 1], [0, 2, 1, -1, 0, 1, 0], [0, 0, 1, -1, 0, 2, 1]];
/** Orders to take a chord's notes in. Never more than two the same way. */
const BROKEN = [[0, 2, 1, 3, 2, 1, 0, 1], [0, -1, 1, 0, 2, 1, 3, 2], [0, 1, -1, 0, -2, -1, 0, 1], [0, 2, -1, 1, 0, 2, 1, 0]];
/** The bar's notes from its first, `n` of them. */
function idea(kind: Idea, start: number, n: number, c: Chord, scale: number[], r: Random): number[] {
  // Players climb in short leaps and come down in long steps, so the two aren't mirrors.
  const way = r() < { turn: 0.4, four: 0.75, triad: 0.75, pedal: 0.35, threes: 0.15, leap: 0.8, shadow: 0.5, fall: 0, stairs: 0, pairs: 1 }[kind] ? 1 : -1, all = [...Array(n).keys()], root = mod12(c.root);
  const along = (set: number[], order: number[]) => {
    const rungs = [...Array(110).keys()].map((k) => k + 10).filter((p) => p === start || set.includes(mod12(p))), home = rungs.indexOf(start);
    return all.map((k) => rungs[home + way * order[k % order.length]]);
  };
  if (kind === 'four') return along([root, step(root + 12, 1, scale), step(root + 12, 2, scale), step(root + 12, 4, scale)].map(mod12), pick(r, BROKEN));
  if (kind === 'triad') { const low = step(root + 12, r() < 0.5 ? 2 : 4, scale); return along([low, step(low, 2, scale), step(low, 4, scale)].map(mod12), pick(r, BROKEN)); }
  if (kind === 'fall') {
    // The extra half step goes only where good players put it: 6 to 5 or 2 to 1, 1 to 7 on a dominant, 4 to 3 on a minor chord.
    const minor = /^m(?!aj)/.test(c.quality), seventh = /^(7|9|13)/.test(c.quality), slots = [2, ...(minor ? [5] : [9]), ...(seventh ? [0] : [])], out = [start];
    let slipped = false;
    while (out.length < n) {
      const p = out[out.length - 1], down = step(p, -1, scale), slip = !slipped && p - down === 2 && slots.includes(mod12(p - root));
      if (slip) { slipped = true; out.push(p - 1); if (out.length < n) out.push(down); } else out.push(down);
    }
    return out;
  }
  if (kind === 'stairs' || kind === 'pairs') { const order = pick(r, kind === 'stairs' ? [[0, 1, 3, 4, 6, 5, 4], [0, 1, 4, 3, 4, 6, 5]] : [[0, 1, 3, 4, 6, 5, 4], [0, 1, 2, 3, 5, 4, 2]]); return all.map((k) => step(start, way * order[k % 7], scale)); }
  if (kind === 'pedal') { const still = step(start, way * 4, scale), go = r() < 0.6 ? way : -way; return all.map((k) => (k % 2 ? still : step(start, (go * k) / 2, scale))); }
  if (kind === 'threes') { const cell = pick(r, [[0, 2, 1], [0, -2, -1], [0, 1, -1]]); return all.map((k) => step(start, way * (cell[k % 3] - Math.floor(k / 3)), scale)); }
  if (kind === 'leap') { const far = pick(r, [4, 5, 5, 7]); return all.map((k) => (k ? step(start, way * (far - [0, 1, 2, 1, 3, 2, 4, 3][(k - 1) % 8]), scale) : start)); }
  if (kind === 'shadow') { const after = pick(r, [[2, 1, 3, 2, 0], [-2, 0, 1, -1, 0], [4, 2, 3, 1, 0]]); return all.map((k) => (k === 1 ? start - 1 : k === 2 || !k ? start : step(start, after[(k - 3) % 5], scale))); }
  const turn = pick(r, TURNS);
  return all.map((k) => step(start, way * turn[k % turn.length], scale));
}
/** Ideas that need a few notes to be heard. */
const LONG: Idea[] = ['four', 'triad', 'pedal', 'threes', 'leap', 'shadow', 'turn', 'fall', 'stairs', 'pairs'], SHORT: Idea[] = ['leap', 'triad', 'turn', 'four'];
/** How high each bar of a phrase sits. One of them is the top of the hill. */
const HILLS = [[0, 2, 5, -1], [4, 2, 0, -2], [-3, 0, 4, 1], [2, 5, 1, 0]];

/* ---------- Shapes ---------- */

interface Shape { spots: Spot[]; bend?: number; /** A half step from the note it leads to. */ near?: boolean; fixed?: Note }
interface Onset { at: number; d: number; bar: number; style: Style; want: number; strong: number; last: boolean; /** Decided by the tune, before anyone thinks about fingers. */ tune?: number; acoustic?: boolean; span: Span; next?: Span; shapes: Shape[]; r: Random }

const SIXTHS = [[3, 5], [2, 4], [1, 3]], THIRDS = [[4, 5], [3, 4], [2, 3]];
const TOP = 17;
/** As far up as an acoustic is comfortable. */
export const NECK = 12;
const WHERE = { low: 58, middle: 65, high: 71 };
const at = (s: number, p: number): Spot => ({ s, f: p - OPEN[s] });
const fits = (x: Spot) => x.f >= 1 && x.f <= TOP;

/** The note `n` scale steps from p. */
function step(p: number, n: number, scale: number[]): number {
  let left = Math.abs(n), q = p;
  while (left) { q += Math.sign(n); if (scale.includes(mod12(q))) left--; }
  return q;
}

function pairs(kind: 'sixths' | 'thirds', scale: number[]): Shape[] {
  const out: Shape[] = [];
  for (const [a, b] of kind === 'sixths' ? SIXTHS : THIRDS) for (let f = 1; f <= TOP; f++) {
    const p = OPEN[a] + f;
    if (!scale.includes(mod12(p))) continue;
    const hi = at(b, step(p, kind === 'sixths' ? 5 : 2, scale));
    if (fits(hi) && Math.abs(hi.f - f) <= 3) out.push({ spots: [{ s: a, f }, hi] });
  }
  return out;
}
function singles(scale: number[]): Shape[] {
  const out: Shape[] = [];
  for (let s = 1; s < 6; s++) for (let f = 1; f <= TOP; f++) if (scale.includes(mod12(OPEN[s] + f))) out.push({ spots: [{ s, f }] });
  return out;
}
/** A note pushed up into the chord under one that holds still, as a pedal steel does it. */
function steelBends(scale: number[], tones: number[], low: number): Shape[] {
  const out: Shape[] = [];
  for (const [b, tops] of [[3, [4, 5]], [4, [5]]] as const) for (let f = low; f <= TOP - 1; f++) {
    const p = OPEN[b] + f, up = step(p, 1, scale), bend = up - p; if (bend > 2) continue;
    if (!scale.includes(mod12(p)) || !tones.slice(0, 3).includes(mod12(up))) continue;
    for (const t of tops) for (let g = f; g <= f + 3; g++) {
      const q = OPEN[t] + g;
      if (fits({ s: t, f: g }) && tones.slice(0, 3).includes(mod12(q)) && mod12(q - up) !== 0) out.push({ spots: [{ s: b, f }, { s: t, f: g }], bend });
    }
  }
  return out;
}

const known = new Map<string, Shape[]>();
/** Any two chord or scale notes one hand can hold with a finger each, from a third to a tenth and a bit. */
function voices(scale: number[]): Shape[] {
  const had = known.get(String(scale)), out: Shape[] = [];
  if (had) return [...had];
  for (const [a, b] of [[1, 3], [1, 4], [2, 3], [2, 4], [2, 5], [3, 4], [3, 5], [4, 5]]) for (let f = 0; f <= TOP; f++) for (let g = 0; g <= TOP; g++) {
    if (f && g ? Math.abs(f - g) > 3 : Math.max(f, g) > 4) continue;
    const wide = OPEN[b] + g - OPEN[a] - f;
    if (wide >= 3 && wide <= 17 && scale.includes(mod12(OPEN[a] + f)) && scale.includes(mod12(OPEN[b] + g))) out.push({ spots: [{ s: a, f }, { s: b, f: g }] });
  }
  known.set(String(scale), out);
  return [...out];
}
/** Thirds and sixths sing, open fourths and fifths are plain, the rest needs a reason. By semitones within the octave. */
const SWEET = [0.9, 2, 1.2, 0, 0, 0.6, 0.8, 0.5, 0, 0, 0.9, 1.6];

const top = (x: Shape) => Math.max(...x.spots.map((p, i) => pitch(p) + (i === 0 ? x.bend ?? 0 : 0)));
/** Where the hand is. Open strings don't need it. */
const hand = (x: Shape) => { const f = x.spots.filter((p) => p.f); return f.length ? f.reduce((s, p) => s + p.f, 0) / f.length : null; };
const sameStrings = (a: Shape, b: Shape) => a.spots.length === b.spots.length && a.spots.every((p, i) => p.s === b.spots[i].s);

function shapesFor(o: Onset, key: Key): Shape[] {
  const scale = scaleFor(o.span.chord, key), tones = chordTones(o.span.chord);
  const base = o.style === 'voices' ? voices(scale) : o.style === 'sixths' ? pairs('sixths', scale) : o.style === 'thirds' ? pairs('thirds', scale) : singles(scale);
  if (o.style === 'steel' && o.d >= 1) base.push(...steelBends(scale, tones, o.acoustic ? 0 : 5));
  if (o.style === 'steel' && o.d >= 1) base.push(...pairs('thirds', scale));
  // A half step below where the line is going, only just before it arrives.
  if (o.d <= 0.5 && !o.strong && o.style !== 'voices') {
    const to = scaleFor((o.next ?? o.span).chord, key), kin = o.style === 'sixths' ? pairs('sixths', to) : o.style === 'thirds' ? pairs('thirds', to) : singles(to);
    for (const x of kin) if (x.spots.every((p) => p.f > 1)) base.push({ spots: x.spots.map((p) => ({ s: p.s, f: p.f - 1 })), near: true });
  }
  return o.acoustic ? base.filter((x) => x.spots.every((p, i) => p.f + (i === 0 ? x.bend ?? 0 : 0) <= NECK)) : base;
}

function fit(x: Shape, o: Onset, tones: number[]): number {
  if (x.fixed) return 0;
  const notes = x.spots.map((p, i) => mod12(pitch(p) + (i === 0 ? x.bend ?? 0 : 0)));
  const out = notes.filter((n) => !tones.includes(n)).length;
  if (o.tune !== undefined) return Math.max(0, Math.max(...x.spots.map((p) => p.f)) - 9) * 0.3 + (x.spots.length > 1 ? SWEET[mod12(pitch(x.spots[1]) - pitch(x.spots[0]))] : 0) + o.r() * 0.4;
  let c = x.near ? 0.9 : out * (o.strong * 3.2 + (o.d >= 1 ? 1.3 : 0.15));
  if (notes.length === 1 && !x.near) {
    const n = notes[0], i = tones.indexOf(n);
    if (o.strong) c += i === 1 ? -0.8 : i === 3 ? -0.5 : i === 0 && !o.last ? 0.5 : 0;
  }
  if (notes.length === 2 && o.strong && !out && !notes.includes(tones[1])) c += 0.7;
  if (o.style === 'voices') c += SWEET[mod12(pitch(x.spots[1]) - pitch(x.spots[0]))];
  if (o.last && !x.near) c += notes.includes(tones[1]) || notes.includes(tones[0]) ? 0 : 2;
  if (o.style === 'steel' && o.d >= 1) c += x.bend ? (o.strong === 1 || o.last ? -3 : -1.2) : 0.4;
  const h = Math.max(...x.spots.map((p) => p.f));
  c += Math.max(0, h - (o.acoustic ? 9 : 14)) * 0.5 + Math.abs(top(x) - o.want) * 0.3;
  return c + o.r() * 0.9;
}

function move(a: Shape, b: Shape, time: number, apart = false): number {
  const d = top(b) - top(a), from = hand(a), to = hand(b), far = from === null || to === null ? 0 : Math.abs(to - from);
  if (apart && a.spots.length === 2 && !a.near && !a.bend) {
    // Two voices: they part, close in, or one waits while the other walks. Going the same way together is the exception.
    const under = pitch(b.spots[0]) - pitch(a.spots[0]), leap = (n: number) => [0, 0, 0, 0.4, 0.8, 1.2][Math.abs(n)] ?? 3;
    const wide = mod12(top(b) - pitch(b.spots[0]));
    if (d * under > 0 && (wide === 0 || wide === 7) && wide === mod12(top(a) - pitch(a.spots[0]))) return 5; // hollow fifths or octaves in step
    return (d === 0 && under === 0 ? 3 : d === 0 || under === 0 ? 0.25 : d * under < 0 ? 0 : 1.7) + leap(d) + leap(under)
      + (Math.max(0, far - 2) * 0.5) / Math.max(0.5, time) + (sameStrings(a, b) ? 0 : 0.35);
  }
  if (a.near) { // it has to resolve by one fret
    if (!sameStrings(a, b) || b.bend || b.spots.some((p, i) => p.f - a.spots[i].f !== 1)) return 1e6;
    return -0.6;
  }
  let c = b.near && sameStrings(a, b) && b.spots.every((p, i) => a.spots[i].f - p.f === 1) ? 1.6 : 0; // there and straight back says little
  if (a.bend && b.bend && d === 0) c += 1.5;
  c += d === 0 ? 1.3 : [0, 0, 0, 0.3, 0.5, 0.7, 1.3, 1.3, 2, 2.2, 2.4, 2.6, 2.4][Math.min(12, Math.abs(d))];
  c += (Math.max(0, far - 2) * 0.45) / Math.max(0.5, time);
  if (!sameStrings(a, b)) c += a.spots.length === b.spots.length && a.spots.length > 1 ? 0.8 : 0;
  if (a.spots.length === 1 && b.spots.length === 1) c += Math.max(0, Math.abs(a.spots[0].s - b.spots[0].s) - 1) * 1.2;
  return c;
}

/** The easiest-sounding way through every onset. */
function solve(all: Onset[], key: Key): Shape[] {
  let rows: { x: Shape; c: number; from: number }[][] = [];
  all.forEach((o, i) => {
    const tones = chordTones(o.span.chord), from = i ? rows[i - 1] : null, time = i ? o.at - all[i - 1].at : 0;
    const shapes = o.shapes.length ? o.shapes : shapesFor(o, key);
    let row = shapes.map((x) => ({ x, own: fit(x, o, tones) })).sort((a, b) => a.own - b.own).slice(0, 80).map(({ x, own }) => {
      if (!from) return { x, c: own + (x.near && all.length === 1 ? 1e6 : 0), from: -1 };
      let c = Infinity, k = 0;
      // After a rest the hand has time, and the ear starts again.
      const rest = time > all[i - 1].d + 1.01;
      from.forEach((p, j) => { const t = p.c + (rest && !p.x.near ? move(p.x, x, 4) * 0.4 : move(p.x, x, time, o.style === 'voices')); if (t < c) { c = t; k = j; } });
      return { x, c: c + own, from: k };
    });
    const last = i === all.length - 1 || all[i + 1].at > o.at + o.d + 0.01;
    if (last) row = row.filter((s) => !s.x.near);
    rows.push(row.sort((a, b) => a.c - b.c).slice(0, 60));
  });
  const out: Shape[] = [];
  let k = 0;
  for (let i = all.length - 1; i >= 0; i--) { out.unshift(rows[i][k].x); k = rows[i][k].from; }
  rows = [];
  return out;
}

/** What gives an amateur away, counted: docs/vocabulary.md has the list. */
function flaws(all: Onset[], tune: number[], key: Key, home: number): number {
  let bad = 0, up = 1, box = 1, roots = 0, changes = 0;
  const five = (key.minor ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9]).map((n) => mod12(n + key.tonic)), peak = new Map<number, [number, number]>(), bars = new Map<number, string>();
  all.forEach((o, i) => {
    const p = tune[i], a = tune[i - 1], b = tune[i + 1], f = Math.floor(o.bar / 4), top = peak.get(f);
    if (p === undefined) { up = box = 1; return; }
    if (!top || p > top[0]) peak.set(f, [p, 1]); else if (p === top[0] && a !== p) top[1]++;
    bars.set(o.bar, `${bars.get(o.bar) ?? ''} ${p}`);
    if (o.strong === 1) { changes++; if (mod12(p) === o.span.chord.root) roots++; }
    if (a === undefined) return;
    const by = p - a, size = Math.abs(by);
    up = by > 0 && by < 3 ? up + 1 : 1;
    if (up === 5) bad += 2; // a long climb by step
    box = size === 2 || size === 3 ? (five.includes(mod12(p)) && five.includes(mod12(a)) ? box + 1 : 1) : 1;
    if (box === 5) bad += 3; // a pentatonic run
    if (size > 12) bad += 2;
    if (!by) bad += 0.5;
    // A leap out to the edge turns back.
    if (size > 5 && b !== undefined && Math.abs(p - home) > Math.abs(a - home) && Math.sign(b - p) === Math.sign(by)) bad += 1.5;
    // The new chord's third, reached by step, is the best sound there is.
    if (o.strong === 1) bad += size > 0 && size < 3 ? (mod12(p) === chordTones(o.span.chord)[1] ? -0.7 : -0.2) : size > 7 ? 0.8 : 0;
  });
  for (const [, n] of peak.values()) bad += Math.max(0, n - 2) * 0.7;
  if (changes > 2 && roots / changes > 0.4) bad += 2;
  const said = [...bars.values()];
  return bad + (said.length - new Set(said).size) * 2 + 3;
}
/** Decides a tune's notes: a chord note to start each bar, the same idea from each, and a step into the next bar. */
function compose(all: Onset[], wish: Wish, key: Key, phrase: (bar: number) => Random, harmony: boolean, told: (bar: number, idea: Idea) => void, seeds: number[]) {
  const home = WHERE[wish.where], low = home - 9, high = Math.min(home + 11, wish.acoustic ? OPEN[5] + NECK : 81);
  const near = (p: number, set: number[], not = -1) => { for (let k = 0; k < 13; k++) for (const q of [p + k, p - k]) if (q >= low && q <= high && q !== not && set.includes(mod12(q))) return q; return p; };
  const isTune = (o?: Onset) => o?.style === 'melody' && !o.shapes.length, starts = (i: number) => i === 0 || all[i - 1].bar !== all[i].bar;
  const plan = new Map<number, number>();
  let was = -1;
  all.forEach((o, i) => {
    if (o.shapes.length) { was = top(o.shapes[0]); return; }
    if (!isTune(o) || !starts(i)) return;
    const tones = chordTones(o.span.chord), want = home + pick(phrase(o.bar), HILLS)[o.bar % 4], ends = all.some((x) => x.bar === o.bar && x.last);
    let best = home, c = Infinity;
    for (let p = low; p <= high; p++) {
      const n = tones.indexOf(mod12(p)); if (n < 0) continue;
      const cost = Math.abs(p - want) * 0.3 + (was < 0 ? 0 : Math.max(0, Math.abs(p - was) - 4) * 0.4 + (p === was ? 1 : 0)) + (n === 1 ? -0.9 : n === 0 ? (ends ? -0.4 : 0.6) : n > 2 ? -0.4 : 0) + o.r() * 1.6;
      if (cost < c) { c = cost; best = p; }
    }
    plan.set(o.bar, was = best);
  });
  const draft = (take: number) => {
    const tune: number[] = [], kinds = new Map<number, Idea>();
    let bar = -1, j = 0, line: number[] = [], last = -1, lean = false, slips = false, r: Random = () => 0;
    all.forEach((o, i) => {
      if (!isTune(o)) { last = -1; return; }
      const start = plan.get(o.bar)!, tones = chordTones(o.span.chord), scale = scaleFor(o.span.chord, key);
      if (o.bar !== bar) {
        bar = o.bar; j = 0; r = random(seeds[bar] + take * 7919);
        const own = all.filter((x) => x.bar === bar), kind = pick(r, own.length > 3 ? LONG : SHORT);
        line = idea(kind, start, own.length, o.span.chord, scale, r);
        kinds.set(bar, kind);
        slips = kind === 'fall';
        // Landing late: the note above the target takes the beat, then gives way.
        lean = own.length > 1 && own[1].last && own[1].span === o.span && r() < 0.3;
      }
      const next = all[i + 1], after = all[i + 2], into = (x?: Onset) => (x && x.bar === o.bar + 1 && isTune(x) ? plan.get(x.bar) : undefined);
      const to = into(next), soon = next?.bar === o.bar && !next.last && !next.strong && next.d <= 0.5 ? into(after) : undefined;
      let p = start;
      if (lean && j < 2) p = j ? start : step(start, 1, scale);
      else if (j) {
        p = line[j];
        if (p < low || p > high) p = 2 * start - p;
        if (!o.strong && !tones.includes(mod12(p)) && !scale.includes(mod12(p)) && p !== start - 1 && !slips) p = step(p, 1, scale);
        if (last >= 0 && Math.abs(p - last) > 9 && line[j - 1] !== last) p = step(last, Math.sign(p - last) * 3, scale);
        if (to !== undefined && !o.strong && !o.last && o.d <= 1) {
          // Into the next bar: around the note from both sides, up from a fret below, or by step from the side the tune is on.
          const side = last >= to ? 1 : -1, other = scaleFor(next.span.chord, key);
          p = o.d <= 0.5 && (last === step(to, 1, other) || last === to - 3 || last === to - 2 || r() < 0.35) ? to - 1 : step(to, side, other);
          if (p === last) p = step(to, -side, other);
        } else if (soon !== undefined && !o.strong && !o.last && o.d <= 1 && Math.abs(last - soon) <= 7 && last !== step(soon, 1, scale)) p = step(soon, 1, scale); // the first half of going around it
        else if (o.last) p = near(p, tones.slice(0, r() < 0.3 ? 3 : 2));
        else if (o.strong || o.d >= 1.5 || (o.d >= 1 && !tones.includes(mod12(p)) && tones.includes(mod12(p - 1)))) p = near(p, tones, last);
        p = Math.max(low, Math.min(high, p));
      }
      last = p; j++; tune[i] = p;
    });
    return { tune, kinds };
  };
  // Several drafts, and an ear that knows what gives an amateur away. The best one is kept.
  let best = draft(0), least = flaws(all, best.tune, key, home);
  for (let k = 1; k < 24 && least > 0; k++) { const d = draft(k), f = flaws(all, d.tune, key, home); if (f < least) { best = d; least = f; } }
  best.kinds.forEach((kind, i) => told(i, kind));
  all.forEach((o, i) => {
    const p = best.tune[i];
    if (p === undefined) return;
    const tones = chordTones(o.span.chord);
    o.tune = p;
    const spots = OPEN.map((_, s) => at(s, p)).filter((x) => x.f >= 0 && x.f <= (wish.acoustic ? NECK : TOP));
    o.shapes = spots.map((x) => ({ spots: [x] }));
    // In a mix, a note the tune rests on may get a second voice under it.
    if (harmony && (o.last ? o.r() < 0.6 : o.d >= 1.5 && o.r() < 0.3)) {
      const both = voices(tones).filter((x) => pitch(x.spots[1]) === p && p - pitch(x.spots[0]) <= 12 && x.spots.every((y) => y.f <= (wish.acoustic ? NECK : TOP)));
      if (both.length) o.shapes = both;
    }
  });
}

/* ---------- Ringing chords ---------- */

/** Bass, fifth, tenth and one note above, close to where the last one was. */
function voicing(c: Chord, near: number, key: Key, r: Random): Spot[] {
  const tones = chordTones(c), scale = scaleFor(c, key), bass = c.bass ?? c.root, all: { v: Spot[]; c: number }[] = [];
  for (const s of [0, 1]) for (let f = 0; f <= 12; f++) {
    if (mod12(OPEN[s] + f) !== bass) continue;
    const want = (str: number, ok: number[]) => {
      let best: Spot | null = null;
      for (let g = Math.max(0, f - 1); g <= f + 3; g++) if (ok.includes(mod12(OPEN[str] + g)) && (g > 0 || f <= 3) && (!best || Math.abs(g - f - 1) < Math.abs(best.f - f - 1))) best = { s: str, f: g };
      return best;
    };
    const third = want(s + 3, [tones[1]]), fifth = want(s + 2, [tones[2], tones[0]]) ?? want(s + 1, [tones[2]]);
    const nine = mod12(c.root + 2), colours = [tones[3], scale.includes(nine) ? nine : undefined, tones[2], tones[0]].filter((t) => t !== undefined).sort(() => r() - 0.5);
    const over = colours.reduce<Spot | null>((got, t) => got ?? want(s + 4, [t]), null);
    if (third && fifth && over) all.push({ v: [{ s, f }, fifth, third, over], c: Math.abs(f - near) * 0.6 + r() * 1.5 + (f > 9 ? 2 : 0) });
  }
  if (all.length) return all.sort((a, b) => a.c - b.c)[0].v;
  // An odd bass or an odd chord: whatever chord notes lie under the hand, one to a string.
  const under = ladder(tones, Math.max(1, Math.min(9, near))).filter((x, i, a) => a.findIndex((y) => y.s === x.s) === i);
  return [0, 2, 3, 4].map((i) => under[Math.min(i, under.length - 1)]);
}
const RINGS: Record<number, [number, number][][]> = {
  1: [[[0, 0], [1, 2], [2, 3]], [[0, 0], [0, 2], [2, 3]]],
  2: [[[0, 0], [0.5, 1], [1, 2], [1.5, 3], [2.5, 2], [3, 3]], [[0, 0], [0, 2], [1, 1], [1.5, 3], [2, 2], [3, 1]], [[0, 0], [1, 2], [1.5, 1], [2, 3], [3, 2]]],
  3: [[[0, 0], [0.5, 1], [1, 2], [1.5, 3], [2, 1], [2.5, 2], [3, 3], [3.5, 2]], [[0, 0], [0.5, 2], [1, 1], [1.5, 3], [2, 2], [2.5, 1], [3, 3], [3.5, 1]]],
};
function ringing(bar: number, all: Span[], beats: number, wish: Wish, key: Key, near: number, r: Random): Note[] {
  const out: Note[] = [];
  const pattern = pick(r, RINGS[wish.busy]);
  let f = near;
  for (const s of all.filter((x) => x.at >= bar * beats && x.at < (bar + 1) * beats)) {
    const v = voicing(s.chord, f, key, r);
    if (!v.length) continue;
    f = v[0].f;
    for (const [t, i] of pattern) {
      if (t >= s.d) continue;
      const same = out.find((x) => x.at === s.at + t);
      if (same) same.spots.push(v[i]); else out.push({ at: s.at + t, d: s.d - t, spots: [v[i]], ring: true });
    }
  }
  return out;
}

/* ---------- Fingers ---------- */

export const DRILLS: Drill[] = ['arpeggio', 'scale', 'skip', 'approach'];
const isDrill = (s: Style): s is Drill => (DRILLS as Style[]).includes(s);
/** Steps along the ladder, over and over. Straight runs are only one of them, so fingers learn music and not a reflex. */
const WALKS: Record<Drill, number[][]> = {
  arpeggio: [[1], [2, -1], [1, 1, -1]], scale: [[1], [1, 1, 1, -2], [2, -1], [1, 1, -1, 1]], skip: [[2, -1], [3, -2], [3, -1, -1]], approach: [[1]],
};

/** Every note of a set inside one hand position, low to high. */
function ladder(set: number[], fret: number): Spot[] {
  const out: Spot[] = [];
  for (let s = 0; s < 6; s++) for (let f = fret; f <= fret + 4; f++) {
    const p = OPEN[s] + f;
    if (set.includes(mod12(p)) && (!out.length || p > pitch(out[out.length - 1]))) out.push({ s, f });
  }
  return out;
}
const nearest = (all: Spot[], p: number, not = -1) => all.reduce((a, b) => (pitch(b) !== not && (pitch(a) === not || Math.abs(pitch(b) - p) < Math.abs(pitch(a) - p)) ? b : a));

interface Walk { p: number; dir: number }
/** One bar of steady notes in one hand position. Where the chord changes, the line steps to the nearest note of the new one and keeps going. */
function drill(kind: Drill, bar: number, all: Span[], beats: number, key: Key, wish: Wish, walk: Walk, end: boolean, r: Random): Note[] {
  const unit = [1, 0.5, 0.25][wish.busy - 1], fret = { low: 2, middle: 5, high: wish.acoustic ? 7 : 9 }[wish.where], pattern = pick(r, WALKS[kind]), out: Note[] = [];
  const from = bar * beats, stop = end ? Math.max(unit, beats - 2) : beats;
  let k = 0, was: Chord | null = null, target = 0;
  for (let i = 0; i * unit < stop - 1e-6; i++) {
    const when = from + i * unit, c = spanAt(all, when).chord, tones = ladder(chordTones(c).slice(0, 4), fret), scale = ladder(scaleFor(c, key), fret), changed = c !== was;
    const turn = (a: Spot[], by: number) => {
      const at = a.findIndex((x) => pitch(x) === walk.p);
      if (at < 0) return nearest(a, walk.p + walk.dir * 2, walk.p);
      let to = at + by * walk.dir;
      if (to < 0 || to >= a.length) { walk.dir *= -1; k = 0; to = at + Math.abs(by) * walk.dir; }
      return a[Math.max(0, Math.min(a.length - 1, to))];
    };
    let spot: Spot;
    if (kind === 'approach') {
      // A chord note, another, then the notes either side of the next one, which lands on the beat.
      const place = i % 4, next = spanAt(all, from + (Math.floor(i / 4) + 1) * 4 * unit).chord, ahead = ladder(chordTones(next).slice(0, 3), fret);
      if (place === 0) spot = nearest(tones, target || walk.p);
      else if (place === 1) spot = turn(tones, 1);
      else if (place === 2) { target = pitch(nearest(ahead, walk.p + walk.dir * 3, walk.p)); const over = ladder(scaleFor(next, key), fret).filter((x) => pitch(x) > target); spot = over[0] ?? turn(scale, -1); }
      else { const p = target - 1, s = [5, 4, 3, 2, 1, 0].filter((x) => p - OPEN[x] >= Math.max(0, fret - 1) && p - OPEN[x] <= fret + 5)[0] ?? 0; spot = { s, f: p - OPEN[s] }; }
    } else {
      const own = kind === 'scale' ? scale : tones;
      spot = changed ? nearest(tones, walk.p + walk.dir, walk.p) : turn(own, pattern[k++ % pattern.length]);
      if (changed) k = 0;
    }
    walk.p = pitch(spot);
    was = c;
    out.push({ at: when, d: unit, spots: [{ ...spot }] });
  }
  if (end && stop < beats) {
    const c = spanAt(all, from + stop).chord, spot = nearest(ladder(chordTones(c).slice(0, 2), fret), walk.p + walk.dir, walk.p);
    walk.p = pitch(spot);
    out.push({ at: from + stop, d: beats - stop, spots: [{ ...spot }] });
  }
  return out;
}

/* ---------- The line ---------- */

/** Which bars share an idea: say it, say it again over the next chord, move on, land. */
export const seedsFor = (n: number, r: Random) => { const out: number[] = []; while (out.length < n) { const [a, b, c] = [r(), r(), r()].map((x) => Math.floor(x * 1e9)); out.push(a, a, b, c); } return out.slice(0, n); };

export interface Song { bars: Chord[][]; key: Key; beats: number }

/** Writes every bar that isn't kept, or only the bars named. The others stay, and the new ones lead into them. */
export function write(song: Song, wish: Wish, was: Bar[], only?: number[]): Bar[] {
  const { beats, key } = song, all = spans(song.bars, beats), n = song.bars.length;
  const out: Bar[] = Array.from({ length: n }, (_, i) => ({ ...was[i] }));
  const fresh = (i: number) => (only ? only.includes(i) : !out[i].kept);
  const phrase = (i: number) => random(out[Math.floor(i / 4) * 4].seed ^ 0x5eed);
  const plan = (i: number) => {
    const r = random(out[i].seed), end = i % 4 === 3 || i === n - 1, talk = !wish.room || i % 2 === 1 || n === 1;
    const style = wish.style !== 'mix' ? wish.style : pick(phrase(i), MIXES)[only ? Math.floor(r() * 4) : end ? 3 : i % 4];
    const tune = style === 'melody', busy = style === 'voices' ? (Math.min(2, wish.busy) as 1 | 2) : wish.busy;
    if (tune) {
      const lands = end || (wish.room && r() < 0.5), rhythm = pick(r, lands ? LANDINGS[wish.busy] : TUNES[beats][wish.busy]);
      // The next phrase may start before its bar does.
      const lead = lands && i < n - 1 && !wish.room && r() < 0.6 ? pick(r, wish.busy === 1 ? [[beats - 1]] : [[beats - 1, beats - 0.5], [beats - 0.5]]) : [];
      return { r, end: lands, talk, style, rhythm: [...rhythm, ...lead], contour: CONTOURS[0], land: rhythm.length - 1 };
    }
    const bank = (end || wish.room ? ENDINGS : RHYTHMS)[beats][busy];
    return { r, end, talk, style, rhythm: pick(r, end || !wish.room ? bank : [...bank, ...RHYTHMS[beats][busy]]), contour: pick(r, CONTOURS), land: -1 };
  };
  const onsets: Onset[] = [];
  const walk: Walk = { p: WHERE[wish.where] - 12, dir: 1 };
  let ringAt = { low: 3, middle: 5, high: 8 }[wish.where];
  for (let i = 0; i < n; i++) {
    if (!fresh(i)) {
      for (const x of out[i].notes) onsets.push({ at: x.at, d: x.d, bar: i, style: 'melody', want: 0, strong: 0, last: false, span: spanAt(all, x.at), r: () => 0, shapes: [{ spots: x.spots, bend: x.bend, fixed: x }] });
      continue;
    }
    const p = plan(i);
    out[i].style = p.style;
    delete out[i].idea;
    out[i].notes = [];
    if (!p.talk) continue;
    if (isDrill(p.style)) {
      out[i].notes = drill(p.style, i, all, beats, key, wish, walk, p.end, p.r);
      continue;
    }
    if (p.style === 'open') {
      out[i].notes = ringing(i, all, beats, wish, key, ringAt, p.r);
      ringAt = out[i].notes[0]?.spots[0].f ?? ringAt;
      continue;
    }
    // Every chord change in the bar gets a note of its own.
    const times = [...new Set([...p.rhythm, ...all.filter((s) => s.at > i * beats && s.at < (i + 1) * beats && !p.end).map((s) => s.at - i * beats)])].sort((a, b) => a - b);
    times.forEach((t, j) => {
      const when = i * beats + t, till = (times[j + 1] ?? beats) - t, span = spanAt(all, when);
      const prev = j ? i * beats + times[j - 1] : -1, first = prev < span.at - 1e-6;
      onsets.push({
        at: when, d: till, bar: i, style: p.style, acoustic: wish.acoustic, span, next: spanAt(all, when + till), r: p.r, shapes: [],
        want: WHERE[wish.where] + p.contour(times.length > 1 ? j / (times.length - 1) : 0) * 5,
        strong: first ? 1 : t === 2 && beats === 4 ? 0.5 : 0, last: p.end && t === (p.land < 0 ? times[times.length - 1] : p.rhythm[p.land]),
      });
    });
  }
  if (!onsets.length) return out;
  compose(onsets, wish, key, phrase, wish.style === 'mix', (i, kind) => { out[i].idea = kind; }, out.map((b) => b.seed));
  /** What each string is still sounding, so a voice that waits can ring on instead of being struck again. */
  const held = new Map<number, Note>();
  const shapes = solve(onsets, key);
  onsets.forEach((o, i) => {
    const x = shapes[i];
    if (x.fixed) return;
    const before = i ? shapes[i - 1] : null, joined = !!before && Math.abs(onsets[i - 1].at + onsets[i - 1].d - o.at) < 0.01;
    const note: Note = { at: o.at, d: o.d, spots: x.spots };
    if (o.style === 'voices') {
      const first = !i || onsets[i - 1].bar !== o.bar || onsets[i - 1].style !== 'voices' || !joined;
      if (first) held.clear();
      const still = first ? [] : x.spots.filter((p) => { const h = held.get(p.s); return h && h.spots[0].f === p.f && Math.abs(h.at + h.d - o.at) < 0.01; });
      if (still.length === 1) {
        const h = held.get(still[0].s)!, go = x.spots.find((p) => p !== still[0])!, from = held.get(go.s);
        h.d += o.d; h.ring = true;
        const by = from && Math.abs(from.at + from.d - o.at) < 0.01 ? go.f - from.spots[0].f : 0, one: Note = { at: o.at, d: o.d, spots: [go], ring: true };
        if (by && Math.abs(by) <= 2 && o.r() < 0.45) one.how = by > 0 ? 'hammer' : 'pull';
        out[o.bar].notes.push(one);
        held.set(go.s, one);
        return;
      }
      const two = x.spots.map((p): Note => ({ at: o.at, d: o.d, spots: [p], ring: true }));
      held.clear();
      two.forEach((n) => { out[o.bar].notes.push(n); held.set(n.spots[0].s, n); });
      return;
    }
    if (x.bend && wish.acoustic) {
      // The same move without a bend: the lower note is hammered up into the chord while the upper one rings.
      const [low, ...held] = x.spots, half = Math.min(0.5, o.d / 2);
      out[o.bar].notes.push({ at: o.at, d: half, spots: [low] }, { at: o.at, d: o.d, spots: held, ring: true }, { at: o.at + half, d: o.d - half, spots: [{ s: low.s, f: low.f + x.bend }], how: 'hammer', ring: true });
      return;
    }
    if (x.bend) note.bend = x.bend;
    const by = before && joined && !before.bend && !x.bend && sameStrings(before, x) ? x.spots.map((p, k) => p.f - before.spots[k].f) : null;
    if (by?.every((v) => v !== 0 && Math.abs(v) <= 2 && Math.sign(v) === Math.sign(by[0]))) {
      if (o.tune !== undefined && x.spots.length === 1 && x.spots[0].f && before!.spots[0].f && o.r() < 0.15) note.how = 'slide';
      else if (before!.near || (x.spots.length > 1 && o.r() < 0.55)) note.how = 'slide';
      else if (x.spots.length === 1 && o.d <= 1 && o.r() < 0.5) note.how = by[0] > 0 ? 'hammer' : 'pull';
    }
    if (!note.how && !x.bend && !joined && o.strong && x.spots.every((p) => p.f > 3) && o.r() < 0.5) note.scoop = 2;
    // Some pairs are rolled, low note first, so both ring.
    if (x.spots.length === 2 && !x.bend && !note.how && o.d >= 1 && wish.busy > 1 && !note.scoop && o.r() < 0.4) {
      out[o.bar].notes.push({ ...note, spots: [x.spots[0]], ring: true }, { at: o.at + 0.5, d: o.d - 0.5, spots: [x.spots[1]], ring: true });
    } else out[o.bar].notes.push(note);
  });
  return out;
}

/* ---------- Changing it by hand ---------- */

/** The same pitches on whichever strings can hold them, staying as near as possible to where they were. */
function refret(n: Note, most: number, across = [0, 1, -1, 2, -2, 3, -3]): Note | null {
  for (const by of across) {
    const spots = n.spots.map((p) => ({ s: p.s + by, f: pitch(p) - (OPEN[p.s + by] ?? 99) }));
    if (spots.every((p) => p.f >= 0 && p.f <= most)) return { ...n, spots };
  }
  return null;
}
/** Two notes that should ring together, on one string. */
const clash = (all: Note[]) => all.some((a, i) => a.ring && all.some((b, j) => j > i && b.at < a.at + a.d - 0.01 && a.at < b.at + b.d - 0.01 && a.spots.some((p) => b.spots.some((q) => q.s === p.s))));
/** The whole line in another key: the same shapes, moved along the neck, and an octave down when they run out of frets. */
export function shifted(bars: Bar[], by: number, most = 19): Bar[] {
  const reach = (some: Bar[]) => { const f = some.flatMap((b) => b.notes.flatMap((x) => x.spots.map((p) => p.f + by))); return [Math.min(...f, 99), Math.max(...f, 0)]; };
  const [low, high] = reach(bars), all = high > most && low >= 12 ? -12 : low < 0 && high <= 7 ? 12 : 0;
  return bars.map((b) => {
    // A line that uses the whole neck can't move as one, so only the bars that run out change octave.
    const to = (octave: number) => {
      const moved = b.notes.map((x) => ({ ...x, spots: x.spots.map((p) => ({ s: p.s, f: p.f + by + octave })) }));
      // Notes that ring together go across together, or they would land on one string.
      for (const k of [0, 1, -1]) { const all = moved.map((x) => refret(x, most, [k])); if (all.every((x) => x)) return all; }
      return moved.map((x) => refret(x, most));
    };
    const [l, h] = reach([b]), order = all ? [all] : h > most && l >= 12 ? [-12, 0] : l < 0 && h <= 7 ? [12, 0] : [0, -12, 12];
    const whole = order.map(to).filter((x) => x.every((y) => y !== null)) as Note[][], notes = whole.find((x) => !clash(x)) ?? whole[0];
    // A tune wider than the neck in this key: only then does a single note change octave.
    return { ...b, notes: notes ?? b.notes.map((x) => ({ ...x, spots: x.spots.map((p) => { const f = p.f + by; return { s: p.s, f: f > most && f >= 12 ? f - 12 : f < 0 ? f + 12 : f }; }) })) };
  });
}
/** Up or down the scale. A pair moves together. */
export function nudge(x: Note, by: number, c: Chord, key: Key): Note {
  const scale = scaleFor(c, key), spots = x.spots.map((p) => at(p.s, step(pitch(p), by, scale)));
  return spots.every((p) => p.f >= 0 && p.f <= 19) ? { ...x, spots, how: undefined, scoop: undefined } : x;
}
/** The same notes on the next strings over. */
export function otherStrings(x: Note, by: number): Note {
  const spots = x.spots.map((p) => (OPEN[p.s + by] === undefined ? { s: -1, f: -1 } : at(p.s + by, pitch(p))));
  return spots.every((p) => p.f >= 0 && p.f <= 19) && !x.bend ? { ...x, spots, how: undefined, scoop: undefined } : x;
}

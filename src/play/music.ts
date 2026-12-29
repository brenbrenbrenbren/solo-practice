/** Chords, scales and the shape of a written line. */
import { chordName, noteName, parseChord, type Chord, type Key } from '../core/theory';

/** Low E to high e. */
export const OPEN = [40, 45, 50, 55, 59, 64];
export const mod12 = (n: number) => ((n % 12) + 12) % 12;

export interface Spot { s: number; f: number }
export interface Note {
  /** Beats from the start of the line, and how many it lasts. */
  at: number;
  d: number;
  spots: Spot[];
  /** How the hand gets here from the note before. */
  how?: 'slide' | 'hammer' | 'pull';
  /** Slides in from this many frets below, with nothing before it. */
  scoop?: number;
  /** The first spot is bent up by this many semitones while the others hold still. */
  bend?: number;
  ring?: boolean;
}
export interface Span { at: number; d: number; chord: Chord }

export const pitch = (p: Spot) => OPEN[p.s] + p.f;

/** The chord's own notes, as pitch classes: root, third, fifth, then whatever its name adds. */
export function chordTones(c: Chord): number[] {
  const q = c.quality, maj7 = /maj|M7|M9/.test(q), minor = /^m(?!aj)/.test(q), dim = /dim|°/.test(q), sus = /sus/.test(q);
  const out = [0, sus ? (/sus2/.test(q) ? 2 : 5) : minor || dim ? 3 : 4, dim || /b5|ø/.test(q) ? 6 : /aug|\+|#5/.test(q) ? 8 : 7];
  if (/ø/.test(q)) out[1] = 3;
  if (maj7) out.push(11); else if (/7|9|11|13/.test(q) && !/add/.test(q)) out.push(dim ? 9 : 10);
  if (/6/.test(q)) out.push(9);
  if (/9|add2/.test(q)) out.push(2);
  return out.map((n) => mod12(n + c.root));
}

/** The key's scale, bent just enough to hold the chord: E7 in C gets its G sharp, F minor its A flat. */
export function scaleFor(c: Chord, k: Key): number[] {
  const home = (k.minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]).map((n) => mod12(n + k.tonic));
  const tones = chordTones(c);
  for (const t of tones) {
    if (home.includes(t)) continue;
    // A lowered note (minor third, flat fifth or seventh) takes the place of the one above it, a raised one the one below.
    const from = [3, 6, 10].includes(mod12(t - c.root)) ? 1 : -1, free = (n: number) => home.includes(n) && !tones.includes(n);
    const out = [mod12(t + from), mod12(t - from)].find(free);
    if (out === undefined) home.push(t); else home[home.indexOf(out)] = t;
  }
  return [...new Set(home)].sort((a, b) => a - b);
}

const NUMBERS: Record<string, number> = { 1: 0, 2: 2, 3: 4, 4: 5, 5: 7, 6: 9, 7: 11 };

/** Reads "G D Em C", "G | D | Em C | D", or numbers such as "1 5 6m 4". Without bar lines each chord is a bar; a comma puts two in one. */
export function readChords(text: string, k: Key): { bars: Chord[][]; bad: string[] } {
  const bad: string[] = [], home = k.minor ? k.tonic + 3 : k.tonic;
  const one = (t: string): Chord | null => {
    const m = /^([b#♭♯]?)([1-7])(.*?)(?:\/([b#♭♯]?)([1-7]))?$/.exec(t);
    const deg = (a: string, n: string) => mod12(home + NUMBERS[n] + (a === '' ? 0 : /[b♭]/.test(a) ? -1 : 1));
    if (m) {
      const c = parseChord(`C${m[3]}`);
      return c && { ...c, root: deg(m[1], m[2]), bass: m[5] ? deg(m[4], m[5]) : null };
    }
    return parseChord(t[0].toUpperCase() + t.slice(1).replace(/\/([a-g])/, (_, x: string) => `/${x.toUpperCase()}`));
  };
  const cells = (/[|\n]/.test(text) ? text.split(/[|\n]/).map((c) => c.split(/[\s,]+/)) : text.replace(/\s*,\s*/g, ',').split(/\s+/).map((c) => c.split(',')))
    .map((c) => c.filter((t) => t && !/^[-–—]+$/.test(t))).filter((c) => c.length);
  const bars = cells.map((cell) => cell.flatMap((t) => { const c = one(t); if (!c) bad.push(t); return c ?? []; })).filter((b) => b.length);
  return { bars, bad };
}

export const writeChords = (bars: Chord[][], k: Key) => bars.map((b) => b.map((c) => chordName(c, k)).join(',')).join(' ');

/** The key a set of chords most likely sits in. */
export function guessKey(bars: Chord[][]): Key {
  let best: Key = { tonic: 7, minor: false }, top = -1e9;
  const all = bars.flat();
  for (let tonic = 0; tonic < 12; tonic++) for (const minor of [false, true]) {
    const scale = (minor ? [0, 2, 3, 5, 7, 8, 10, 11] : [0, 2, 4, 5, 7, 9, 11]).map((n) => mod12(n + tonic));
    let s = 0;
    all.forEach((c, i) => {
      const isMinor = /^m(?!aj)/.test(c.quality), tones = chordTones(c).slice(0, 3);
      s += tones.filter((t) => scale.includes(t)).length - 3;
      if (c.root === tonic && isMinor === minor) s += i === 0 ? 1.6 : i === all.length - 1 ? 1 : 0.5;
    });
    if (minor) s -= 0.3;
    if (s > top) { top = s; best = { tonic, minor }; }
  }
  return best;
}

/** When each chord sounds, in beats. */
export function spans(bars: Chord[][], beats: number): Span[] {
  return bars.flatMap((b, i) => b.map((chord, j) => {
    const cut = (n: number) => Math.round((n / b.length) * beats);
    return { at: i * beats + cut(j), d: cut(j + 1) - cut(j), chord };
  })).filter((s) => s.d > 0);
}

export const spanAt = (all: Span[], at: number) => { let i = all.length - 1; while (i > 0 && all[i].at > at + 1e-6) i--; return all[i]; };

const ROLE = ['root', 'flat 9', '9', 'minor 3rd', '3rd', '4th', 'flat 5', '5th', 'sharp 5', '6th', '7th', 'major 7th'];
/** What a note is against the chord under it, for the note panel. */
export const role = (p: number, c: Chord) => ROLE[mod12(p - c.root)];
export { noteName };

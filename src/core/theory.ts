/** Keys, chord symbols, transposition and Nashville numbers. */

const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
/** Major keys that are normally written with flats. */
const FLAT_MAJORS = new Set([1, 3, 5, 8, 10]);
const DEGREES = ['1', 'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7'];

export interface Key {
  tonic: number;
  minor: boolean;
}

export interface Chord {
  root: number;
  quality: string;
  bass: number | null;
  /** How long it lasts next to the others in its bar, when they aren't all equal. */
  long?: number;
}

/** 'sixth' counts from the relative major (home chord is 6m); 'one' calls the minor home chord 1m. */
export type MinorStyle = 'sixth' | 'one';

const mod12 = (n: number) => ((n % 12) + 12) % 12;

export function parseNote(s: string): number | null {
  const m = /^([A-Ga-g])([#b♯♭]?)$/.exec(s.trim());
  if (!m) return null;
  const accidental = m[2] === '#' || m[2] === '♯' ? 1 : m[2] ? -1 : 0;
  return mod12(LETTER[m[1].toUpperCase()] + accidental);
}

export function parseKey(s: string): Key | null {
  const m = /^([A-G][#b]?)\s*(m|min|minor)?$/.exec(s.trim());
  if (!m) return null;
  return { tonic: parseNote(m[1])!, minor: !!m[2] };
}

const usesFlats = (k: Key) => (k.minor && k.tonic === 3) || FLAT_MAJORS.has(mod12(k.minor ? k.tonic + 3 : k.tonic));

export const noteName = (pc: number, k: Key) => (usesFlats(k) ? FLATS : SHARPS)[mod12(pc)];
export const keyName = (k: Key) => noteName(k.tonic, k) + (k.minor ? 'm' : '');
export const transposeKey = (k: Key, n: number): Key => ({ ...k, tonic: mod12(k.tonic + n) });

export function parseChord(s: string): Chord | null {
  const m = /^([A-G][#b♯♭]?)([^/\s]*)(?:\/([A-G][#b♯♭]?))?$/.exec(s.trim());
  if (!m) return null;
  if (!/^(m|min|maj|M|dim|aug|sus|add|no|[-+°ø#b()\d])*$/.test(m[2])) return null;
  return {
    root: parseNote(m[1])!,
    quality: m[2].replace(/^(min|-)/, 'm'),
    bass: m[3] ? parseNote(m[3]) : null,
  };
}

export const transposeChord = (c: Chord, n: number): Chord => ({
  ...c,
  root: mod12(c.root + n),
  bass: c.bass === null ? null : mod12(c.bass + n),
});

export const chordName = (c: Chord, k: Key) =>
  noteName(c.root, k) + c.quality + (c.bass === null ? '' : '/' + noteName(c.bass, k));

export function nashville(c: Chord, k: Key, style: MinorStyle = 'sixth'): string {
  const home = k.minor && style === 'sixth' ? k.tonic + 3 : k.tonic;
  const degree = (pc: number) => DEGREES[mod12(pc - home)];
  return degree(c.root) + c.quality + (c.bass === null ? '' : '/' + degree(c.bass));
}

/** "Bm | G A | D" becomes one list of chords per bar. "G:3 A:1" gives G three beats and A one. Unreadable symbols are returned by name. */
export function parseChart(text: string): { bars: Chord[][]; bad: string[] } {
  const bad: string[] = [];
  const cells = text.trim().replace(/^\||\|$/g, '').split(/[|\n]/);
  const bars = text.trim()
    ? cells.map((cell) =>
        cell.trim().split(/\s+/).filter(Boolean).flatMap((t) => {
          const [, name, long] = /^(.*?)(?::(\d+(?:\.\d+)?))?$/.exec(t)!, c = parseChord(name);
          if (c && long) c.long = +long;
          if (!c) bad.push(t);
          return c ? [c] : [];
        }),
      )
    : [];
  return { bars, bad };
}

/** Where each chord of a bar comes in, from 0 to 1. */
export function chordStarts(bar: Chord[]): number[] {
  const total = bar.reduce((s, c) => s + (c.long || 1), 0);
  let at = 0;
  return bar.map((c) => { const from = at / total; at += c.long || 1; return from; });
}

/** Two contrasting keys to prove a lick in: up a fourth and down a whole step. */
export const DEFAULT_KEYS = [5, -2];

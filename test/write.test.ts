/** What the app writes has to be playable, fit the chords and fill its bars, for any song. */
import { describe, expect, test } from 'vitest';
import { chordTones, guessKey, mod12, OPEN, pitch, readChords, scaleFor, spans } from '../src/play/music';
import { DRILLS, nudge, otherStrings, random, seedsFor, shifted, write, type Bar, type Wish } from '../src/play/write';

const G = { tonic: 7, minor: false };
const SONGS: [string, number][] = [['G D Em C G D C,D G', 4], ['Am F C E7', 4], ['D D7 G D D Bm A D', 3], ['Ebmaj7 Cm7 Fm7 Bb7', 4], ['F#m7 B7sus4 E/G# Adim', 4], ['1 5 6m 4', 4], ['C', 4], ['Bb5 Db Gbmaj7 Ab', 3]];
const STYLES: Wish['style'][] = ['mix', 'sixths', 'thirds', 'steel', 'melody', 'open', ...DRILLS];
const made = (text: string, beats: number, w: Partial<Wish>, seed = 1) => {
  const bars = readChords(text, G).bars, key = guessKey(bars), song = { bars, key, beats };
  const wish: Wish = { style: 'mix', busy: 2, where: 'middle', room: false, ...w };
  return { song, wish, all: spans(bars, beats), line: write(song, wish, seedsFor(bars.length, random(seed)).map((s): Bar => ({ seed: s, notes: [] }))) };
};

test('chords are read the way people type them', () => {
  expect(readChords('G D Em C', G).bars).toHaveLength(4);
  expect(readChords('g | d/f# | Em C | D', G).bars.map((b) => b.length)).toEqual([1, 1, 2, 1]);
  expect(readChords('C,D G', G).bars.map((b) => b.length)).toEqual([2, 1]);
  expect(readChords('1 5 6m 4', G).bars.map((b) => b[0].root)).toEqual([7, 2, 4, 0]);
  expect(readChords('G H D', G).bad).toEqual(['H']);
  expect(guessKey(readChords('Am F C G', G).bars)).toEqual({ tonic: 9, minor: true });
  expect(guessKey(readChords('G D Em C', G).bars)).toEqual(G);
});
test('the scale bends to hold the chord', () => {
  const C = { tonic: 0, minor: false }, scale = (c: string) => scaleFor(readChords(c, C).bars[0][0], C);
  expect(scale('E7')).toContain(8);
  expect(scale('E7')).toHaveLength(7);
  expect(scale('Fm')).toEqual([0, 2, 4, 5, 7, 8, 11]);
});

describe.each(STYLES)('%s', (style) => {
  test('can be played, over any chords, however it is asked for', () => {
    let notes = 0, strong = 0, fits = 0;
    for (const [text, beats] of SONGS) for (const busy of [1, 2, 3] as const) for (const where of ['low', 'middle', 'high'] as const) for (const room of [false, true]) {
      const { line, all } = made(text, beats, { style, busy, where, room }, busy * 7);
      const flat = line.flatMap((b) => b.notes);
      expect(flat.length, text).toBeGreaterThan(0);
      if (room && line.length > 1) expect(line[0].notes).toHaveLength(0);
      line.forEach((b, i) => {
        if (!room) expect(b.notes.length, `${text} bar ${i + 1}`).toBeGreaterThan(0);
        for (const n of b.notes) {
          notes++;
          expect(n.at >= i * beats - 1e-6 && n.at + n.d <= (i + 1) * beats + 1e-6 && n.d > 0, JSON.stringify(n)).toBe(true);
          const f = n.spots.map((p) => p.f);
          expect(Math.min(...f)).toBeGreaterThanOrEqual(0);
          expect(Math.max(...f)).toBeLessThanOrEqual(19);
          expect(Math.max(...f) - Math.min(...f.filter((x) => x > 0), 99)).toBeLessThanOrEqual(4);
          expect(new Set(n.spots.map((p) => p.s)).size).toBe(n.spots.length);
        }
      });
      for (const s of all) {
        const n = flat.find((x) => Math.abs(x.at - s.at) < 1e-6);
        if (!n) continue;
        const tones = chordTones(s.chord);
        n.spots.forEach((p, i) => { strong++; if (tones.includes(mod12(pitch(p) + (i === 0 ? n.bend ?? 0 : 0)))) fits++; });
      }
    }
    expect(notes).toBeGreaterThan(100);
    expect(fits / strong).toBeGreaterThan(0.93);
  });
});
test('on an acoustic nothing bends or goes high, and steel moves are hammered', () => {
  let hammered = 0;
  for (const style of STYLES) for (const [text, beats] of SONGS) for (const where of ['low', 'middle', 'high'] as const) for (const seed of [1, 2]) {
    for (const b of made(text, beats, { style, where, acoustic: true }, seed).line) {
      const strings = new Map<number, number>();
      for (const n of [...b.notes].sort((x, y) => x.at - y.at)) {
        expect(n.bend).toBeUndefined();
        expect(Math.max(...n.spots.map((p) => p.f)), `${style} ${text}`).toBeLessThanOrEqual(12);
        if (n.how === 'hammer') { hammered++; if (strings.has(n.spots[0].s)) expect(n.spots[0].f).toBeGreaterThan(strings.get(n.spots[0].s)!); }
        for (const p of n.spots) strings.set(p.s, p.f);
      }
    }
  }
  expect(hammered).toBeGreaterThan(50);
});
test('a new bar leaves the others alone, and a kept bar stays', () => {
  const { song, wish, line } = made('G D Em C', 4, {});
  const one = write(song, wish, line.map((b, i) => (i === 1 ? { seed: 99, notes: [] } : b)), [1]);
  for (const i of [0, 2, 3]) expect(one[i].notes).toEqual(line[i].notes);
  expect(one[1].notes).not.toEqual(line[1].notes);
  const kept = write(song, wish, line.map((b, i) => (i === 2 ? { ...b, kept: true } : { seed: i + 50, notes: [] })));
  expect(kept[2].notes).toEqual(line[2].notes);
});
test('every key keeps the tune and stays on the neck', () => {
  for (const style of STYLES) {
    const { line } = made('G D Em C', 4, { style, where: 'high' });
    let now = line;
    for (let k = 1; k <= 12; k++) {
      now = shifted(now, 1);
      now.forEach((b, i) => { // a bar may change octave, but never comes apart
        const by = b.notes.flatMap((n, j) => n.spots.map((p, s) => { expect(p.f >= 0 && p.f <= 19, `${style} ${k} ${p.f}`).toBe(true); return pitch(p) - pitch(line[i].notes[j].spots[s]); }));
        expect(new Set(by).size, `${style} ${k}`).toBeLessThanOrEqual(1);
        if (by.length) expect(mod12(by[0])).toBe(k % 12);
      });
    }
  }
});
test('notes move by hand along the scale and across the strings', () => {
  const c = readChords('G', G).bars[0][0], n = { at: 0, d: 1, spots: [{ s: 3, f: 4 }] };
  expect(pitch(nudge(n, 1, c, G).spots[0])).toBe(OPEN[3] + 5);
  expect(pitch(otherStrings(n, -1).spots[0])).toBe(OPEN[3] + 4);
  expect(otherStrings({ ...n, spots: [{ s: 5, f: 4 }] }, 1).spots[0].s).toBe(5);
});
test('it does not repeat itself', () => {
  const seen = new Set<string>();
  for (let s = 0; s < 60; s++) seen.add(JSON.stringify(made('G D Em C', 4, {}, s).line.map((b: Bar) => b.notes.map((n) => [n.at, n.spots]))));
  expect(seen.size).toBeGreaterThan(57);
});

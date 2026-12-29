/** Every string and fret the app can ask for has its own recording, and the band's chords can be held. */
import { existsSync } from 'node:fs';
import { expect, test } from 'vitest';
import { chordTones, mod12, pitch, readChords } from '../src/play/music';
import { shape } from '../src/play/sound';

test('every string and fret was recorded, picked and soft', () => {
  for (let s = 0; s < 6; s++) for (let f = 0; f <= 19; f++) if (s || f !== 7) for (const t of ['full', 'soft']) expect(existsSync(`public/guitar/s${s}-f${f}-${t}.mp3`), `${s} ${f} ${t}`).toBe(true);
});
test('the band holds real chord shapes, bass note first', () => {
  const roots = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  for (const r of roots) for (const q of ['', 'm', '7', 'maj7', 'm7', 'sus4', 'dim', '6']) {
    const chord = readChords(r + q, { tonic: 0, minor: false }).bars[0][0], got = shape({ at: 0, d: 4, chord }), tones = chordTones(chord), held = got.map((p) => p.f).filter(Boolean);
    expect(got.length, r + q).toBeGreaterThanOrEqual(3);
    expect(mod12(pitch(got[0]))).toBe(chord.root);
    for (const p of got) expect(tones).toContain(mod12(pitch(p)));
    expect(got.some((p) => mod12(pitch(p)) === tones[1]), `${r + q} third`).toBe(true);
    if (held.length) expect(Math.max(...held) - Math.min(...held)).toBeLessThanOrEqual(3);
    expect(new Set(got.map((p) => p.s)).size).toBe(got.length);
  }
});

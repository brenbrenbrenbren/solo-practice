/** Checks every lick in licks/ against docs/adding-a-lick.md, and that public/packs was built from it. */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import * as at from '@coderline/alphatab';
import { describe, expect, test } from 'vitest';

const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const deck: string[] = read('licks/deck.json');
const packs = read('public/packs/packs.json');
const SKILLS = ['sixths', 'thirds', 'double-stops', 'voicings', 'changes', 'leaps', 'chromatic', 'position', 'arpeggio', 'bends', 'speed', 'space', 'melody'];

test('deck.json lists every lick once, and each has been built', () => {
  expect([...deck].sort()).toEqual(readdirSync('licks', { withFileTypes: true }).filter((f) => f.isDirectory()).map((f) => f.name).sort());
  expect(packs.map((p: { id: string }) => p.id)).toEqual(deck);
});

describe.each(deck)('%s', (id) => {
  const l = read(`licks/${id}/lick.json`), pack = packs.find((p: { id: string }) => p.id === id);
  test('says everything the app and the credits need', () => {
    expect(id).toMatch(/^[a-z0-9-]+$/);
    expect(l.id).toBe(id);
    for (const k of ['title', 'by', 'player', 'source', 'licence', 'teaches', 'credit', 'tab_status']) expect(l[k], k).toMatch(/\S/);
    expect(SKILLS).toContain(l.skill);
    expect(l.key).toMatch(/^[A-G][#b]?m?$/);
    expect(existsSync(`licks/${id}/lead.wav`)).toBe(true);
  });
  test('its bars, chords and notes fit together', () => {
    expect(l.chords).toHaveLength(l.bar_starts.length);
    const edges = [...l.bar_starts, l.length_seconds];
    edges.slice(1).forEach((t, i) => expect(t).toBeGreaterThan(edges[i]));
    for (const bar of l.chords) expect(bar.split(' ').reduce((n: number, c: string) => n + Number(c.split(':')[1]), 0)).toBeCloseTo(l.beats_per_bar);
    for (const [start, length, string, fret, bend] of l.notes) {
      expect(start).toBeGreaterThanOrEqual(0);
      expect(start).toBeLessThan(l.length_seconds);
      expect(length).toBeGreaterThan(0);
      expect(string >= 0 && string <= 5 && fret >= 0 && fret <= 22 && bend >= 0 && bend <= 3).toBe(true);
    }
  });
  test('was built from these words, with sound and tab in every key', () => {
    expect([pack.title, pack.tip, pack.skill]).toEqual([l.title, l.teaches, l.skill]);
    for (const k of [0, ...pack.shifts]) {
      for (const slow of ['', 'slow-']) expect(existsSync(`public/packs/${id}/${slow}${k ? `key${k}-` : ''}lead.mp3`), `${slow}${k}`).toBe(true);
      const importer = new at.importer.AlphaTexImporter();
      importer.initFromString(k ? pack.phrases[0].keys[k] : pack.phrases[0].tex, new at.Settings());
      expect(importer.readScore().masterBars).toHaveLength(pack.bars);
    }
  });
});

import { expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import * as at from '@coderline/alphatab';
import { appeal, barsIn, barStarts, chartOf, cliches, features, generate, learn, lengthOf, recipeId, recipeNotes, skills, title, toTex, type Pack, type Recipe, type Weights } from '../src/core/generate';

const packs: Pack[] = JSON.parse(readFileSync('public/packs/packs.json', 'utf8'));
const seeded = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const of = (r: { pack: string }) => packs.find((p) => p.id === r.pack)!;
const deal = (n: number, taste: Weights, seed: number, only?: string[]) => {
  const random = seeded(seed), seen = new Set<string>(), recent: string[] = [], out: Recipe[] = [];
  while (out.length < n) {
    const r = generate(packs, taste, seen, { random, recent, only })!;
    seen.add(recipeId(r));
    recent.push(`skill:${skills(r, of(r))[0].skill}`);
    out.push(r);
  }
  return out;
};
const share = (rs: Recipe[], f: string) => rs.filter((r) => features(r, of(r)).includes(f)).length / rs.length;
const first = deal(packs.length, {}, 5);

test('licks follow their chords and do not repeat', () => {
  expect(new Set(first.map(recipeId)).size).toBe(first.length);
  for (const r of first) {
    const pack = of(r);
    expect(title(r, pack)).not.toMatch(/undefined|NaN/);
    expect(skills(r, pack)[0].tip).not.toMatch(/undefined|NaN|Infinity/);
    expect(barStarts(r, pack)).toHaveLength(barsIn(r));
    if (pack.kind) continue;
    let b = r.from;
    for (const p of r.parts) for (let k = 0; k < p.bars; k++, b++) expect(pack.chart[p.bar + k]).toBe(pack.chart[b]);
    expect(chartOf(r, pack).split(' | ')).toHaveLength(barsIn(r));
  }
  for (const r of first) console.log(title(r, of(r)), '|', of(r).name, r.voice, lengthOf(r, of(r)), cliches(r, of(r)), '|', skills(r, of(r))[0].tip);
});
test('every lick is on the one guitar, written down with a skill to learn, and can be played at any speed and key it needs', () => {
  for (const p of packs) {
    expect(p.voice).toBe('electric');
    expect(p.title && p.tip && p.skill && p.slow).toBeTruthy();
    expect(p.shifts!.length).toBeGreaterThanOrEqual(4);
    for (const k of p.shifts!) expect(p.phrases![0].keys![k], `${p.id} ${k}`).toBeTruthy();
    expect(p.chart.length).toBe(p.bars);
  }
  expect(new Set(packs.map((p) => p.skill)).size).toBeGreaterThan(2);
});
test('a stock blues run is spotted, and a line with colour is not', () => {
  const pack = { id: 'x', name: 'x', tempo: 90, key: 'A', bars: 4, chart: ['A', 'A', 'A', 'A'], backings: 1 } as unknown as Pack;
  const lick = (frets: [number, number, number?][]) => {
    const cells = [0, 1, 2, 3].map((b) => frets.map(([s, f, bend], i) => [i * 2, s, f, 2, bend ?? 0, 0]));
    return cliches({ pack: 'x', voice: 'electric', backing: 0, from: 0, parts: [{ player: 0, bar: 0, bars: 4 }] }, { ...pack, players: [{ cuts: [], cells }] } as unknown as Pack);
  };
  expect(lick([[5, 8], [5, 5], [4, 8], [4, 5], [3, 7], [3, 5], [2, 7]])).toBeGreaterThanOrEqual(2);
  expect(lick([[5, 9], [3, 6], [4, 7], [5, 12], [2, 9], [3, 11], [4, 10]])).toBeLessThan(2);
});
test('every tab reads back complete', () => {
  const all: Recipe[] = [...first.filter((r) => !of(r).kind), ...packs.filter((p) => p.kind).flatMap((p) => p.phrases!.map((x): Recipe =>
    ({ pack: p.id, voice: p.voice!, backing: 0, from: x.from, parts: [{ player: 0, bar: x.from, bars: x.bars }] })))];
  let read = 0;
  const uneven: string[] = [];
  for (const r of all) {
    const pack = of(r), tex = toTex(r, pack);
    if (!tex) continue;
    const imp = new at.importer.AlphaTexImporter();
    imp.initFromString(tex, new at.Settings());
    let score;
    try { score = imp.readScore(); } catch (e) { throw new Error(`${recipeId(r)}: ${(e as Error).message}\n${tex.slice(0, 400)}`); }
    expect(score.masterBars.length, recipeId(r)).toBe(barsIn(r));
    const played = score.tracks[0].staves[0].bars.flatMap((b) => b.voices.flatMap((v) => v.beats.flatMap((x) => x.notes.filter((n) => !n.isTieDestination))));
    if (pack.kind) {
      expect(played.length, recipeId(r)).toBeGreaterThanOrEqual(recipeNotes(r, pack).flat().length * 0.97);
      score.tracks[0].staves[0].bars.forEach((b, i) => {
        const long = b.voices[0].beats.reduce((s, x) => s + x.playbackDuration, 0), want = score.masterBars[i].calculateDuration();
        if (Math.abs(long - want) >= 8) uneven.push(`${r.pack} bar ${r.from + i + 1}: ${long}/${want}`);
      });
    } else for (const b of score.tracks[0].staves[0].bars) expect(b.voices[0].beats.reduce((s, x) => s + x.playbackDuration, 0)).toBe(3840);
    read++;
  }
  expect(read).toBe(packs.length);
  expect([...new Set(uneven)]).toEqual([]);
});
test('swipes and quick picks steer what comes next', () => {
  const [liked, passed] = [...new Set(packs.map((p) => `skill:${p.skill}`))];
  let w: Weights = {};
  for (const r of deal(packs.length, {}, 3)) { const f = features(r, of(r)); w = learn(w, f, f.includes(liked)); }
  expect(appeal([liked], w)).toBeGreaterThan(appeal([passed], w));
  for (const f of ['bends', 'minor', liked]) expect(share(deal(1, {}, 4, [f]), f)).toBe(1);
});

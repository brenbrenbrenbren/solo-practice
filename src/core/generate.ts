/**
 * Finds the next lick to show. Some are built from real performances: phrases recorded over the same
 * chords at the same tempo, cut where the playing is quietest and joined. Others are passages of a
 * recording, kept as they were played.
 */
import { parseChord, parseKey } from './theory';

/** [sixteenth in the bar, string from low E = 0, fret, length in sixteenths, bend in semitones, released] */
export type PackNote = [number, number, number, number, number, number];

export interface Phrase {
  from: number;
  bars: number;
  /** Octaves the tab was moved to fit a guitar. */
  octave: number;
  /** Empty when there is no tab and the passage is learned by ear. */
  tex: string;
  /** The tab for each other key, by semitones, fingered to suit it. */
  keys?: Record<string, string>;
  cells: PackNote[][];
}

export interface Pack {
  id: string;
  name: string;
  tempo: number;
  key: string;
  bars: number;
  chart: string[];
  /** The same chords with how many beats each one lasts. */
  timed?: string[];
  backings: number;
  swing?: boolean;
  /** cuts: [seconds from the bar line, strings still ringing there], one more than there are bars.
   *  fresh: how unusual each bar's melody is next to 180 other solos, in bits. About 2.9 is ordinary. */
  players: { cuts: [number, number][]; cells: PackNote[][]; fresh?: number[] }[];
  /** A recording has fixed phrases and its own bar lines, in seconds. */
  kind?: 'recording';
  voice?: Voice;
  lines?: number[];
  /** The tab was worked out from the sound, so some notes will be wrong. */
  draft?: boolean;
  /** Who played it, on what terms, and where it came from. */
  credit?: string;
  phrases?: Phrase[];
  /** Said by whoever wrote the lick down, in place of what can be worked out from its notes. */
  title?: string;
  tip?: string;
  skill?: Skill;
  /** Played again at this speed, and moved by these semitones, so neither has to be stretched. */
  slow?: number;
  shifts?: number[];
  source?: string;
}

export type Voice = 'electric' | 'acoustic' | 'violin' | 'guitar';

export interface Recipe {
  pack: string;
  voice: Voice;
  backing: number;
  from: number;
  /** Which player's bars fill the lick, in order. */
  parts: { player: number; bar: number; bars: number }[];
}

export type Weights = Record<string, number>;

export const OPEN = [40, 45, 50, 55, 59, 64];

export const recipeId = (r: Recipe) =>
  [r.pack, r.voice[0], r.backing, r.from, ...r.parts.map((p) => `${p.player}.${p.bar}.${p.bars}`)].join('-');

export const barsIn = (r: Recipe) => r.parts.reduce((s, p) => s + p.bars, 0);

export const phraseOf = (r: Recipe, pack: Pack) => pack.phrases?.find((p) => p.from === r.from && p.bars === barsIn(r));

export function recipeNotes(r: Recipe, pack: Pack): PackNote[][] {
  if (pack.kind) return phraseOf(r, pack)?.cells ?? [];
  return r.parts.flatMap((p) => pack.players[p.player].cells.slice(p.bar, p.bar + p.bars));
}

export const lickLength = (r: Recipe, pack: Pack) =>
  pack.lines ? pack.lines[r.from + barsIn(r)] - pack.lines[r.from] : (barsIn(r) * 240) / pack.tempo;

/** Where each bar starts, as a fraction of the lick. */
export function barStarts(r: Recipe, pack: Pack): number[] {
  const n = barsIn(r), long = lickLength(r, pack);
  return Array.from({ length: n }, (_, i) => (pack.lines ? (pack.lines[r.from + i] - pack.lines[r.from]) / long : i / n));
}

const chordTones = (symbol: string): Set<number> => {
  const c = parseChord(symbol.split(' ')[0]);
  if (!c) return new Set();
  const minor = /^m(?!aj)/.test(c.quality);
  const steps = [0, minor ? 3 : 4, c.quality.includes('b5') ? 6 : 7];
  if (c.quality.includes('7')) steps.push(c.quality.includes('maj') ? 11 : 10);
  return new Set(steps.map((s) => (c.root + s) % 12));
};

const pitch = (n: PackNote) => OPEN[n[1]] + n[2] + n[4];

/** Everything that sounds together, low to high, in order. */
interface Moment { at: number; bar: number; notes: PackNote[]; top: number }
function moments(bars: PackNote[][]): Moment[] {
  return bars.flatMap((bar, i) => {
    const by = new Map<number, PackNote[]>();
    for (const n of bar) by.set(n[0], [...(by.get(n[0]) ?? []), n]);
    return [...by].sort((a, b) => a[0] - b[0]).map(([at, notes]) => {
      notes.sort((a, b) => pitch(a) - pitch(b));
      return { at: i * 16 + at, bar: i, notes, top: pitch(notes[notes.length - 1]) };
    });
  });
}

export function describe(r: Recipe, pack: Pack) {
  const bars = recipeNotes(r, pack), all = bars.flat(), slots = moments(bars), pitches = all.map(pitch);
  return {
    moments: slots.length,
    notes: all.length,
    bends: all.filter((n) => n[4]).length,
    doubles: slots.filter((m) => m.notes.length > 1).length,
    middle: pitches.reduce((a, b) => a + b, 0) / Math.max(1, pitches.length),
  };
}

/* ---------- What a lick teaches ---------- */

export type Skill = 'sixths' | 'thirds' | 'double-stops' | 'voicings' | 'changes' | 'leaps' | 'chromatic' | 'position' | 'arpeggio' | 'bends' | 'speed' | 'space' | 'melody' | 'ear';

export const SKILLS: Record<Skill, string> = {
  sixths: 'Sixths', thirds: 'Thirds', 'double-stops': 'Double stops', voicings: 'Chord voicings', changes: 'Following the chords', leaps: 'Wide leaps',
  chromatic: 'Notes in between', position: 'Moving up the neck', arpeggio: 'Broken chords', bends: 'Singing bends', speed: 'Fast lines', space: 'Leaving space',
  melody: 'Melody', ear: 'By ear',
};

const STRING = ['low E', 'A', 'D', 'G', 'B', 'high E'];
const spot = (n: PackNote) => (n[2] ? `fret ${n[2]} on the ${STRING[n[1]]} string` : `the open ${STRING[n[1]]} string`);
const gap = (m: Moment) => (m.notes.length === 2 ? pitch(m.notes[1]) - pitch(m.notes[0]) : 0);

/** The skills a lick trains, strongest first, each with a tip about its own notes. */
export function skills(r: Recipe, pack: Pack): { skill: Skill; strength: number; tip: string }[] {
  const phrase = phraseOf(r, pack);
  if (pack.kind && !phrase?.tex) {
    return [{ skill: 'ear', strength: 1, tip: 'No tab for this one. Loop it slowly, sing it back, then find it on the strings.' }];
  }
  const m = moments(recipeNotes(r, pack)), out: { skill: Skill; strength: number; tip: string }[] = [];
  const add = (skill: Skill, strength: number, tip: string) => out.push({ skill, strength, tip });
  const size = Math.max(1, barsIn(r) / 4), seconds = lickLength(r, pack);
  const pairs = (sizes: number[]) => m.filter((x) => sizes.includes(gap(x)));
  const pair = (x: Moment) => `${spot(x.notes[0])} with ${spot(x.notes[1])}`;
  const sixths = pairs([8, 9]), thirds = pairs([3, 4]), others = m.filter((x) => x.notes.length === 2 && ![3, 4, 8, 9].includes(gap(x)));
  if (sixths.length) add('sixths', sixths.length / 2 / size, `Bar ${sixths[0].bar + 1}: ${pair(sixths[0])} makes a sixth. Skip the string between, and let both notes ring as one voice.`);
  if (thirds.length) add('thirds', thirds.length / 3 / size, `Bar ${thirds[0].bar + 1}: ${pair(thirds[0])} makes a third. Move the pair as one shape and keep both notes equally loud.`);
  if (others.length) add('double-stops', others.length / 4 / size, `Bar ${others[0].bar + 1}: hold ${pair(others[0])}. Pluck both together and balance them by touch.`);
  const chords = m.filter((x) => x.notes.length >= 3);
  if (chords.length) add('voicings', chords.length / 4 / size, `Bar ${chords[0].bar + 1}: a ${chords[0].notes.length}-note shape around fret ${Math.max(...chords[0].notes.map((n) => n[2]))}. Bring out its top note so the chords carry a tune.`);

  const jumps = m.slice(1).map((x, i) => ({ x, by: x.top - m[i].top })).filter((j) => Math.abs(j.by) >= 8 && Math.abs(j.by) <= 16); // Wider means the bass and the tune take turns.
  if (jumps.length) add('leaps', jumps.length / 3 / size, `Bar ${jumps[0].x.bar + 1}: a jump of ${Math.abs(jumps[0].by)} semitones ${jumps[0].by > 0 ? 'up' : 'down'} to ${spot(jumps[0].x.notes.at(-1)!)}. Look at the target before you move.`);

  const between = m.slice(2).filter((x, i) => {
    const a = x.top - m[i + 1].top, b = m[i + 1].top - m[i].top;
    return Math.abs(a) === 1 && a === b;
  });
  if (between.length) add('chromatic', between.length / 2 / size, `Bar ${between[0].bar + 1}: three notes a half step apart lead into ${spot(between[0].notes.at(-1)!)}. The last one is the point, so lean on it.`);

  const frets = m.flatMap((x) => x.notes.filter((n) => n[2]).map((n) => n[2])), range = Math.max(0, ...frets) - Math.min(99, ...frets);
  if (range >= 8) add('position', range / 10, `It travels from fret ${Math.min(...frets)} to fret ${Math.max(...frets)}. Plan the shifts first, then add the notes around them.`);

  if (pack.chart.length) {
    const thirdsHit = m.filter((x) => {
      const c = parseChord(pack.chart[r.from + x.bar]?.split(' ')[0] ?? '');
      return c && x.at % 8 === 0 && x.top % 12 === (c.root + (/^m(?!aj)/.test(c.quality) ? 3 : 4)) % 12;
    });
    const where = new Set(thirdsHit.map((x) => x.bar));
    if (where.size) add('changes', where.size / 2.2 / size, `Bar ${thirdsHit[0].bar + 1} lands on the third of ${pack.chart[r.from + thirdsHit[0].bar].split(' ')[0]}. That one note tells the listener the chord has changed.`);
  }

  let climb = 0, best = 0, where = 0;
  m.slice(1).forEach((x, i) => {
    const by = x.top - m[i].top, was = i ? m[i].top - m[i - 1].top : by;
    climb = Math.abs(by) >= 3 && Math.abs(by) <= 5 ? (Math.sign(by) === Math.sign(was) && climb ? climb + 1 : 1) : 0;
    if (climb > best) [best, where] = [climb, x.bar];
  });
  if (best >= 2) add('arpeggio', best / 3, `Bar ${where + 1}: the notes spell out a chord one at a time. Hold the shape where you can, so they overlap.`);

  const bent = m.filter((x) => x.notes.some((n) => n[4]));
  if (bent.length) {
    const n = bent[0].notes.find((k) => k[4])!;
    add('bends', bent.length / 2.5 / size, `Bar ${bent[0].bar + 1}: bend ${spot(n)} up ${n[4] === 1 ? 'a half step' : n[4] === 2 ? 'a whole step' : 'a step and a half'}. Play the target note first, then match it.`);
  }

  let rate = 0;
  const step = seconds / (barsIn(r) * 16);
  m.forEach((x, i) => { const y = m[i + 7]; if (y && y.at > x.at) rate = Math.max(rate, 7 / ((y.at - x.at) * step)); });
  if (rate > 5) add('speed', rate / 7.5, `The fastest stretch is about ${Math.round(rate)} notes a second. Get it even at 60% before you add speed.`);
  const density = m.length / seconds;
  if (density < 1.7) add('space', 1.7 / Math.max(0.6, density) - 0.1, 'Few notes, so each one matters. Hold the long ones for their full length and let the silences stand.');
  add('melody', 0.75, 'Sing it before you play it, then make the strings copy your phrasing.');
  if (pack.tip && pack.skill) return [{ skill: pack.skill, strength: 9, tip: pack.tip }, ...out.filter((s) => s.skill !== pack.skill).sort((a, b) => b.strength - a.strength)];
  return out.sort((a, b) => b.strength - a.strength);
}

/**
 * Counts the habits every blues guitarist shares: straight runs down the pentatonic box, one cell
 * repeated over and over, the fourth bent to the fifth, and nothing but blues-scale notes.
 */
export function cliches(r: Recipe, pack: Pack): number {
  const key = parseKey(pack.key);
  if (!key || pack.voice === 'violin') return 0;
  const m = moments(recipeNotes(r, pack)).filter((x) => x.notes.length === 1);
  if (m.length < 5) return 0;
  const home = [0, 3, 5, 6, 7, 10], from = (p: number) => (((p - key.tonic) % 12) + 12) % 12;
  const inBox = m.map((x) => home.includes(from(x.top)));
  let count = inBox.filter(Boolean).length / m.length > 0.88 ? 1 : 0, run = 1, longest = 1;
  for (let i = 1; i < m.length; i++) {
    const by = m[i].top - m[i - 1].top, was = i > 1 ? m[i - 1].top - m[i - 2].top : by;
    run = inBox[i] && inBox[i - 1] && by && Math.abs(by) <= 3 && Math.sign(by) === Math.sign(was) ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  if (longest >= 5) count++;
  const cells = new Map<string, number>();
  for (let i = 2; i < m.length; i++) {
    const c = [m[i - 2], m[i - 1], m[i]].map((x) => x.top).join();
    cells.set(c, (cells.get(c) ?? 0) + 1);
  }
  if (Math.max(0, ...cells.values()) >= 3) count++;
  if (m.filter((x) => x.notes[0][4] === 2 && from(x.top) === 7).length >= 2) count++;
  return count;
}

export type Length = 'short' | 'long' | 'solo';
export function lengthOf(r: Recipe, pack: Pack): Length {
  const n = barsIn(r);
  if (pack.title) return lickLength(r, pack) > 16 ? 'long' : 'short';
  if (pack.kind && lickLength(r, pack) < 16) return 'short';
  if (pack.kind ? n >= pack.bars - 1 - (pack.phrases?.at(-1)?.from ?? 0) && r.from === pack.phrases?.at(-1)?.from && n > 2 : n === pack.bars) return 'solo';
  return lickLength(r, pack) > 13 ? 'long' : 'short';
}

/** What a lick is like, in the words that taste is learned in. */
export function features(r: Recipe, pack: Pack): string[] {
  const d = describe(r, pack), found = skills(r, pack), size = barsIn(r) / 4;
  const strong = found.filter((s, i) => i === 0 || (i < 3 && s.strength >= 1)).map((s) => s.skill);
  return [
    'any',
    `style:${pack.id}`,
    `voice:${r.voice}`,
    ...(pack.key ? [pack.key.endsWith('m') ? 'minor' : 'major'] : []),
    `length:${lengthOf(r, pack)}`,
    ...strong.map((s) => `skill:${s}`),
    ...(d.notes && d.moments <= 15 * size ? ['spacious'] : d.moments >= 24 * size ? ['busy'] : []),
    ...(strong.includes('bends') || (pack.tip && d.bends) ? ['bends'] : []),
    ...(d.doubles >= 5 * size || strong.some((s) => ['sixths', 'thirds', 'double-stops'].includes(s)) ? ['double-stops'] : []),
    ...(!d.notes ? [] : d.middle >= 66 ? ['high'] : d.middle <= 58 ? ['low'] : []),
    ...(cliches(r, pack) >= 2 ? ['classic'] : []),
    ...(pack.tempo ? [pack.tempo < 80 ? 'slow' : 'steady'] : []),
  ];
}

export function title(r: Recipe, pack: Pack, skill = skills(r, pack)[0].skill): string {
  if (pack.title) return pack.title;
  const piece = pack.name.replace(/, [^,]*$/, '');
  if (lengthOf(r, pack) === 'solo') return skill === 'ear' ? piece : pack.kind ? `${piece}, full excerpt` : `${pack.name}, a whole solo`;
  if (skill === 'ear') return `${piece}, part ${r.from + 1}`;
  if (pack.kind) return `${SKILLS[skill]} from ${piece}`;
  return `${SKILLS[skill]} in ${/rock$/.test(pack.name) ? '' : /^[aeiou]/i.test(pack.name) ? 'an ' : 'a '}${pack.name.toLowerCase()}`;
}

/** How musical a lick is, whoever is listening. Rewards space, resolved endings, smooth joins and surprise. */
export function quality(r: Recipe, pack: Pack): number {
  const bars = recipeNotes(r, pack), d = describe(r, pack), size = bars.length / 4 || 1;
  if (pack.kind) return 3 - cliches(r, pack);
  let s = 0;
  s -= Math.abs(d.moments / size - 17) / 5;
  s += (Math.min(d.bends, 2) * 0.3 + Math.min(d.doubles / size, 5) * 0.25);
  s -= (bars.filter((b) => !b.length).length * 1.5) / size;
  let fit = 0;
  bars.forEach((b, i) => {
    const tones = chordTones(pack.chart[r.from + i]);
    for (const n of b) if (n[0] % 8 === 0) fit += tones.has(pitch(n) % 12) ? 0.35 : -0.35;
  });
  s += Math.max(-3, Math.min(3, fit / size));
  const flat = bars.flatMap((b, i) => b.map((n) => ({ n, at: i * 16 + n[0], bar: i })));
  if (!flat.length) return -99;
  const last = flat[flat.length - 1];
  s += chordTones(pack.chart[r.from + last.bar]).has(pitch(last.n) % 12) ? 1.2 : -1;
  s += Math.min(1, last.n[3] / 6);
  // A pause of two beats or so somewhere lets the phrase breathe.
  const gaps = flat.slice(1).map((x, i) => x.at - flat[i].at);
  if (gaps.some((g) => g >= 6 && g <= 14)) s += 0.8;
  if (gaps.some((g) => g > 18)) s -= 1.5;
  let bar = 0;
  const fresh: number[] = [];
  for (const [i, p] of r.parts.entries()) {
    const { cuts, fresh: f } = pack.players[p.player];
    if (f) fresh.push(...f.slice(p.bar, p.bar + p.bars).filter(Boolean));
    s -= (cuts[p.bar][1] + cuts[p.bar + p.bars][1]) * 0.8;
    if (i) {
      const a = bars[bar - 1]?.at(-1) ?? bars[bar - 2]?.at(-1), b = bars[bar]?.[0];
      if (a && b) {
        s -= Math.max(0, Math.abs(a[2] - b[2]) - 3) * 0.3;
        s -= Math.max(0, Math.abs(OPEN[a[1]] + a[2] - OPEN[b[1]] - b[2]) - 5) * 0.15;
      }
    }
    bar += p.bars;
  }
  if (fresh.length) s += Math.max(-1.5, Math.min(1.5, fresh.reduce((a, b) => a + b, 0) / fresh.length - 2.9)) * 1.6;
  return s;
}

export const appeal = (f: string[], w: Weights) => f.reduce((s, k) => s + (w[k] ?? 0), 0);

/** One swipe moves the weights a little towards, or away from, what the lick was like. */
export function learn(w: Weights, f: string[], liked: boolean): Weights {
  const p = 1 / (1 + Math.exp(-appeal(f, w)));
  const step = 0.35 * ((liked ? 1 : 0) - p);
  const next = { ...w };
  for (const k of f) next[k] = Math.max(-2.5, Math.min(2.5, (next[k] ?? 0) + step));
  return next;
}

export interface Options {
  /** Keep only licks with one of these features. */
  only?: string[];
  /** Main skills of the last few licks, so the next one teaches something else. */
  recent?: string[];
  random?: () => number;
  /** Ignore taste for this one. Left out, it is one lick in five. */
  explore?: boolean;
  /** A request that this lick has to answer, when any lick can. */
  asked?: Weights;
}

/** How often each kind of source comes up before taste has its say. */
const SHARE: Record<string, number> = { violin: 0.6, built: 0.3, studies: 0.12 };
const sourceOf = (p: Pack) => (!p.kind ? 'built' : p.voice === 'electric' ? 'studies' : p.phrases!.some((x) => x.tex) ? 'violin' : `${p.voice} by ear`);

function build(packs: Pack[], random: () => number): Recipe {
  const pick = <T>(a: T[]) => a[Math.floor(random() * a.length)];
  const pack = pick(packs), voice: Voice = random() < 0.65 ? 'electric' : 'acoustic', backing = Math.floor(random() * pack.backings), roll = random();
  if (roll < 0.06) return { pack: pack.id, voice, backing, from: 0, parts: [{ player: Math.floor(random() * pack.players.length), bar: 0, bars: pack.bars }] };
  const bars = roll < 0.24 ? 8 : 4;
  const from = 2 * Math.floor((random() * (pack.bars - bars + 1)) / 2);
  const half = (at: number, size: number, not?: number) => {
    const options: { player: number; bar: number; bars: number }[] = [];
    for (let b = 0; b + size <= pack.bars; b++) {
      if (pack.chart.slice(b, b + size).join('|') !== pack.chart.slice(at, at + size).join('|')) continue;
      pack.players.forEach((_, player) => player !== not && options.push({ player, bar: b, bars: size }));
    }
    return pick(options);
  };
  const parts = random() < 0.25
    ? [{ player: Math.floor(random() * pack.players.length), bar: from, bars }]
    : [half(from, bars / 2), half(from + bars / 2, bars / 2)];
  return { pack: pack.id, voice, backing, from, parts };
}

/** Whether a card is close enough to a request to say it was asked for. */
export const answers = (f: string[], asked: Weights) => appeal(f, asked) > 1.4;

export function generate(packs: Pack[], taste: Weights, seen: Set<string>, options: Options = {}): Recipe | null {
  const { only, asked, recent = [], random = Math.random } = options;
  // One lick in five ignores taste, so it can still surprise.
  const explore = options.explore ?? random() < 0.2;
  const groups = new Map<string, Map<string, { r: Recipe; score: number; pull: number }>>();
  const consider = (r: Recipe, pack: Pack) => {
    const id = recipeId(r), group = groups.get(sourceOf(pack)) ?? new Map();
    if (seen.has(id) || group.has(id)) return;
    const f = features(r, pack);
    if (only && !f.some((k) => only.includes(k))) return;
    if (asked && !answers(f, asked)) return;
    const main = f.find((k) => k.startsWith('skill:'))!, pull = explore ? 0 : appeal(f, taste);
    // A built lick has to teach something definite. General advice is not enough reason to deal it.
    if (!pack.kind && (main === 'skill:melody' || main === 'skill:space')) return;
    const stock = cliches(r, pack), forgiven = (taste.classic ?? 0) > 0 || main === 'skill:speed';
    const size = lengthOf(r, pack);
    group.set(id, {
      r, pull,
      score: quality(r, pack) + pull * 1.3 - stock * (forgiven ? 0.4 : 2) - (recent.slice(-3).includes(main) ? 1.5 : 0)
        - (main === 'skill:melody' ? 0.8 : 0) + (size === 'short' ? 0.6 : 0) + random() * 0.8,
    });
    groups.set(sourceOf(pack), group);
  };
  const built = packs.filter((p) => !p.kind);
  if (built.length) for (let n = 0; n < 450; n++) { const r = build(built, random); consider(r, built.find((p) => p.id === r.pack)!); }
  for (const p of packs) {
    if (p.kind) for (const x of p.phrases!) consider({ pack: p.id, voice: p.voice!, backing: 0, from: x.from, parts: [{ player: 0, bar: x.from, bars: x.bars }] }, p);
  }
  if (!groups.size && asked) return generate(packs, taste, seen, { ...options, asked: undefined });
  if (!groups.size) return seen.size ? generate(packs, taste, new Set(), options) : null;
  const ready = [...groups].map(([name, g]) => {
    const best = [...g.values()].sort((a, b) => b.score - a.score).slice(0, 8);
    return { best, share: (SHARE[name] ?? 0.1) * Math.exp(Math.max(-2, Math.min(2, best[0].pull * 0.7))) };
  });
  let at = random() * ready.reduce((s, g) => s + g.share, 0);
  const { best } = ready.find((g) => (at -= g.share) <= 0) ?? ready[0];
  return best[Math.floor(random() * best.length)].r;
}

/* ---------- Tab ---------- */

const LENGTHS: [number, string][] = [[16, '1'], [12, '2{d}'], [8, '2'], [6, '4{d}'], [4, '4'], [3, '8{d}'], [2, '8'], [1, '16']];
const split = (n: number) => {
  const out: string[] = [];
  while (n > 0) {
    const [size, name] = LENGTHS.find(([s]) => s <= n)!;
    out.push(name);
    n -= size;
  }
  return out;
};

const TUNING = '\\tuning (E4 B3 G3 D3 A2 E2)';

export function toTex(r: Recipe, pack: Pack, shift = 0): string {
  if (pack.kind) {
    const p = phraseOf(r, pack), tex = shift ? p?.keys?.[shift] : p?.tex;
    return tex ? `\\title "Lick" \\tempo ${pack.tempo} . ${TUNING} ${tex}` : '';
  }
  const bars = recipeNotes(r, pack).map((bar) => {
    const slots = new Map<number, PackNote[]>();
    for (const n of bar) {
      let at = n[0];
      while (at < 15 && slots.get(at)?.some((m) => m[1] === n[1])) at++;
      if (slots.get(at)?.some((m) => m[1] === n[1])) continue;
      slots.set(at, [...(slots.get(at) ?? []), n]);
    }
    const at = [...slots.keys()].sort((a, b) => a - b);
    if (!at.length) return 'r.1';
    const out = split(at[0]).reverse().map((d) => `r.${d}`);
    at.forEach((s, i) => {
      const [first, ...rest] = split((at[i + 1] ?? 16) - s);
      const notes = slots.get(s)!.map(([, string, fret, , bend, released]) =>
        `${fret}.${6 - string}${bend ? `{b (0 ${bend * 2}${released ? ` ${bend * 2} 0` : ''})}` : ''}`);
      out.push(`${notes.length > 1 ? `(${notes.join(' ')})` : notes[0]}.${first}`, ...rest.map((d) => `r.${d}`));
    });
    return out.join(' ');
  });
  return `\\title "Lick" \\tempo ${pack.tempo} . ${TUNING} ${bars.join(' | ')}`;
}

export const chartOf = (r: Recipe, pack: Pack) => (pack.timed ?? pack.chart).slice(r.from, r.from + barsIn(r)).join(' | ');

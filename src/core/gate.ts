/** The tempo gate and the review schedule. Pure functions, so the rules are easy to test and change. */

export const RULES = {
  start: 70,
  cleanReps: 3,
  up: 3,
  down: 5,
  floor: 40,
  target: 100,
  otherKeyStart: 80,
  otherKeysNeeded: 2,
  /** Days until the next review after each good session in a row. */
  intervals: [1, 2, 4, 7, 14, 30],
};

export interface KeyProgress {
  /** Semitones from the recording's key. */
  shift: number;
  tempo: number;
  streak: number;
  done: boolean;
}

export interface Progress {
  keys: KeyProgress[];
  step: number;
  /** Local date, YYYY-MM-DD. */
  due: string;
  last: string | null;
  today: { clean: number; miss: number };
}

export type Event = 'rep' | 'faster' | 'slower' | 'keyDone' | 'mastered';

export const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return localDate(new Date(y, m - 1, d + n));
}

const freshKey = (shift: number): KeyProgress => ({
  shift,
  tempo: shift === 0 ? RULES.start : RULES.otherKeyStart,
  streak: 0,
  done: false,
});

export const newProgress = (today: string, otherKeys: number[]): Progress => ({
  keys: [0, ...otherKeys].map(freshKey),
  step: 0,
  due: today,
  last: null,
  today: { clean: 0, miss: 0 },
});

export const isMastered = (p: Progress) =>
  p.keys[0].done && p.keys.filter((k) => k.shift !== 0 && k.done).length >= RULES.otherKeysNeeded;

/** Swaps a practice key. A key that is already in the list is left alone. */
export function setOtherKey(p: Progress, index: number, shift: number): Progress {
  if (p.keys.some((k) => k.shift === shift)) return p;
  return { ...p, keys: p.keys.map((k, i) => (i === index && i > 0 ? freshKey(shift) : k)) };
}

/** Makes room to practise in a key: one not started yet gives way to it, or it joins the list. */
export function useKey(p: Progress, shift: number): { progress: Progress; index: number } {
  const have = p.keys.findIndex((k) => k.shift === shift);
  if (have >= 0) return { progress: p, index: have };
  const spare = p.keys.findIndex((k, i) => i > 0 && !k.done && !k.streak && k.tempo === RULES.otherKeyStart);
  const index = spare > 0 ? spare : p.keys.length;
  return { progress: { ...p, keys: spare > 0 ? p.keys.map((k, i) => (i === index ? freshKey(shift) : k)) : [...p.keys, freshKey(shift)] }, index };
}

/** Records one rep, and says what the player should be told about it. */
export function rep(p: Progress, keyIndex: number, clean: boolean, date: string): { progress: Progress; event: Event } {
  const wasMastered = isMastered(p);
  const newDay = p.last !== date;
  const day = newDay ? { clean: 0, miss: 0 } : { ...p.today };
  clean ? day.clean++ : day.miss++;

  const k = { ...p.keys[keyIndex] };
  let event: Event = 'rep';
  if (clean) {
    k.streak++;
    if (k.streak >= RULES.cleanReps) {
      k.streak = 0;
      if (k.tempo >= RULES.target) {
        if (!k.done) event = 'keyDone';
        k.done = true;
      } else {
        k.tempo = Math.min(RULES.target, k.tempo + RULES.up);
        event = 'faster';
      }
    }
  } else {
    k.streak = 0;
    k.tempo = Math.max(RULES.floor, k.tempo - RULES.down);
    event = 'slower';
  }

  const keys = p.keys.map((old, i) => (i === keyIndex ? k : old));
  // The interval grows at most once a day, from the step the day started on.
  const base = newDay ? p.step : p.today.clean >= RULES.cleanReps && p.today.clean > p.today.miss ? p.step - 1 : p.step;
  const goodDay = day.clean >= RULES.cleanReps && day.clean > day.miss;
  const step = goodDay
    ? Math.min(base + 1, RULES.intervals.length)
    : day.miss > day.clean + 2
      ? 0
      : base;
  const next: Progress = {
    keys,
    step,
    due: goodDay ? addDays(date, RULES.intervals[step - 1]) : addDays(date, 1),
    last: date,
    today: day,
  };
  if (!wasMastered && isMastered(next)) event = 'mastered';
  return { progress: next, event };
}

export const isDue = (p: Progress, date: string) => p.due <= date;

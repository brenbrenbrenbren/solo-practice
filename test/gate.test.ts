import { expect, test } from 'vitest';
import { addDays, isMastered, newProgress, rep, setOtherKey, useKey, type Progress } from '../src/core/gate';

const D = '2026-12-26';
const run = (p: Progress, key: number, reps: string, date = D) => {
  let event = '';
  for (const r of reps) ({ progress: p, event } = rep(p, key, r === 'c', date));
  return { p, event };
};

test('three clean reps add 3%, and the count restarts', () => {
  const { p, event } = run(newProgress(D, [5, -2]), 0, 'ccc');
  expect(p.keys[0]).toMatchObject({ tempo: 73, streak: 0 });
  expect(event).toBe('faster');
});
test('a miss drops 5% and clears the streak', () => {
  const { p } = run(newProgress(D, [5, -2]), 0, 'ccx');
  expect(p.keys[0]).toMatchObject({ tempo: 65, streak: 0 });
});
test('tempo stays between the floor and the target', () => {
  expect(run(newProgress(D, []), 0, 'x'.repeat(20)).p.keys[0].tempo).toBe(40);
  expect(run(newProgress(D, []), 0, 'c'.repeat(30)).p.keys[0].tempo).toBe(100);
});
test('mastery needs the home key and two others at full speed', () => {
  let p = newProgress(D, [5, -2]);
  p = run(p, 0, 'c'.repeat(33)).p;
  expect(p.keys[0].done).toBe(true);
  p = run(p, 1, 'c'.repeat(24)).p;
  expect(isMastered(p)).toBe(false);
  const last = run(p, 2, 'c'.repeat(24));
  expect(isMastered(last.p)).toBe(true);
  expect(last.event).toBe('mastered');
});
test('the interval grows once per good day', () => {
  let p = run(newProgress(D, []), 0, 'cccccc').p;
  expect(p.due).toBe(addDays(D, 1));
  p = run(p, 0, 'ccc', '2026-12-27').p;
  expect(p.due).toBe('2026-12-29');
  p = run(p, 0, 'xxx', '2026-12-29').p;
  expect(p.due).toBe('2026-12-30');
  expect(p.step).toBe(0);
});
test('dates roll over the year', () => expect(addDays('2026-12-31', 1)).toBe('2027-01-01'));
test('other keys can be swapped, but not duplicated', () => {
  const p = newProgress(D, [5, -2]);
  expect(setOtherKey(p, 1, 3).keys.map((k) => k.shift)).toEqual([0, 3, -2]);
  expect(setOtherKey(p, 1, -2)).toBe(p);
});
test('playing in a new key takes the place of one not started, and never of one in progress', () => {
  let { progress: p, index } = useKey(newProgress(D, [2, -2]), 1);
  expect([p.keys.map((k) => k.shift), index]).toEqual([[0, 1, -2], 1]);
  p = run(p, 1, 'c').p;
  p = run(p, 2, 'x').p;
  ({ progress: p, index } = useKey(p, 2));
  expect([p.keys.map((k) => k.shift), index]).toEqual([[0, 1, -2, 2], 3]);
  expect(useKey(p, 1).index).toBe(1);
});

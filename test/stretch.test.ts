import { expect, test } from 'vitest';
import { stretch } from '../src/core/stretch';

const SR = 48000;
const tone = (hz: number, secs: number, amp = 0.5) =>
  Float32Array.from({ length: SR * secs }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / SR));

/** Strength of one frequency in the middle of a signal. */
function level(x: Float32Array, hz: number) {
  const n = 24000, o = (x.length - n) >> 1;
  let re = 0, im = 0;
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    re += w * x[o + i] * Math.cos((2 * Math.PI * hz * i) / SR);
    im += w * x[o + i] * Math.sin((2 * Math.PI * hz * i) / SR);
  }
  return (4 * Math.hypot(re, im)) / n;
}
const job = (ch: Float32Array[], speed: number, semitones: number) =>
  stretch({ channels: ch, start: SR / 2, end: SR * 3.5, speed, semitones, sampleRate: SR });

test('70% speed is longer, at the same pitch and level', () => {
  const [out] = job([tone(440, 4)], 0.7, 0);
  expect(out.length).toBe(Math.round((3 * SR) / 0.7));
  expect(level(out, 440)).toBeGreaterThan(0.45);
  expect(level(out, 440)).toBeLessThan(0.55);
  expect(level(out, 440 * 0.7)).toBeLessThan(0.01);
});
test('changing key moves pitch but not length', () => {
  const [out] = job([tone(440, 4)], 1, 5);
  expect(out.length).toBe(3 * SR);
  expect(level(out, 440 * 2 ** (5 / 12))).toBeGreaterThan(0.44);
  expect(level(out, 440)).toBeLessThan(0.01);
});
test('stereo sides stay separate', () => {
  const [l, r] = job([tone(330, 4), tone(550, 4)], 0.65, -2);
  const f = 2 ** (-2 / 12);
  expect(level(l, 330 * f)).toBeGreaterThan(0.42);
  expect(level(l, 550 * f)).toBeLessThan(0.03);
  expect(level(r, 550 * f)).toBeGreaterThan(0.42);
});
test('events keep their place in time', () => {
  const x = new Float32Array(SR * 4);
  for (let i = 0; i < 2400; i++) x[2 * SR + i] = Math.sin(i * 0.2) * Math.exp(-i / 500);
  const [out] = job([x], 0.5, 0);
  let peak = 0;
  out.forEach((v, i) => { if (Math.abs(v) > Math.abs(out[peak])) peak = i; });
  expect(Math.abs(peak / SR - 3)).toBeLessThan(0.05);
});
test('ten seconds of stereo renders quickly', () => {
  const t = performance.now();
  stretch({ channels: [tone(440, 11), tone(660, 11)], start: 0, end: SR * 10, speed: 0.7, semitones: 3, sampleRate: SR });
  const ms = performance.now() - t;
  console.log('10 s render', Math.round(ms), 'ms');
  expect(ms).toBeLessThan(4000);
});

test('slowed notes keep a sharp attack', () => {
  const pluck = (i: number) => (i < 0 ? 0 : (Math.sin(i * 0.06) + 0.5 * Math.sin(i * 0.31)) * Math.exp(-i / 9000));
  const x = Float32Array.from({ length: SR * 3 }, (_, i) => 0.4 * (pluck(i - SR * 0.8) + pluck(i - SR * 1.6)));
  const [out] = stretch({ channels: [x], start: 0, end: SR * 3, speed: 0.7, semitones: 0, sampleRate: SR });
  const power = (from: number, to: number) => {
    let s = 0;
    for (let i = Math.round(from * SR); i < to * SR; i++) s += out[i] ** 2;
    return s / ((to - from) * SR);
  };
  const at = 1.6 / 0.7;
  expect(power(at + 0.002, at + 0.022) / power(at - 0.03, at - 0.01)).toBeGreaterThan(10);
});

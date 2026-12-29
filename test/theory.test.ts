import { expect, test } from 'vitest';
import { chordName, chordStarts, keyName, nashville, parseChart, parseChord, parseKey, transposeChord, transposeKey } from '../src/core/theory';

const num = (chords: string, key: string, style?: 'sixth' | 'one') =>
  chords.split(' ').map((c) => nashville(parseChord(c)!, parseKey(key)!, style)).join(' ');

test('Nashville numbers in a major key', () => {
  expect(num('G C D Em Am7 F D/F#', 'G')).toBe('1 4 5 6m 2m7 b7 5/7');
});
test('minor keys count from the relative major unless told otherwise', () => {
  expect(num('Dm C Bb A7', 'Dm')).toBe('6m 5 4 37');
  expect(num('Dm C Bb A7', 'Dm', 'one')).toBe('1m b7 b6 57');
});
test('transposing keeps the numbers and spells for the new key', () => {
  const key = transposeKey(parseKey('Dm')!, 5);
  expect(keyName(key)).toBe('Gm');
  const moved = ['Dm', 'C', 'Bb', 'A7'].map((c) => transposeChord(parseChord(c)!, 5));
  expect(moved.map((c) => chordName(c, key))).toEqual(['Gm', 'F', 'Eb', 'D7']);
  expect(moved.map((c) => nashville(c, key))).toEqual(['6m', '5', '4', '37']);
});
test('charts split into bars and report what they cannot read', () => {
  const { bars, bad } = parseChart('| Bm | G A | Dsus4 hello |');
  expect(bars.map((b) => b.length)).toEqual([1, 2, 1]);
  expect(bad).toEqual(['hello']);
  expect(parseChart('  ').bars).toEqual([]);
});

test('a chord can last longer than the others in its bar', () => {
  const { bars, bad } = parseChart('F:3 C:1 | Dm A | G');
  expect(bad).toEqual([]);
  expect(bars.map(chordStarts)).toEqual([[0, 0.75], [0, 0.5], [0]]);
  expect(parseChart('Hm:2').bad).toEqual(['Hm:2']);
});

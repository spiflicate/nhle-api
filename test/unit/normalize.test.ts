import { describe, expect, test } from 'bun:test';
import { normalizeAbbrev } from '#/utils/normalize.ts';

describe('normalizeAbbrev', () => {
   test.each([
      ['L.A.', 'LAK'],
      ['N.J.', 'NJD'],
      ['S.J.', 'SJS'],
      ['T.B.', 'TBL'],
      ['L.A', 'LAK'],
      ['N.J', 'NJD'],
      ['S.J', 'SJS'],
      ['T.B', 'TBL'],
      ['LA', 'LAK'],
      ['NJ', 'NJD'],
      ['SJ', 'SJS'],
      ['TB', 'TBL'],
   ])('maps %s to %s in any case', (input, expected) => {
      expect(normalizeAbbrev(input)).toBe(expected);
      expect(normalizeAbbrev(input.toLowerCase())).toBe(expected);
   });

   test('upper-cases input it does not know', () => {
      expect(normalizeAbbrev('tor')).toBe('TOR');
      expect(normalizeAbbrev('x.y.')).toBe('X.Y.');
      expect(normalizeAbbrev('constructor')).toBe('CONSTRUCTOR');
      expect(normalizeAbbrev('')).toBe('');
   });
});

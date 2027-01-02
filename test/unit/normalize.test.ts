import { describe, expect, test } from 'bun:test';
import { NHL } from '#/constants/index.ts';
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
      ['UTAH', 'UTA'],
      ['UTH', 'UTA'],
      ['ANH', 'ANA'],
      ['CAL', 'CGY'],
      ['CLB', 'CBJ'],
      ['CLS', 'CBJ'],
      ['LV', 'VGK'],
      ['VEG', 'VGK'],
      ['MON', 'MTL'],
      ['NAS', 'NSH'],
      ['WAS', 'WSH'],
   ])('maps %s to %s in any case', (input, expected) => {
      expect(normalizeAbbrev(input)).toBe(expected);
      expect(normalizeAbbrev(input.toLowerCase())).toBe(expected);
   });

   // `WIN` is the original Jets, so it can't also be an alternate for `WPG`.
   test('keeps every code the NHL uses, for current and former teams', () => {
      const codes = [
         ...Object.keys(NHL.TeamsEnum),
         ...Object.keys(NHL.InactiveTeamsEnum),
      ];
      expect(codes).toContain('WIN');
      expect(codes.map(normalizeAbbrev)).toEqual(codes);
   });

   test('ignores surrounding spaces', () => {
      expect(normalizeAbbrev(' was ')).toBe('WSH');
   });

   test('leaves the codes for no team alone', () => {
      expect(normalizeAbbrev('FA')).toBe('FA');
      expect(normalizeAbbrev('(N/A)')).toBe('(N/A)');
   });

   test('upper-cases input it does not know', () => {
      expect(normalizeAbbrev('tor')).toBe('TOR');
      expect(normalizeAbbrev('x.y.')).toBe('X.Y.');
      expect(normalizeAbbrev('constructor')).toBe('CONSTRUCTOR');
      expect(normalizeAbbrev('')).toBe('');
   });
});

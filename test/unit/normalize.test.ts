import { describe, expect, test } from 'bun:test';
import { NHL } from '#/constants/index.ts';
import {
   createAbbrevNormalizer,
   normalizeAbbrev,
} from '#/utils/normalize.ts';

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

describe('createAbbrevNormalizer', () => {
   test.each([
      [19781979, 'WIN', 'WPG'],
      [19791980, 'WIN', 'WIN'],
      [19951996, 'WIN', 'WIN'],
      [19961997, 'WIN', 'WPG'],
      [20102011, 'WIN', 'WPG'],
      [20112012, 'WPG', 'WPG'],
      ['20262027', 'WPG', 'WPG'],
   ])('in %s, WIN gives %s and WPG gives %s', (season, win, wpg) => {
      const normalize = createAbbrevNormalizer({ season });
      expect(normalize('win')).toBe(win);
      expect(normalize(' WPG ')).toBe(wpg);
   });

   test('a season changes no other code', () => {
      const normalize = createAbbrevNormalizer({ season: 20262027 });
      const codes = [
         ...Object.keys(NHL.TeamsEnum),
         ...Object.keys(NHL.InactiveTeamsEnum),
         'T.B',
         'was',
         'FA',
      ].filter((code) => code !== 'WIN');
      expect(codes.map(normalize)).toEqual(
         codes.map((code) => normalizeAbbrev(code)),
      );
   });

   test('works like normalizeAbbrev without settings', () => {
      for (const normalize of [
         createAbbrevNormalizer(),
         createAbbrevNormalizer({}),
      ]) {
         expect(normalize('WIN')).toBe('WIN');
         expect(normalize('L.A')).toBe('LAK');
      }
   });

   test('aliases match in any case and leave the other codes working', () => {
      const normalize = createAbbrevNormalizer({ aliases: { vgs: 'vgk' } });
      expect(normalize(' VGS')).toBe('VGK');
      expect(normalize('T.B')).toBe('TBL');
      expect(normalize('constructor')).toBe('CONSTRUCTOR');
   });

   test('aliases come before the season and the built-in codes', () => {
      const normalize = createAbbrevNormalizer({
         season: 19891990,
         aliases: { WIN: 'WPG', CAL: 'CGS' },
      });
      expect(normalize('WIN')).toBe('WPG');
      expect(normalize('CAL')).toBe('CGS');
   });

   test.each([2026, '2026-27', 20262028, 'x', ''])(
      'rejects the season %p',
      (season) => {
         expect(() => createAbbrevNormalizer({ season })).toThrow(
            RangeError,
         );
      },
   );
});

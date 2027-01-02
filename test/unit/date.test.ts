import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import {
   getCurrentNHLDate,
   getCurrentNHLMonth,
   getCurrentSeason,
   getNHLDate,
   getNHLMonth,
   getSeason,
   getYear,
} from '#/utils/date.ts';

describe('Date Utilities', () => {
   test('getNHLDate formats a date correctly', () => {
      const date = new Date('2024-10-01T12:00:00Z');
      expect(getNHLDate(date)).toBe('2024-10-01');
   });

   test('getNHLDate uses Pacific Time around the winter UTC boundary', () => {
      expect(getNHLDate(new Date('2024-01-02T07:59:59Z'))).toBe(
         '2024-01-01',
      );
      expect(getNHLDate(new Date('2024-01-02T08:00:00Z'))).toBe(
         '2024-01-02',
      );
   });

   test('getNHLDate uses Pacific Time around the summer UTC boundary', () => {
      expect(getNHLDate(new Date('2024-07-02T06:59:59Z'))).toBe(
         '2024-07-01',
      );
      expect(getNHLDate(new Date('2024-07-02T07:00:00Z'))).toBe(
         '2024-07-02',
      );
   });

   test("getCurrentNHLDate returns today's date in YYYY-MM-DD format", () => {
      const today = new Date();
      const formattedToday = getNHLDate(today);
      expect(getCurrentNHLDate()).toBe(formattedToday);
   });

   test('getYear formats year correctly', () => {
      const date = new Date('2024-10-01T12:00:00Z');
      expect(getYear(date)).toBe('2024');
   });

   test('getNHLMonth formats a month in Pacific Time', () => {
      expect(getNHLMonth(new Date('2024-02-01T07:59:59Z'))).toBe('2024-01');
      expect(getNHLMonth(new Date('2024-02-01T08:00:00Z'))).toBe('2024-02');
   });

   test('midnight on the 1st in the East is still the month before', () => {
      const midnight = new Date('2024-01-01T00:00:00-05:00');
      expect(getNHLDate(midnight)).toBe('2023-12-31');
      expect(getNHLMonth(midnight)).toBe('2023-12');
   });

   test('getCurrentNHLMonth returns the current month in YYYY-MM format', () => {
      expect(getCurrentNHLMonth()).toBe(getNHLMonth(new Date()));
   });

   test('getSeason returns correct season for given date', () => {
      expect(getSeason(new Date('2024-06-15T12:00:00Z'))).toBe('20232024');
      expect(getSeason(new Date('2024-10-01T12:00:00Z'))).toBe('20242025');
   });

   test('getSeason changes at July 1 in Pacific Time', () => {
      expect(getSeason(new Date('2024-07-01T06:59:59Z'))).toBe('20232024');
      expect(getSeason(new Date('2024-07-01T07:00:00Z'))).toBe('20242025');
   });

   test('getSeason follows daylight saving time when determining the season', () => {
      expect(getSeason(new Date('2024-03-10T06:59:59Z'))).toBe('20232024');
      expect(getSeason(new Date('2024-03-10T07:00:00Z'))).toBe('20232024');
      expect(getSeason(new Date('2024-11-03T05:59:59Z'))).toBe('20242025');
      expect(getSeason(new Date('2024-11-03T06:00:00Z'))).toBe('20242025');
   });

   test('getCurrentSeason uses the same timezone-aware calculation as getSeason', () => {
      expect(getCurrentSeason()).toBe(getSeason(new Date()));
   });

   describe('the current date late at night', () => {
      afterEach(() => {
         setSystemTime();
      });

      // Late games are still on at 1 am Eastern, and over by 4 am
      test.each([
         ['1 am EST', '2024-01-05T06:00:00Z', '2024-01-04'],
         ['4 am EST', '2024-01-05T09:00:00Z', '2024-01-05'],
         ['1 am EDT', '2024-07-01T05:00:00Z', '2024-06-30'],
         ['4 am EDT', '2024-07-01T08:00:00Z', '2024-07-01'],
      ])('at %s (%s) is %s', (_name, now, expected) => {
         setSystemTime(new Date(now));
         expect(getCurrentNHLDate()).toBe(expected);
         expect(getCurrentNHLMonth()).toBe(expected.slice(0, 7));
         expect(getNHLDate(new Date())).toBe(expected);
      });

      test('the season changes with the date', () => {
         setSystemTime(new Date('2024-07-01T05:00:00Z'));
         expect(getCurrentSeason()).toBe('20232024');
         setSystemTime(new Date('2024-07-01T08:00:00Z'));
         expect(getCurrentSeason()).toBe('20242025');
      });
   });

   test.each([
      ['2024-07-01', '20242025'],
      ['2024-06-30', '20232024'],
      ['2024-01-01', '20232024'],
      ['2024-02-29', '20232024'],
      ['2024-07', '20242025'],
      ['2024-06', '20232024'],
   ])('getSeason reads the chosen date %s as written', (date, season) => {
      expect(getSeason(date)).toBe(season);
   });

   test('getSeason reads a string with a time as a moment', () => {
      expect(getSeason('2024-07-01T06:59:59Z')).toBe('20232024');
      expect(getSeason('2024-07-01T07:00:00Z')).toBe('20242025');
      expect(getSeason('2024-07-01T00:00:00-04:00')).toBe('20232024');
   });

   test.each([
      '2024-02-31',
      '2023-02-29',
      '2024-06-31',
      '2024-13-01',
      '2024-00-10',
      '2024-07-00',
      '2024-13',
      '2024-00',
      'not a date',
      '',
   ])('getSeason rejects %p', (date) => {
      expect(() => getSeason(date)).toThrow(RangeError);
   });

   // A process keeps one time zone, so each zone gets its own.
   test.each(['UTC', 'Pacific/Kiritimati', 'Etc/GMT+12'])(
      'getSeason reads a chosen date the same in %s',
      (timeZone) => {
         const script = `
            import { getSeason } from '#/utils/date.ts';
            console.log(
               ['2024-07-01', '2024-06-30', '2024-07', '2024-06']
                  .map(getSeason)
                  .join(),
            );
         `;
         const { stdout } = Bun.spawnSync(
            [process.execPath, '-e', script],
            {
               cwd: import.meta.dir,
               env: { ...process.env, TZ: timeZone },
            },
         );
         expect(stdout.toString().trim()).toBe(
            '20242025,20232024,20242025,20232024',
         );
      },
   );

   test('date helpers reject invalid dates', () => {
      const invalidDate = new Date(Number.NaN);

      expect(() => getNHLDate(invalidDate)).toThrow(RangeError);
      expect(() => getNHLMonth(invalidDate)).toThrow(RangeError);
      expect(() => getYear(invalidDate)).toThrow(RangeError);
      expect(() => getSeason(invalidDate)).toThrow(RangeError);
   });
});

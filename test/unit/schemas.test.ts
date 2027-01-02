/**
 * Unit tests for the messages and types of the argument schemas
 */

import {
   afterEach,
   beforeEach,
   describe,
   expect,
   setSystemTime,
   test,
} from 'bun:test';
import * as draft from '#/api/gamecenter/draft.ts';
import * as game from '#/api/gamecenter/game.ts';
import * as misc from '#/api/gamecenter/misc.ts';
import * as score from '#/api/gamecenter/score.ts';
import * as team from '#/api/gamecenter/team.ts';
import { NHL } from '#/constants/index.ts';
import { getCurrentNHLDate, getCurrentSeason } from '#/utils/date.ts';
import {
   BulkMetaParams,
   DraftParams,
   DraftRound,
   EventId,
   GameId,
   GameIdAndEventId,
   GameIdAndTeam,
   GameNumber,
   isParseError,
   NHLDate,
   NHLMonth,
   PlayerId,
   PlayoffRound,
   ScheduleParams,
   Season,
   SeriesParams,
   TeamAbbrev,
   TeamAndSeasonParams,
   TeamId,
   Year,
} from '#/utils/schemas.ts';
import { expectSuccess, expectValidationError } from './helpers.ts';

const EXPECTED = 'must be a valid NHL team abbreviation, e.g. TOR';

/** The error message of a failed parse */
function summary(parsed: unknown): string {
   if (!isParseError(parsed)) {
      throw new Error(`Expected an error, got ${JSON.stringify(parsed)}`);
   }
   return parsed.summary;
}

type Equal<A, B> =
   (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
      ? true
      : false;

describe('TeamAbbrev', () => {
   test('accepts every code in any case and returns it in upper case', () => {
      const codes = [
         ...Object.keys(NHL.TeamsEnum),
         ...Object.keys(NHL.InactiveTeamsEnum),
      ];
      for (const code of codes) {
         const mixed = code.charAt(0) + code.slice(1).toLowerCase();
         expect<unknown>(TeamAbbrev(code)).toBe(code);
         expect<unknown>(TeamAbbrev(code.toLowerCase())).toBe(code);
         expect<unknown>(TeamAbbrev(mixed)).toBe(code);
      }
   });

   test('takes a string and returns a union of the known codes', () => {
      type Code =
         | keyof typeof NHL.TeamsEnum
         | keyof typeof NHL.InactiveTeamsEnum;
      const input: Equal<typeof TeamAbbrev.inferIn, string> = true;
      const output: Equal<typeof TeamAbbrev.infer, Code> = true;
      expect(input && output).toBeTrue();
   });

   test.each([
      ['XYZ', '"XYZ"'],
      ['utah', '"utah"'],
      ['Utah', '"Utah"'],
      ['', '""'],
      [' tor', '" tor"'],
      // Properties every object has are not team codes
      ['toString', '"toString"'],
      [42, 'a number'],
      [null, 'null'],
      [undefined, 'undefined'],
      [{}, 'an object'],
      [['TOR'], 'an object'],
   ])(
      'describes what is expected and quotes %p as passed',
      (input, was) => {
         expect(summary(TeamAbbrev(input))).toBe(
            `${EXPECTED} (was ${was})`,
         );
      },
   );
});

describe('schemas with a team abbreviation', () => {
   const others = { season: undefined, date: undefined, month: undefined };

   test.each([
      ['GameIdAndTeam', GameIdAndTeam, { gameId: 2026020567 }],
      ['TeamAndSeasonParams', TeamAndSeasonParams, others],
      ['ScheduleParams', ScheduleParams, others],
   ])('%s names the team field in the error', (_name, schema, rest) => {
      const parse = (value: unknown): unknown => schema(value);

      expect(parse({ ...rest, team: 'tor' })).toMatchObject({
         team: 'TOR',
      });
      expect(summary(parse({ ...rest, team: 'utah' }))).toBe(
         `team ${EXPECTED} (was "utah")`,
      );
      expect(summary(parse({ ...rest, team: 42 }))).toBe(
         `team ${EXPECTED} (was a number)`,
      );
      expect(summary(parse(rest))).toBe(`team ${EXPECTED} (was missing)`);
   });

   test('BulkMetaParams names each item that failed', () => {
      const parse = (teams: unknown): unknown =>
         BulkMetaParams({ players: undefined, teams });

      expect(parse(['tor', 'Edm'])).toEqual({
         players: [],
         teams: ['TOR', 'EDM'],
      });
      expect(summary(parse(['tor', 'utah']))).toBe(
         `teams[1] ${EXPECTED} (was "utah")`,
      );
      expect(summary(parse(['xyz', 'tor', 42]))).toBe(
         `teams[0] ${EXPECTED} (was "xyz")\nteams[2] ${EXPECTED} (was a number)`,
      );
   });
});

describe('ValidationError for a team abbreviation', () => {
   test.each([
      ['team.rosterSeasons', '', () => team.rosterSeasons('utah')],
      [
         'misc.meta.lookup',
         'teams[1] ',
         () => misc.meta.lookup({ teams: ['TOR', 'utah'] }),
      ],
   ])('%s quotes the argument as passed', async (_name, path, call) => {
      const result = await call();
      expectValidationError(result);
      if (!result.success) {
         expect(result.error.message).toContain(
            `${path}${EXPECTED} (was "utah")`,
         );
      }
   });
});

const YEAR = `must be a valid year from ${NHL.START_YEAR} to ${NHL.END_YEAR}`;
const SEASON = `must be a valid NHL season, e.g. ${NHL.CURRENT.SEASON}`;
const GAME_NUMBER = 'must be a valid NHL game number between 1 and 1344';
const EVENT_ID = 'must be a positive integer representing an NHL event ID';
const GAME_ID = 'must be a positive integer representing an NHL game ID';
const PLAYER_ID = 'must be a valid NHL player ID';
const DRAFT_ROUND = 'must be a valid NHL draft round (1-7)';
const PLAYOFF_ROUND = 'must be a valid NHL playoff round (1-4)';

describe('schemas that take a number or a numeric string', () => {
   test.each([
      ['Year', Year, YEAR, 1800],
      ['Season', Season, SEASON, 20242026],
      ['GameNumber', GameNumber, GAME_NUMBER, 1345],
      ['EventId', EventId, EVENT_ID, -5],
      ['GameId', GameId, GAME_ID, 2024029999],
      ['PlayerId', PlayerId, PLAYER_ID, 12],
   ])(
      '%s describes what is expected and quotes the value as passed',
      (_name, schema, expected, bad) => {
         const parse = (value: unknown): unknown => schema(value);

         expect(summary(parse(bad))).toBe(`${expected} (was ${bad})`);
         expect(summary(parse(`${bad}`))).toBe(
            `${expected} (was "${bad}")`,
         );
         // Quoted as written, not as the number it parses to
         expect(summary(parse(`${bad}.0`))).toBe(
            `${expected} (was "${bad}.0")`,
         );
         expect(summary(parse('abc'))).toBe(`${expected} (was "abc")`);
      },
   );

   test('numeric strings are converted as before', () => {
      expect(Year('2024')).toBe(2024);
      expect(Season('20242025')).toBe('20242025');
      expect(Season(20242025)).toBe('20242025');
      expect(GameNumber('1344')).toBe('1344');
      expect(GameNumber(1)).toBe('1');
      expect(GameNumber('1.0')).toBe('1');
      expect(EventId('7')).toBe(7);
      expect(GameId('2024020001')).toBe(2024020001);
      expect(GameId(2024020001)).toBe(2024020001);
      expect(PlayerId('8478402')).toBe('8478402');
   });

   test('input and output types', () => {
      type In = string | number;
      const inputs: [
         Equal<typeof Year.inferIn, In>,
         Equal<typeof Season.inferIn, In>,
         Equal<typeof GameNumber.inferIn, In>,
         Equal<typeof EventId.inferIn, In>,
         Equal<typeof GameId.inferIn, In>,
         Equal<typeof PlayerId.inferIn, In>,
      ] = [true, true, true, true, true, true];
      const outputs: [
         Equal<typeof Year.infer, number>,
         Equal<typeof Season.infer, string>,
         Equal<typeof GameNumber.infer, string>,
         Equal<typeof EventId.infer, number>,
         Equal<typeof GameId.infer, number>,
         Equal<typeof PlayerId.infer, string>,
      ] = [true, true, true, true, true, true];
      expect([...inputs, ...outputs]).not.toContain(false);
   });

   test.each([1.5, '1.5'])(
      'GameNumber rejects the fraction %p',
      (value) => {
         expect(summary(GameNumber(value))).toBe(
            `${GAME_NUMBER} (was ${JSON.stringify(value)})`,
         );
      },
   );

   test.each([2024020001.5, '2024020001.5'])(
      'GameId rejects the fraction %p',
      (value) => {
         expect(summary(GameId(value))).toStartWith(GAME_ID);
      },
   );

   test.each([
      ['Year', Year, YEAR, 2024.5],
      ['PlayerId', PlayerId, PLAYER_ID, 8478402.5],
      ['DraftRound', DraftRound, DRAFT_ROUND, 1.5],
      ['DraftRound', DraftRound, DRAFT_ROUND, 9.5],
      ['PlayoffRound', PlayoffRound, PLAYOFF_ROUND, 1.5],
      ['PlayoffRound', PlayoffRound, PLAYOFF_ROUND, 9.5],
   ])('%s rejects a fraction', (_name, schema, expected, value) => {
      const parse = (input: unknown): unknown => schema(input);
      expect(summary(parse(value))).toBe(`${expected} (was ${value})`);
      expect(summary(parse(`${value}`))).toBe(
         `${expected} (was "${value}")`,
      );
   });

   test('rounds accept whole numbers and digits', () => {
      type In = string | number;
      const inputs: [
         Equal<typeof DraftRound.inferIn, In>,
         Equal<typeof PlayoffRound.inferIn, In>,
      ] = [true, true];
      expect(inputs).not.toContain(false);
      for (const round of [1, 4]) {
         expect(DraftRound(round)).toBe(`${round}`);
         expect(DraftRound(`${round}`)).toBe(`${round}`);
         expect(PlayoffRound(round)).toBe(`${round}`);
         expect(PlayoffRound(`${round}`)).toBe(`${round}`);
      }
      expect(DraftRound(7)).toBe('7');
      expect(isParseError(DraftRound(8))).toBeTrue();
      expect(isParseError(PlayoffRound(5))).toBeTrue();
   });

   test('a value that breaks two rules is described once', () => {
      expect(summary(GameNumber(2024.5))).toBe(
         `${GAME_NUMBER} (was 2024.5)`,
      );
   });

   test.each([1800, '1800'])(
      'an optional year describes the year, for %p',
      (year) => {
         expect(summary(DraftParams({ year }))).toBe(
            `year ${YEAR} or undefined (was ${JSON.stringify(year)})`,
         );
      },
   );

   test('schemas that embed them name the field or item', () => {
      expect(
         summary(
            GameIdAndEventId({ gameId: '2024029999', eventId: '1.5' }),
         ),
      ).toBe(
         `eventId ${EVENT_ID} (was "1.5")\ngameId ${GAME_ID} (was "2024029999")`,
      );
      expect(
         summary(
            BulkMetaParams({ players: [8478402, '12'], teams: undefined }),
         ),
      ).toBe(`players[1] ${PLAYER_ID} (was "12")`);
   });

   test('a ValidationError quotes the argument as passed', async () => {
      const result = await game.landing('2024029999');
      expectValidationError(result);
      if (!result.success) {
         expect(result.error.message).toContain(
            `${GAME_ID} (was "2024029999")`,
         );
      }
   });
});

const DATE =
   'must be a valid date, either as a string (formatted as YYYY-MM-DD) or a Date object';
const MONTH = 'must be a valid month, formatted as YYYY-MM';

describe('NHLDate', () => {
   test.each([
      ['2024-01-05', '2024-01-05'],
      ['2024-02-29', '2024-02-29'],
      // A Date is a moment, read in the NHL's time zone
      [new Date('2024-01-05T07:59:59Z'), '2024-01-04'],
      [new Date('2024-01-05T08:00:00Z'), '2024-01-05'],
   ])('converts %p to %p', (input, expected) => {
      expect(NHLDate(input)).toBe(expected);
   });

   test.each([
      // Days the month doesn't have
      '2024-02-31',
      '2023-02-29',
      '2024-04-31',
      '2024-02-31T10:00:00Z',
      '2024-13-01',
      // Shortened dates
      '2024',
      '2024-01',
      // Other ISO 8601 forms
      '20240105',
      '2024-W05-1',
      '2024-045',
      // A string is an NHL date, not a moment
      '2024-01-05T02:00:00Z',
      '2024-01-05T10:00:00.123Z',
      '2024-01-05T10:00:00',
      '2024-01-05T21:00:00-05:00',
      '2024-01-05T10',
      'abc',
   ])('rejects %p and quotes it as passed', (input) => {
      expect(summary(NHLDate(input))).toBe(`${DATE} (was "${input}")`);
   });

   test('rejects an invalid Date', () => {
      expect(isParseError(NHLDate(new Date('nope')))).toBeTrue();
   });
});

describe('NHLMonth', () => {
   test('accepts every month', () => {
      for (let month = 1; month <= 12; month++) {
         const value = `2024-${String(month).padStart(2, '0')}`;
         expect(NHLMonth(value)).toBe(value);
      }
   });

   test('rejects a Date', () => {
      expect(summary(NHLMonth(new Date(2024, 0, 1)))).toStartWith(MONTH);
      expect(
         isParseError(NHLMonth(new Date('2024-01-05T12:00:00Z'))),
      ).toBeTrue();
   });

   test.each(['2024-13', '2024-00', '2024-1', '2024', '2024-01-05'])(
      'rejects %p',
      (input) => {
         expect(summary(NHLMonth(input))).toBe(`${MONTH} (was "${input}")`);
      },
   );
});

test('the date schema takes a string or a Date, the month schema only a string', () => {
   type In = string | Date;
   const types: [
      Equal<typeof NHLDate.inferIn, In>,
      Equal<typeof NHLDate.infer, string>,
      Equal<typeof NHLMonth.inferIn, string>,
      Equal<typeof NHLMonth.infer, string>,
   ] = [true, true, true, true];
   expect(types).not.toContain(false);
});

describe('functions that take a date, a month or a year', () => {
   const originalFetch = globalThis.fetch;
   let urls: string[] = [];

   beforeEach(() => {
      urls = [];
      globalThis.fetch = (async (url: string) => {
         urls.push(String(url));
         return { ok: true, json: async () => ({}) } as Response;
      }) as unknown as typeof fetch;
   });

   afterEach(() => {
      globalThis.fetch = originalFetch;
      setSystemTime();
   });

   test.each([
      ['team.standings', team.standings],
      ['score', score.score],
      ['scoreboard.date', score.scoreboard.date],
      ['game.schedule', game.schedule],
      ['game.scheduleCalendar', game.scheduleCalendar],
      ['game.networkTVSchedule', game.networkTVSchedule],
      [
         'team.schedule.week',
         (date: string) => team.schedule.week('TOR', date),
      ],
   ])('%s takes a full date only', async (_name, call) => {
      for (const date of [
         '2024',
         '2024-01',
         '2024-02-31',
         '2024-01-05T02:00:00Z',
      ]) {
         expectValidationError(await call(date));
      }
      expect(urls).toBeEmpty();

      expectSuccess(await call('2024-01-05'));
      expect(urls[0]).toContain('2024-01-05');
   });

   test('game.scheduleCalendar defaults to the current date', async () => {
      expectSuccess(await game.scheduleCalendar());
      expect(urls[0]).toEndWith(`/${getCurrentNHLDate()}`);
   });

   test.each([
      ['1 am EST', '2024-01-05T06:00:00Z', '2024-01-04'],
      ['4 am EDT', '2024-07-01T08:00:00Z', '2024-07-01'],
   ])('no date means now, at %s', async (_name, now, expected) => {
      setSystemTime(new Date(now));
      expectSuccess(await score.score());
      expectSuccess(await score.score(new Date()));
      expect(urls).toHaveLength(2);
      for (const url of urls) expect(url).toEndWith(`/${expected}`);
   });

   test('team.schedule.month takes only a YYYY-MM string', async () => {
      expectSuccess(await team.schedule.month('TOR', '2024-01'));
      expect(urls).toHaveLength(1);
      expect(urls[0]).toEndWith('/2024-01');

      const bad: unknown[] = [
         new Date(2024, 0, 1),
         42,
         null,
         '2024-13',
         '2024-1',
         '2024',
         '2024-01-05',
      ];
      for (const month of bad) {
         // @ts-expect-error a month is a 'YYYY-MM' string
         const result = await team.schedule.month('TOR', month);
         expectValidationError(result);
         if (!result.success) {
            expect(result.error.message).toContain(`month ${MONTH} (was `);
         }
      }
      expect(urls).toHaveLength(1);
   });

   test.each([
      ['game.playoffBracket', game.playoffBracket],
      [
         'misc.meta.playoffSeries',
         (year: number | string) => misc.meta.playoffSeries('A', year),
      ],
      ['draft.picks', (year: number | string) => draft.picks(year, 1)],
      [
         'draft.rankings',
         (year: number | string) => draft.rankings(year).skatersNA(),
      ],
   ])('%s still takes a year', async (_name, call) => {
      expectSuccess(await call('2024'));
      expectSuccess(await call(2024));
      expect(urls).toHaveLength(2);
      for (const url of urls) expect(url).toContain('2024');
   });
});

describe('the season range follows the current season', () => {
   afterEach(() => {
      setSystemTime();
   });

   /** 2026-27 season, after the new year */
   const JANUARY_2027 = new Date('2027-01-15T20:00:00Z');
   /** Midnight Pacific on July 1, when 2027-28 begins */
   const ROLLOVER_2027 = new Date('2027-07-01T07:00:00Z');

   // These constants are built when the module loads, so they are checked
   // against the real clock and not a fake one.
   test('SeasonsArray runs from 1917-18 to the current season', () => {
      const current = Number(getCurrentSeason());
      const lastStart = Math.trunc(current / 10000);
      const expected: number[] = [];
      for (let year = 1917; year <= lastStart; year++) {
         if (year !== 2004) expected.push(year * 10000 + year + 1);
      }

      expect<readonly number[]>(NHL.SeasonsArray).toEqual(expected);
      expect<readonly number[]>(NHL.SeasonsArray).toContain(20262027);
      expect<readonly number[]>(NHL.SeasonsArray).not.toContain(20042005);
      expect(NHL.START_SEASON).toBe(19171918);
      expect(NHL.END_SEASON).toBe(current);
      expect(NHL.SEASON_RANGE).toEqual({ START: 19171918, END: current });
      expect(NHL.START_YEAR).toBe(1917);
      expect(NHL.END_YEAR).toBe(lastStart + 1);
      expect(NHL.YEAR_RANGE).toEqual({ START: 1917, END: lastStart + 1 });
   });

   test('CURRENT is read from the clock each time', () => {
      setSystemTime(JANUARY_2027);
      expect({ ...NHL.CURRENT }).toEqual({ SEASON: 20262027, YEAR: 2027 });
      setSystemTime(ROLLOVER_2027);
      expect({ ...NHL.CURRENT }).toEqual({ SEASON: 20272028, YEAR: 2028 });
   });

   test('years and seasons are bounded when they are validated', () => {
      setSystemTime(new Date(ROLLOVER_2027.getTime() - 1000));
      expect(Year(2027)).toBe(2027);
      expect(isParseError(Year(2028))).toBeTrue();
      expect(Season(20262027)).toBe('20262027');
      expect(isParseError(Season(20272028))).toBeTrue();
      expect(GameId(2026020001)).toBe(2026020001);
      expect(isParseError(GameId(2027020001))).toBeTrue();

      setSystemTime(ROLLOVER_2027);
      expect(Year(2028)).toBe(2028);
      expect(isParseError(Year(2029))).toBeTrue();
      expect(Season(20272028)).toBe('20272028');
      expect(isParseError(Season(20282029))).toBeTrue();
      expect(GameId(2027020001)).toBe(2027020001);
      expect(isParseError(GameId(2028020001))).toBeTrue();
   });

   test.each([
      [JANUARY_2027, 2026, 2027, '20262027'],
      [ROLLOVER_2027, 2027, 2027, '20272028'],
   ])('default years and season at %p', (now, draft, playoff, season) => {
      setSystemTime(now);

      expect(DraftParams.assert({ year: undefined }).year).toBe(draft);
      expect(
         SeriesParams.assert({ seriesLetter: 'A', year: undefined }).year,
      ).toBe(playoff);
      expect(
         `${TeamAndSeasonParams.assert({ team: 'TOR', season: undefined }).season}`,
      ).toBe(season);
   });
});

describe('Utah has an ID for each of its names', () => {
   test('the enums give the Mammoth 68 and the Hockey Club 59', () => {
      expect(NHL.TeamsEnum.UTA).toBe(68);
      expect(NHL.TeamsReverseEnum[68]).toBe('UTA');
      expect(NHL.InactiveTeamsEnum.UTA).toBe(59);
      expect(NHL.InactiveTeamsReverseEnum[59]).toBe('UTA');
      expect(NHL.TEAM_ID_RANGE.MAX).toBe(68);
   });

   test('both IDs and the shared code are valid', () => {
      const ids: [
         59 extends typeof TeamId.inferIn ? true : false,
         68 extends typeof TeamId.inferIn ? true : false,
         'UTA' extends typeof TeamAbbrev.infer ? true : false,
      ] = [true, true, true];
      expect(ids).not.toContain(false);
      expect(TeamId(68)).toBe(68);
      expect(TeamId(59)).toBe(59);
      expect(TeamAbbrev('uta')).toBe('UTA');
   });
});

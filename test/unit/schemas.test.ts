/**
 * Unit tests for the messages and types of the argument schemas
 */

import { describe, expect, test } from 'bun:test';
import * as misc from '#/api/gamecenter/misc.ts';
import * as team from '#/api/gamecenter/team.ts';
import { NHL } from '#/constants/index.ts';
import {
   BulkMetaParams,
   GameIdAndTeam,
   isParseError,
   ScheduleParams,
   TeamAbbrev,
   TeamAndSeasonParams,
} from '#/utils/schemas.ts';
import { expectValidationError } from './helpers.ts';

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

import { describe, expect, test } from 'bun:test';
import { statFieldType } from '#/api/edge-stats/field-types.ts';
import {
   canonicalCayenneExp,
   canonicalFactCayenneExp,
   cayenneOperatorError,
   factFilterError,
   reportParams,
   reportSort,
} from '#/api/edge-stats/query.ts';

describe('canonicalCayenneExp', () => {
   test('turns a season into a one-season range in canonical order', () => {
      expect(
         canonicalCayenneExp('seasonId=20242025 and gameTypeId=2'),
      ).toBe('gameTypeId=2 and seasonId<=20242025 and seasonId>=20242025');
   });

   test('sorts by field name, <= before >=', () => {
      expect(
         canonicalCayenneExp(
            'seasonId>=20202021 and seasonId<=20242025 and gameTypeId=2 and franchiseId=25',
         ),
      ).toBe(
         'franchiseId=25 and gameTypeId=2 and seasonId<=20242025 and seasonId>=20202021',
      );
   });

   test('drops spaces around operators', () => {
      expect(canonicalCayenneExp('gameTypeId = 2 and seasonId <= 1')).toBe(
         'gameTypeId=2 and seasonId<=1',
      );
   });

   test('keeps quoted values whole, even with " and " inside', () => {
      expect(
         canonicalCayenneExp(
            'teamFullName="Kings and Queens" and gameTypeId=2',
         ),
      ).toBe('gameTypeId=2 and teamFullName="Kings and Queens"');
   });

   test('turns single-quoted strings into double-quoted ones', () => {
      expect(canonicalCayenneExp("positionCode='C' and gameTypeId=2")).toBe(
         'gameTypeId=2 and positionCode="C"',
      );
   });

   test('lower-cases AND', () => {
      expect(canonicalCayenneExp('seasonId<=1 AND gameTypeId=2')).toBe(
         'gameTypeId=2 and seasonId<=1',
      );
   });

   test('drops duplicate conditions', () => {
      expect(
         canonicalCayenneExp(
            'seasonId=20242025 and seasonId<=20242025 and gameTypeId=2',
         ),
      ).toBe('gameTypeId=2 and seasonId<=20242025 and seasonId>=20242025');
   });

   test('leaves or-expressions and groups alone', () => {
      const exp = 'gameTypeId=2 and (positionCode="C" or positionCode="L")';
      expect(canonicalCayenneExp(exp)).toBe(exp);
   });

   test('returns an empty string for an empty expression', () => {
      expect(canonicalCayenneExp('  ')).toBe('');
   });
});

describe('canonicalCayenneExp or and parentheses', () => {
   test('still rewrites when `or` is only inside a quoted value', () => {
      expect(
         canonicalCayenneExp(
            'skaterFullName="Jack or Jill" and seasonId=1',
         ),
      ).toBe(
         'seasonId<=1 and seasonId>=1 and skaterFullName="Jack or Jill"',
      );
   });

   test('still rewrites when parentheses are only inside a quoted value', () => {
      expect(
         canonicalCayenneExp('teamFullName="X (Y)" and gameTypeId = 2'),
      ).toBe('gameTypeId=2 and teamFullName="X (Y)"');
   });

   test('leaves an expression with a real `or` or group unchanged', () => {
      const or = 'gameTypeId = 2 or gameTypeId = 3';
      expect(canonicalCayenneExp(or)).toBe(or);
      const group = '(gameTypeId = 2) and seasonId = 1';
      expect(canonicalCayenneExp(group)).toBe(group);
   });

   test('a real `or` after a quoted one is still found', () => {
      const exp = 'a="x or y" or b=1';
      expect(canonicalCayenneExp(exp)).toBe(exp);
   });
});

describe('canonicalCayenneExp values', () => {
   test('quotes string fields', () => {
      expect(canonicalCayenneExp('positionCode=C and gameTypeId=2')).toBe(
         'gameTypeId=2 and positionCode="C"',
      );
   });

   test('quotes isRookie, a string field with numeric values', () => {
      expect(canonicalCayenneExp('isRookie=1')).toBe('isRookie="1"');
   });

   test('unquotes numeric fields', () => {
      expect(canonicalCayenneExp('franchiseId="5" and gameTypeId=2')).toBe(
         'franchiseId=5 and gameTypeId=2',
      );
   });

   test('quotes non-numeric values of unknown fields', () => {
      expect(canonicalCayenneExp('someCode=ABC')).toBe('someCode="ABC"');
   });

   test('leaves numeric values of unknown fields alone', () => {
      expect(canonicalCayenneExp('someId=12')).toBe('someId=12');
   });
});

describe('canonicalFactCayenneExp', () => {
   test('the column types it relies on', () => {
      expect(statFieldType('goalie/summary', 'gamesPlayed')).toBe(
         'integer',
      );
      expect(statFieldType('skater/summary', 'shootingPct')).toBe(
         'decimal',
      );
      expect(statFieldType('skater/summary', 'timeOnIcePerGame')).toBe(
         'decimal',
      );
      expect(statFieldType('skater/penalties', 'timeOnIcePerGame')).toBe(
         'integer',
      );
      expect(statFieldType('skater/summary', 'notAColumn')).toBeUndefined();
   });

   test('turns > and < on whole-number columns into >= and <=', () => {
      expect(
         canonicalFactCayenneExp('gamesPlayed>20', 'goalie/summary'),
      ).toBe('gamesPlayed>=21');
      expect(
         canonicalFactCayenneExp('gamesPlayed<20', 'goalie/summary'),
      ).toBe('gamesPlayed<=19');
   });

   test('rounds fractional bounds on whole-number columns inward', () => {
      expect(
         canonicalFactCayenneExp('gamesPlayed>=20.5', 'goalie/summary'),
      ).toBe('gamesPlayed>=21');
      expect(
         canonicalFactCayenneExp('gamesPlayed<=20.5', 'goalie/summary'),
      ).toBe('gamesPlayed<=20');
      expect(
         canonicalFactCayenneExp('gamesPlayed>20.5', 'goalie/summary'),
      ).toBe('gamesPlayed>=21');
      expect(
         canonicalFactCayenneExp('gamesPlayed<20.5', 'goalie/summary'),
      ).toBe('gamesPlayed<=20');
   });

   test('handles negative bounds on whole-number columns', () => {
      expect(
         canonicalFactCayenneExp('plusMinus>-2.5', 'skater/summary'),
      ).toBe('plusMinus>=-2');
      expect(
         canonicalFactCayenneExp('plusMinus<-2.5', 'skater/summary'),
      ).toBe('plusMinus<=-3');
   });

   test('steps past a decimal bound by less than any stored value', () => {
      expect(
         canonicalFactCayenneExp('shootingPct>0.15', 'skater/summary'),
      ).toBe('shootingPct>=0.150000001');
      expect(
         canonicalFactCayenneExp('shootingPct<0.15', 'skater/summary'),
      ).toBe('shootingPct<=0.149999999');
      expect(
         canonicalFactCayenneExp('satRelative>-0.05', 'skater/percentages'),
      ).toBe('satRelative>=-0.049999999');
   });

   test('uses the column type of the report', () => {
      expect(
         canonicalFactCayenneExp('timeOnIcePerGame>1200', 'skater/summary'),
      ).toBe('timeOnIcePerGame>=1200.000000001');
      expect(
         canonicalFactCayenneExp(
            'timeOnIcePerGame>1200',
            'skater/penalties',
         ),
      ).toBe('timeOnIcePerGame>=1201');
   });

   test('leaves decimal >= and <= alone', () => {
      expect(
         canonicalFactCayenneExp('shootingPct>=0.15', 'skater/summary'),
      ).toBe('shootingPct>=0.15');
   });

   test('leaves untyped columns and unknown reports alone', () => {
      expect(canonicalFactCayenneExp('mystery>3', 'skater/summary')).toBe(
         'mystery>3',
      );
      expect(canonicalFactCayenneExp('gamesPlayed>3')).toBe(
         'gamesPlayed>3',
      );
   });

   test('drops spaces and joins several conditions', () => {
      expect(
         canonicalFactCayenneExp(
            'points > 49 and gamesPlayed >= 20',
            'skater/summary',
         ),
      ).toBe('gamesPlayed>=20 and points>=50');
   });
});

describe('factFilterError', () => {
   test('rejects = with a fractional value on a whole-number column', () => {
      const error = factFilterError('gamesPlayed=20.5', 'goalie/summary');
      expect(error).toContain('gamesPlayed');
      expect(error).toContain('whole-number');
      expect(error).toContain('truncate');
   });

   test('allows = with a whole value, however written', () => {
      expect(
         factFilterError('gamesPlayed=20', 'goalie/summary'),
      ).toBeUndefined();
      expect(
         factFilterError('gamesPlayed=20.0', 'goalie/summary'),
      ).toBeUndefined();
   });

   test('leaves decimal and untyped columns alone', () => {
      expect(
         factFilterError('shootingPct=0.15', 'skater/summary'),
      ).toBeUndefined();
      expect(
         factFilterError('mystery=1.5', 'skater/summary'),
      ).toBeUndefined();
   });

   test('leaves >= and <= to the rewrite', () => {
      expect(
         factFilterError('gamesPlayed>=20.5', 'goalie/summary'),
      ).toBeUndefined();
   });

   test('finds the condition among several', () => {
      expect(
         factFilterError(
            'wins>=3 and gamesPlayed = 20.5',
            'goalie/summary',
         ),
      ).toContain('gamesPlayed');
   });

   test('accepts no expression', () => {
      expect(factFilterError(undefined, 'goalie/summary')).toBeUndefined();
   });
});

describe('reportSort', () => {
   test('passes through a JSON sort whose items lack a property', () => {
      for (const sort of [
         '[{"direction":"DESC"}]',
         '[{"property":1}]',
         '[{"property":"points"},{}]',
      ]) {
         expect(reportSort(sort, undefined, 'playerId')).toBe(sort);
      }
   });

   test('turns a field and direction into a JSON sort with the id', () => {
      expect(JSON.parse(reportSort('points', 'desc', 'playerId'))).toEqual([
         { property: 'points', direction: 'DESC' },
         { property: 'playerId', direction: 'ASC' },
      ]);
   });

   test('defaults a plain field to ascending', () => {
      expect(JSON.parse(reportSort('wins', undefined, 'teamId'))).toEqual([
         { property: 'wins', direction: 'ASC' },
         { property: 'teamId', direction: 'ASC' },
      ]);
   });

   test('upper-cases a JSON sort and appends a missing id', () => {
      const sort = '[{"property":"points","direction":"desc"}]';
      expect(JSON.parse(reportSort(sort, undefined, 'playerId'))).toEqual([
         { property: 'points', direction: 'DESC' },
         { property: 'playerId', direction: 'ASC' },
      ]);
   });

   test('keeps an id the caller already sorts by', () => {
      const sort = '[{"property":"playerId","direction":"DESC"}]';
      expect(JSON.parse(reportSort(sort, undefined, 'playerId'))).toEqual([
         { property: 'playerId', direction: 'DESC' },
      ]);
   });

   test('sorts by the id alone when no sort is given', () => {
      expect(reportSort(undefined, undefined, 'playerId')).toBe(
         '[{"property":"playerId","direction":"ASC"}]',
      );
   });
});

describe('reportParams', () => {
   test('fills in every required parameter and drops dir', () => {
      expect(
         reportParams(
            {
               cayenneExp: 'seasonId=20242025 and gameTypeId=2',
               sort: 'points',
               dir: 'desc',
            },
            'skater',
         ),
      ).toEqual({
         cayenneExp:
            'gameTypeId=2 and seasonId<=20242025 and seasonId>=20242025',
         isAggregate: false,
         isGame: false,
         sort: '[{"property":"points","direction":"DESC"},{"property":"playerId","direction":"ASC"}]',
         start: 0,
         limit: 100,
      });
   });

   test('sorts aggregated team reports by franchiseId', () => {
      const query = reportParams({ isAggregate: true }, 'team');
      expect(query.sort).toBe(
         '[{"property":"franchiseId","direction":"ASC"}]',
      );
   });

   test('sorts team reports by teamId', () => {
      expect(reportParams({}, 'team').sort).toBe(
         '[{"property":"teamId","direction":"ASC"}]',
      );
   });

   test('drops dir when there is no sort to apply it to', () => {
      const query = reportParams({ dir: 'desc' }, 'skater');
      expect('dir' in query).toBeFalse();
      expect(query.sort).toBe(
         '[{"property":"playerId","direction":"ASC"}]',
      );
   });

   test('sends limit and start as given', () => {
      const query = reportParams({ limit: -1, start: 50 }, 'skater');
      expect(query.limit).toBe(-1);
      expect(query.start).toBe(50);
   });

   test('rewrites factCayenneExp for the report', () => {
      expect(
         reportParams(
            { factCayenneExp: 'gamesPlayed>20' },
            'goalie',
            'summary',
         ).factCayenneExp,
      ).toBe('gamesPlayed>=21');
   });

   test('drops spaces in factCayenneExp', () => {
      expect(
         reportParams({ factCayenneExp: 'gamesPlayed >= 10' }, 'goalie')
            .factCayenneExp,
      ).toBe('gamesPlayed>=10');
   });

   test('leaves factCayenneExp out when not given', () => {
      expect('factCayenneExp' in reportParams({}, 'goalie')).toBeFalse();
   });
});

describe('cayenneOperatorError', () => {
   const season = 'seasonId=20242025 and gameTypeId=2';

   test.each([
      [`${season} or gameTypeId=3`, '`or`'],
      [`${season} and positionCode in ("C","L")`, '`in`'],
      [`${season} and (positionCode="C")`, 'parentheses'],
      [
         `${season} and (positionCode="C" or positionCode="L")`,
         'parentheses or `or`',
      ],
      ['(gameTypeId=2)or(gameTypeId=3)', 'parentheses or `or`'],
   ])('names the operator in %s', (exp, named) => {
      expect(cayenneOperatorError(exp)).toStartWith(
         `cayenneExp can't use ${named}:`,
      );
   });

   test('accepts `and`, and operators inside quoted values or names', () => {
      expect(cayenneOperatorError(undefined)).toBeUndefined();
      expect(cayenneOperatorError(season)).toBeUndefined();
      expect(
         cayenneOperatorError(
            `${season} and skaterFullName="Jack or Jill (in X)" and origin=1`,
         ),
      ).toBeUndefined();
   });
});

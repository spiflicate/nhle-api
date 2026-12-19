import { describe, expect, test } from 'bun:test';
import {
   canonicalCayenneExp,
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

describe('reportSort', () => {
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

   test('sends limit and start as given', () => {
      const query = reportParams({ limit: -1, start: 50 }, 'skater');
      expect(query.limit).toBe(-1);
      expect(query.start).toBe(50);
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

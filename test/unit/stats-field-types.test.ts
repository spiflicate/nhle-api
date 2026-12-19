import { describe, expect, test } from 'bun:test';
import type { StatFieldType } from '#/api/edge-stats/field-types.ts';
import {
   reportsFromConfig,
   resultFiltersFromConfig,
} from '../../scripts/discover/sources.ts';
import {
   buildSamples,
   byKey,
   combineModes,
   compareKeys,
   literals,
   observe,
   previousTypesOf,
   resolveType,
   sampleSeasons,
} from '../../scripts/stats-field-types.ts';

describe('observe', () => {
   const typesOf = (body: string) => {
      const into = new Map<string, StatFieldType>();
      const decimals = observe(into, literals(body));
      return { into: Object.fromEntries(into), decimals };
   };

   test('a decimal point makes a decimal, even for a whole value', () => {
      expect(typesOf('{"toi":1290.0000,"gp":3}')).toEqual({
         into: { toi: 'decimal', gp: 'integer' },
         decimals: 4,
      });
   });

   test('a decimal seen anywhere wins over an earlier integer', () => {
      const into = new Map<string, StatFieldType>();
      observe(into, literals('{"a":1,"b":2}'));
      observe(into, literals('{"a":1.5,"b":3}'));
      expect(Object.fromEntries(into)).toEqual({
         a: 'decimal',
         b: 'integer',
      });
   });

   test('ignores strings, nulls and nested keys it cannot type', () => {
      expect(typesOf('{"name":"x","n":null,"gp":2}').into).toEqual({
         gp: 'integer',
      });
   });
});

describe('merging', () => {
   test('season and game rows: a decimal wins', () => {
      expect(combineModes('integer', 'decimal')).toBe('decimal');
      expect(combineModes(undefined, 'integer')).toBe('integer');
      expect(combineModes(undefined, undefined)).toBeUndefined();
   });

   test('this run beats the previous file, so decimal is not sticky', () => {
      expect(resolveType('integer', 'decimal')).toBe('integer');
      expect(resolveType('decimal', 'integer')).toBe('decimal');
   });

   test('no data this run keeps the previous type', () => {
      expect(resolveType(undefined, 'decimal')).toBe('decimal');
      expect(resolveType(undefined, undefined)).toBeUndefined();
   });
});

describe('sorting', () => {
   test('compareKeys is a total order', () => {
      expect(compareKeys('a', 'b')).toBe(-1);
      expect(compareKeys('b', 'a')).toBe(1);
      expect(compareKeys('a', 'a')).toBe(0);
      expect(
         [
            ['b', 1],
            ['a', 2],
         ].sort((x, y) =>
            byKey(x as [string, number], y as [string, number]),
         ),
      ).toEqual([
         ['a', 2],
         ['b', 1],
      ]);
   });
});

describe('sampleSeasons', () => {
   test('last finished season is the one before the newest', () => {
      const seasons = sampleSeasons({
         data: [{ seasonId: 20252026 }, { seasonId: 20262027 }],
      });
      expect(seasons).toEqual({ regular: 20252026, playoffs: 20242025 });
      expect(buildSamples(seasons).map((s) => s.season)).toEqual([
         20252026, 20242025, 20252026, 20032004,
      ]);
   });

   test.each([
      [null],
      [{}],
      [{ data: [] }],
      [{ data: [{ seasonId: '20262027' }] }],
      [{ data: [{ seasonId: 20262029 }] }],
   ])('rejects %j', (body) => {
      expect(() => sampleSeasons(body)).toThrow();
   });
});

describe('previousTypesOf', () => {
   const mod = {
      STAT_FIELD_TYPES: { gp: 'integer', toi: 'decimal' },
      STAT_FIELD_TYPE_EXCEPTIONS: {
         'skater/penalties': { toi: 'integer' },
      },
      REPORT_FIELDS: {
         'skater/summary': ['gp', 'toi'],
         'skater/penalties': ['toi'],
      },
   };

   test('applies per-report exceptions over the field default', () => {
      const types = previousTypesOf(mod);
      expect(types.get('skater/summary')).toEqual({
         gp: 'integer',
         toi: 'decimal',
      });
      expect(types.get('skater/penalties')).toEqual({ toi: 'integer' });
   });

   test('throws on a file of the wrong shape', () => {
      expect(() => previousTypesOf({})).toThrow();
      expect(() =>
         previousTypesOf({ ...mod, STAT_FIELD_TYPES: { gp: 'float' } }),
      ).toThrow();
   });
});

describe('/config readers', () => {
   const config = {
      playerReportData: {
         summary: {
            season: { resultFilters: ['gp', 'goals'] },
            game: { resultFilters: ['goals'] },
         },
      },
      goalieReportData: { saves: { season: {} } },
      teamReportData: {},
   };

   test('merge modes and key by entity/report', () => {
      expect(resultFiltersFromConfig(config)).toEqual({
         'skater/summary': ['goals', 'gp'],
         'goalie/saves': [],
      });
      expect(reportsFromConfig(config).skater).toEqual(['summary']);
   });

   test('rejects a reshaped /config', () => {
      expect(() => resultFiltersFromConfig({})).toThrow(/playerReportData/);
      expect(() =>
         resultFiltersFromConfig({
            ...config,
            teamReportData: { x: { season: { resultFilters: 'gp' } } },
         }),
      ).toThrow(/resultFilters/);
   });
});

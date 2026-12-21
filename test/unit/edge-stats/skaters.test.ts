import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { skaters } from '#/api/edge-stats/index.ts';
import { MockResponseFactory, testData } from '../../test-utils.ts';
import { expectSuccess } from '../helpers.ts';

describe('Skaters Module', () => {
   let originalFetch: typeof globalThis.fetch;
   let mockCalls: Array<string> = [];

   beforeEach(() => {
      originalFetch = globalThis.fetch;
      mockCalls = [];

      globalThis.fetch = (async (url: string) => {
         mockCalls.push(String(url));

         if (url.includes('/players')) {
            return {
               ok: true,
               json: async () =>
                  MockResponseFactory.paginatedResponse([
                     {
                        playerId: testData.playerId,
                        firstName: 'Connor',
                        lastName: 'McDavid',
                     },
                  ]),
            } as Response;
         }

         if (url.includes('/leaders/skaters')) {
            return {
               ok: true,
               json: async () =>
                  MockResponseFactory.paginatedResponse([
                     MockResponseFactory.skaterStats(),
                  ]),
            } as Response;
         }

         if (url.includes('/milestones/skaters')) {
            return {
               ok: true,
               json: async () =>
                  MockResponseFactory.paginatedResponse([
                     MockResponseFactory.skaterStats(),
                  ]),
            } as Response;
         }

         if (url.includes('/skater')) {
            return {
               ok: true,
               json: async () =>
                  MockResponseFactory.paginatedResponse([
                     MockResponseFactory.skaterStats(),
                  ]),
            } as Response;
         }

         return {
            ok: false,
            status: 404,
            json: async () => ({ error: 'Not found' }),
         } as Response;
         // biome-ignore lint/suspicious/noExplicitAny: Need to mock fetch with custom behavior
      }) as any;
   });

   afterEach(() => {
      globalThis.fetch = originalFetch;
      mockCalls = [];
   });

   test('getPlayerInfo should fetch player information', async () => {
      const result = await skaters.getPlayerInfo({}, 'en');
      expectSuccess(result);
      expect(mockCalls[0]).toContain('/en/players');
   });

   test('getLeaders should fetch skater leaders with attribute', async () => {
      const result = await skaters.getLeaders(
         'points',
         { cayenneExp: 'season=20242025 and gameType=2' },
         'en',
      );
      expectSuccess(result);
      expect(mockCalls[0]).toContain('/leaders/skaters/points');
   });

   test('getMilestones should fetch skater milestones', async () => {
      const result = await skaters.getMilestones('en');
      expectSuccess(result);
      expect(mockCalls[0]).toContain('/milestones/skaters');
   });

   test('getStats should default to the summary report', async () => {
      const result = await skaters.getStats();
      expectSuccess(result);
      expect(mockCalls[0]).toContain('/en/skater/summary?cayenneExp=');
   });

   test('getStatsWithFilters should keep every filter, in canonical order', async () => {
      await skaters.getStatsWithFilters('realtime', {
         seasonId: 20242025,
         franchiseId: 10,
      });
      const url = new URL(mockCalls[0] ?? '');
      expect(url.pathname).toEndWith('/en/skater/realtime');
      expect(url.searchParams.get('cayenneExp')).toBe(
         'franchiseId=10 and seasonId<=20242025 and seasonId>=20242025',
      );
   });

   test('getStats should send every parameter the report endpoints require', async () => {
      await skaters.getStats();
      const url = new URL(mockCalls[0] ?? '');
      expect([...url.searchParams.keys()].sort()).toEqual([
         'cayenneExp',
         'isAggregate',
         'isGame',
         'limit',
         'sort',
         'start',
      ]);
   });

   test('getStatsWithParams should fetch with custom params', async () => {
      const result = await skaters.getStatsWithParams('summary', {
         cayenneExp: 'seasonId=20232024',
      });
      expectSuccess(result);
      expect(mockCalls[0]).toContain('/skater/summary');
   });

   test('getStats rejects a fractional = on a whole-number column without fetching', async () => {
      const result = await skaters.getStats('summary', {
         cayenneExp: 'seasonId=20232024 and gameTypeId=2',
         factCayenneExp: 'gamesPlayed=20.5',
      });
      expect(result.success).toBeFalse();
      if (!result.success) {
         expect(result.error.category).toBe('VALIDATION');
         expect(result.error.message).toContain('whole-number');
      }
      expect(mockCalls).toHaveLength(0);
   });

   test('getStats still sends = with a whole value', async () => {
      const result = await skaters.getStats('summary', {
         cayenneExp: 'seasonId=20232024 and gameTypeId=2',
         factCayenneExp: 'gamesPlayed=20',
      });
      expectSuccess(result);
      expect(mockCalls).toHaveLength(1);
   });

   test('getStatsWithBuilder should accept query builder callback', async () => {
      const result = await skaters.getStatsWithBuilder('summary', (q) => ({
         cayenneExp: q.equals('seasonId', '20232024').build(),
      }));
      expectSuccess(result);
      expect(mockCalls[0]).toContain('/skater/summary');
   });

   test('getStatsWithFilters should accept high-level filters', async () => {
      const result = await skaters.getStatsWithFilters('summary', {
         seasonId: '20232024',
      });
      expectSuccess(result);
      expect(mockCalls[0]).toContain('/skater/summary');
   });

   test('getStatsWithFilters should handle sorting options', async () => {
      const result = await skaters.getStatsWithFilters(
         'summary',
         { seasonId: '20232024' },
         { sortBy: 'points', direction: 'desc' },
      );
      expectSuccess(result);
      const url = new URL(mockCalls[0] ?? '');
      expect(url.searchParams.get('sort')).toBe(
         '[{"property":"points","direction":"DESC"},{"property":"playerId","direction":"ASC"}]',
      );
      expect(url.searchParams.has('dir')).toBeFalse();
   });

   test('getStatsWithFilters should handle pagination options', async () => {
      const result = await skaters.getStatsWithFilters(
         'summary',
         { seasonId: '20232024' },
         undefined,
         { limit: 50, start: 25 },
      );
      expectSuccess(result);
      expect(mockCalls[0]).toContain('limit=50');
      expect(mockCalls[0]).toContain('start=25');
   });

   test('should support French language', async () => {
      await skaters.getPlayerInfo({}, 'fr');
      expect(mockCalls[0]).toContain('/fr/players');
   });

   test('should default to English language', async () => {
      await skaters.getPlayerInfo();
      expect(mockCalls[0]).toContain('/en/players');
   });

   test('should return paginated response structure', async () => {
      const result = await skaters.getStatsWithParams('summary', {
         cayenneExp: 'seasonId=20232024',
      });
      expectSuccess(result);
      if (result.success) {
         expect(result.data).toHaveProperty('data');
         expect(Array.isArray(result.data.data)).toBeTrue();
         expect(result.data).toHaveProperty('total');
         expect(typeof result.data.total).toBe('number');
      }
   });
});

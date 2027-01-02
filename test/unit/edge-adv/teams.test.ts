import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import * as teams from '#/api/edge-adv/teams.ts';
import { ValidationError } from '#/errors/index.ts';
import { testData } from '../../test-utils.ts';

describe('Edge-Adv Teams Module', () => {
   let originalFetch: typeof globalThis.fetch;
   let mockCalls: Array<string> = [];

   beforeEach(() => {
      originalFetch = globalThis.fetch;
      mockCalls = [];

      globalThis.fetch = (async (url: string) => {
         mockCalls.push(String(url));

         if (url.includes('edge/team')) {
            return {
               ok: true,
               json: async () => ({ ok: true }),
            } as Response;
         }

         return {
            ok: false,
            status: 404,
            json: async () => ({ error: 'Not found' }),
         } as Response;
      }) as unknown as typeof globalThis.fetch;
   });

   afterEach(() => {
      globalThis.fetch = originalFetch;
      mockCalls = [];
   });

   test('stats should fetch team detail stats', async () => {
      const result = await teams.stats(
         testData.teamId,
         testData.seasonId,
         'REG',
      );
      expect(result.success).toBeTrue();
      expect(mockCalls[0]).toContain(
         `edge/team-detail/${testData.teamId}/${testData.seasonId}/2`,
      );
   });

   test.each([59, 68] as const)('stats accepts Utah ID %i', async (id) => {
      const result = await teams.stats(id, 20252026);
      expect(result.success).toBeTrue();
      expect(mockCalls[0]).toEndWith(`edge/team-detail/${id}/20252026/2`);
   });

   test('compare should default to REG game type', async () => {
      const result = await teams.compare(
         testData.teamId,
         testData.seasonId,
      );
      expect(result.success).toBeTrue();
      expect(mockCalls[0]).toContain(
         `edge/team-comparison/${testData.teamId}/${testData.seasonId}/2`,
      );
   });

   test('leaders should fetch team landing for a season', async () => {
      const result = await teams.leaders(testData.seasonId, 'REG');
      expect(result.success).toBeTrue();
      expect(mockCalls[0]).toContain(
         `edge/team-landing/${testData.seasonId}/2`,
      );
   });

   test('shotLocation should fetch team shot location detail', async () => {
      const result = await teams.shotLocation(
         testData.teamId,
         testData.seasonId,
         'REG',
      );
      expect(result.success).toBeTrue();
      expect(mockCalls[0]).toContain('edge/team-shot-location-detail');
   });

   test('shotSpeed should fetch team shot speed detail', async () => {
      const result = await teams.shotSpeed(
         testData.teamId,
         testData.seasonId,
         'REG',
      );
      expect(result.success).toBeTrue();
      expect(mockCalls[0]).toContain('edge/team-shot-speed-detail/');
   });

   test('skatingDistance should fetch team skating distance detail', async () => {
      const result = await teams.skatingDistance(
         testData.teamId,
         testData.seasonId,
         'REG',
      );
      expect(result.success).toBeTrue();
      expect(mockCalls[0]).toContain('edge/team-skating-distance-detail/');
   });

   test('skatingSpeed should fetch team skating speed detail', async () => {
      const result = await teams.skatingSpeed(
         testData.teamId,
         testData.seasonId,
         'REG',
      );
      expect(result.success).toBeTrue();
      expect(mockCalls[0]).toContain('edge/team-skating-speed-detail/');
   });

   test('zoneTime should fetch team zone time detail', async () => {
      const result = await teams.zoneTime(
         testData.teamId,
         testData.seasonId,
         'REG',
      );
      expect(result.success).toBeTrue();
      expect(mockCalls[0]).toContain('edge/team-zone-time-details/');
   });

   test('top10.shotLocation should fetch team shot location top-10 list', async () => {
      const result = await teams.top10.shotLocation(
         testData.seasonId,
         'REG',
         'ALL',
         'G',
         'ALL',
      );
      expect(result.success).toBeTrue();
      expect(mockCalls[0]).toContain(
         'edge/team-shot-location-top-10/all/goals/all/',
      );
   });

   test('top10.shotSpeed should fetch team shot speed top-10 list', async () => {
      const result = await teams.top10.shotSpeed(
         testData.seasonId,
         'REG',
         'ALL',
         'MAX',
      );
      expect(result.success).toBeTrue();
      expect(mockCalls[0]).toContain(
         'edge/team-shot-speed-top-10/all/max/',
      );
   });

   test('top10.skatingDistance should fetch team skating distance top-10 list', async () => {
      const result = await teams.top10.skatingDistance(
         testData.seasonId,
         'REG',
         'ALL',
         'ES',
         'TOTAL',
      );
      expect(result.success).toBeTrue();
      expect(mockCalls[0]).toContain(
         'edge/team-skating-distance-top-10/all/es/total/',
      );
   });

   test('top10.skatingSpeed should fetch team skating speed top-10 list', async () => {
      const result = await teams.top10.skatingSpeed(
         testData.seasonId,
         'REG',
         'ALL',
         'TOP',
      );
      expect(result.success).toBeTrue();
      expect(mockCalls[0]).toContain(
         'edge/team-skating-speed-top-10/all/max/',
      );
   });

   test('top10.zoneTime should fetch team zone time top-10 list', async () => {
      const result = await teams.top10.zoneTime(
         testData.seasonId,
         'REG',
         'ES',
         'OZ',
      );
      expect(result.success).toBeTrue();
      expect(mockCalls[0]).toContain(
         'edge/team-zone-time-top-10/es/offensive/',
      );
   });

   test('top10 filters passed as undefined should use the defaults', async () => {
      await teams.top10.skatingDistance(
         testData.seasonId,
         'REG',
         undefined,
         undefined,
         undefined,
      );
      expect(mockCalls[0]).toContain(
         'edge/team-skating-distance-top-10/all/all/total/',
      );
   });

   test('stats should return a ValidationError for an invalid team ID', async () => {
      const result = await teams.stats(
         'invalid' as unknown as number,
         testData.seasonId,
         'REG',
      );
      expect(result.success).toBeFalse();
      if (!result.success) {
         expect(result.error).toBeInstanceOf(ValidationError);
         expect(result.error.context.endpoint).toContain('team-detail');
      }
      expect(mockCalls).toHaveLength(0);
   });
});

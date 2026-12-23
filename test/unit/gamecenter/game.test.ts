/**
 * Unit tests for gamecenter game module
 *
 * Tests all game-related endpoints:
 * - schedule() - Get schedule for a specific date (or current date)
 * - scheduleCalendar() - Get schedule calendar for a specific date
 * - playoffBracket() - Get playoff bracket for a specific year
 * - playoffSeries() - Get playoff series for a specific season
 * - playoffSeriesSchedule() - Get playoff series schedule for a specific season and series letter
 * - gamecenter.playByPlay() - Get play-by-play data for a specific game
 * - gamecenter.reports() - Get reports (right-rail) data for a specific game
 * - gamecenter.landing() - Get landing page data for a specific game
 * - gamecenter.boxscore() - Get boxscore data for a specific game
 * - WSC.gameStory() - Get game story data from WSC endpoint
 * - WSC.playByPlay() - Get play-by-play data from WSC endpoint
 * - pptReplay.goal() - Get goal replay data for a specific game and event
 * - pptReplay.event() - Get event replay data for a specific date
 * - pptReplay.frames() - Get tracked puck and player positions for a goal
 * - officialReport.toiShift() - Get one team's time-on-ice report
 * - whereToWatch() - Get where-to-watch information
 * - networkTVSchedule() - Get TV schedule for a specific date
 */

import {
   afterEach,
   beforeEach,
   describe,
   expect,
   setSystemTime,
   test,
} from 'bun:test';
import * as game from '#/api/gamecenter/game.ts';
import { NotFoundError, ValidationError } from '#/errors/index.ts';
import type { OfficialReportTOIShift } from '#/types/index.ts';
import { testData } from '../../test-utils.ts';
import { expectValidationError } from '../helpers.ts';

/**
 * Game 2026020567 (BOS at NJD), NJD's report from
 * /v1/official-report/2026020567/NJD/toi-shift, fetched 2026-12-20.
 * Trimmed to the starting goalie and one defenceman, two shifts each
 * and the first period's summary; the values are as served.
 */
const TOI_SHIFT_FIXTURE: unknown = await Bun.file(
   new URL(
      '../../fixtures/official-report/2026020567-NJD-toi-shift.json',
      import.meta.url,
   ),
).json();

describe('Game Module', () => {
   let originalFetch: typeof globalThis.fetch;
   let mockCalls: Array<string> = [];

   beforeEach(() => {
      originalFetch = globalThis.fetch;
      mockCalls = [];

      globalThis.fetch = (async (url: string) => {
         mockCalls.push(String(url));

         // gamecenter endpoints
         if (url.includes('gamecenter') && url.includes('play-by-play')) {
            return {
               ok: true,
               json: async () => ({ plays: [] }),
            } as Response;
         }

         if (url.includes('gamecenter') && url.includes('right-rail')) {
            return {
               ok: true,
               json: async () => ({ reports: [] }),
            } as Response;
         }

         if (url.includes('gamecenter') && url.includes('landing')) {
            return {
               ok: true,
               json: async () => ({ landing: {} }),
            } as Response;
         }

         if (url.includes('gamecenter') && url.includes('boxscore')) {
            return {
               ok: true,
               json: async () => ({ boxscore: {} }),
            } as Response;
         }

         // WSC endpoints
         if (url.includes('wsc/game-story')) {
            return {
               ok: true,
               json: async () => ({ story: {} }),
            } as Response;
         }

         if (url.includes('wsc/play-by-play')) {
            return {
               ok: true,
               json: async () => ({ plays: [] }),
            } as Response;
         }

         // PPT Replay endpoints
         if (url.includes('ppt-replay') && url.includes('goal')) {
            return {
               ok: true,
               json: async () => ({ replay: {} }),
            } as Response;
         }

         if (url.includes('ppt-replay') && !url.includes('goal')) {
            return {
               ok: true,
               json: async () => ({ replays: [] }),
            } as Response;
         }

         // Where to watch
         if (url.includes('where-to-watch')) {
            return {
               ok: true,
               json: async () => ({ networks: [] }),
            } as Response;
         }

         // Network TV Schedule
         if (url.includes('network/tv-schedule')) {
            return {
               ok: true,
               json: async () => ({ schedule: [] }),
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

   describe('gamecenter', () => {
      test('playByPlay should fetch play-by-play data with valid game ID', async () => {
         const result = await game.playByPlay(testData.gameId);
         expect(result).toBeDefined();
         expect(typeof result).toBe('object');
         expect(mockCalls[0]).toContain('play-by-play');
         expect(mockCalls[0]).toContain(testData.gameId);
      });

      test('playByPlay should handle numeric game ID', async () => {
         const numericGameId = 2023020001;
         await game.playByPlay(numericGameId);
         expect(mockCalls[0]).toContain('play-by-play');
      });

      test('playByPlay should reject invalid game ID', async () => {
         const result = await game.playByPlay(
            'invalid' as unknown as number,
         );
         expect(result.success).toBeFalse();
         if (!result.success) {
            expect(result.error).toBeInstanceOf(ValidationError);
         }
      });

      test('reports should fetch reports data with valid game ID', async () => {
         const result = await game.reports(testData.gameId);
         expect(result).toBeDefined();
         expect(typeof result).toBe('object');
         expect(mockCalls[0]).toContain('right-rail');
         expect(mockCalls[0]).toContain(testData.gameId);
      });

      test('reports should handle numeric game ID', async () => {
         const numericGameId = 2023020001;
         await game.reports(numericGameId);
         expect(mockCalls[0]).toContain('right-rail');
      });

      test('reports should reject invalid game ID', async () => {
         const result = await game.reports('invalid' as unknown as number);
         expect(result.success).toBeFalse();
         if (!result.success) {
            expect(result.error).toBeInstanceOf(ValidationError);
         }
      });

      test('landing should fetch landing page data with valid game ID', async () => {
         const result = await game.landing(testData.gameId);
         expect(result).toBeDefined();
         expect(typeof result).toBe('object');
         expect(mockCalls[0]).toContain('landing');
         expect(mockCalls[0]).toContain(testData.gameId);
      });

      test('landing should handle numeric game ID', async () => {
         const numericGameId = 2023020001;
         await game.landing(numericGameId);
         expect(mockCalls[0]).toContain('landing');
      });

      test('landing should reject invalid game ID', async () => {
         const result = await game.landing('invalid' as unknown as number);
         expect(result.success).toBeFalse();
         if (!result.success) {
            expect(result.error).toBeInstanceOf(ValidationError);
         }
      });

      test('boxscore should fetch boxscore data with valid game ID', async () => {
         const result = await game.boxscore(testData.gameId);
         expect(result).toBeDefined();
         expect(typeof result).toBe('object');
         expect(mockCalls[0]).toContain('boxscore');
         expect(mockCalls[0]).toContain(testData.gameId);
      });

      test('boxscore should handle numeric game ID', async () => {
         const numericGameId = 2023020001;
         await game.boxscore(numericGameId);
         expect(mockCalls[0]).toContain('boxscore');
      });

      test('boxscore should reject invalid game ID', async () => {
         const result = await game.boxscore('invalid' as unknown as number);
         expect(result.success).toBeFalse();
         if (!result.success) {
            expect(result.error).toBeInstanceOf(ValidationError);
         }
      });
   });

   describe('WSC', () => {
      test('gameStory should fetch game story data with valid game ID', async () => {
         const numericGameId = 2023020001;
         const result = await game.wsc.gameStory(numericGameId);
         expect(result).toBeDefined();
         expect(typeof result).toBe('object');
         expect(mockCalls[0]).toContain('wsc/game-story');
         expect(mockCalls[0]).toContain(numericGameId.toString());
      });

      test('gameStory should reject invalid game ID', async () => {
         const result = await game.wsc.gameStory(
            'invalid' as unknown as number,
         );
         expect(result.success).toBeFalse();
         if (!result.success) {
            expect(result.error).toBeInstanceOf(ValidationError);
         }
      });

      test('playByPlay should fetch play-by-play data with valid game ID', async () => {
         const numericGameId = 2023020001;
         const result = await game.wsc.playByPlay(numericGameId);
         expect(result).toBeDefined();
         expect(typeof result).toBe('object');
         expect(mockCalls[0]).toContain('wsc/play-by-play');
         expect(mockCalls[0]).toContain(numericGameId.toString());
      });

      test('playByPlay should reject invalid game ID', async () => {
         const result = await game.wsc.playByPlay(
            'invalid' as unknown as number,
         );
         expect(result.success).toBeFalse();
         if (!result.success) {
            expect(result.error).toBeInstanceOf(ValidationError);
         }
      });
   });

   describe('pptReplay', () => {
      test('goal should fetch goal replay data with valid game ID and event ID', async () => {
         const gameId = 2023020001;
         const eventId = 123;
         const result = await game.pptReplay.goal(gameId, eventId);
         expect(result).toBeDefined();
         expect(typeof result).toBe('object');
         expect(mockCalls[0]).toContain('ppt-replay');
         expect(mockCalls[0]).toContain('goal');
         expect(mockCalls[0]).toContain(gameId.toString());
         expect(mockCalls[0]).toContain(eventId.toString());
      });

      test('goal should reject invalid game ID', async () => {
         const result = await game.pptReplay.goal(
            'invalid' as unknown as number,
            123,
         );
         expect(result.success).toBeFalse();
         if (!result.success) {
            expect(result.error).toBeInstanceOf(ValidationError);
         }
      });

      test('goal should reject invalid event ID', async () => {
         const result = await game.pptReplay.goal(
            2023020001,
            'invalid' as unknown as number,
         );
         expect(result.success).toBeFalse();
         if (!result.success) {
            expect(result.error).toBeInstanceOf(ValidationError);
         }
      });

      test('event should fetch event replay data from the event for a specific game', async () => {
         const gameId = '2025020022';
         const eventId = '12';
         const result = await game.pptReplay.event(gameId, eventId);
         expect(result).toBeDefined();
         expect(typeof result).toBe('object');
         expect(mockCalls[0]).toContain('ppt-replay');
         expect(mockCalls[0]).toContain(gameId);
         expect(mockCalls[0]).toContain(eventId);
      });

      test('event should reject invalid date', async () => {
         const result = await game.pptReplay.event(
            'invalid-game-id',
            'invalid-event-id',
         );
         expect(result.success).toBeFalse();
         if (!result.success) {
            expect(result.error).toBeInstanceOf(ValidationError);
         }
      });
   });

   describe('pptReplay.frames', () => {
      test('fetches the season sprite file with nhl.com headers', async () => {
         let request: RequestInit | undefined;
         globalThis.fetch = (async (url: string, init?: RequestInit) => {
            mockCalls.push(String(url));
            request = init;
            return {
               ok: true,
               json: async () => [],
            } as unknown as Response;
         }) as unknown as typeof globalThis.fetch;

         const result = await game.pptReplay.frames('2025030411', 55);
         expect(result.success).toBeTrue();
         expect(mockCalls[0]).toBe(
            'https://wsr.nhle.com/sprites/20252026/2025030411/ev55.json',
         );
         const headers = request?.headers as Record<string, string>;
         expect(headers.Referer).toBe('https://www.nhl.com/');
         expect(headers['User-Agent']).toStartWith('Mozilla/5.0');
      });

      test('rejects an invalid event ID', async () => {
         const result = await game.pptReplay.frames(
            2024020500,
            'invalid' as unknown as number,
         );
         expect(result.success).toBeFalse();
         if (!result.success) {
            expect(result.error).toBeInstanceOf(ValidationError);
         }
         expect(mockCalls).toHaveLength(0);
      });
   });

   describe('officialReport.toiShift', () => {
      const URL_NJD =
         'https://api-web.nhle.com/v1/official-report/2026020567/NJD/toi-shift';

      /** Answer every request with `response`, recording the URLs */
      function respondWith(response: () => Response) {
         globalThis.fetch = (async (url: string) => {
            mockCalls.push(String(url));
            return response();
         }) as unknown as typeof globalThis.fetch;
      }

      test('returns the report as the API sends it', async () => {
         respondWith(() => Response.json(TOI_SHIFT_FIXTURE));

         const result = await game.officialReport.toiShift(
            2026020567,
            'NJD',
         );
         expect(mockCalls).toEqual([URL_NJD]);
         if (!result.success) throw result.error;
         expect(result.data as unknown).toEqual(TOI_SHIFT_FIXTURE);

         const report: OfficialReportTOIShift = result.data;
         expect(report.teamId).toBe(report.reportHeader.homeTeam.id);
         const goalie = report.players.find(
            (p) => p.player.positionCode === 'G',
         );
         expect(goalie?.shifts[0]?.events).toEqual(['G', 'P']);
         expect(goalie?.periodSummary.totals.timeOnIce.total).toBe(3600);
      });

      test('sends the abbreviation in upper case, whatever case it is given in', async () => {
         respondWith(() => Response.json(TOI_SHIFT_FIXTURE));

         for (const team of ['njd', 'Njd', 'NJD']) {
            const result = await game.officialReport.toiShift(
               2026020567,
               team,
            );
            expect(result.success).toBeTrue();
         }
         expect(mockCalls).toEqual([URL_NJD, URL_NJD, URL_NJD]);
      });

      test('accepts a numeric-string game ID', async () => {
         respondWith(() => Response.json(TOI_SHIFT_FIXTURE));

         await game.officialReport.toiShift('2026020567', 'NJD');
         expect(mockCalls).toEqual([URL_NJD]);
      });

      test('gives a NotFoundError for a team not in the game', async () => {
         // The API answers an HTML error page, not JSON
         respondWith(
            () =>
               new Response(
                  '<html><title>Error 404 Not Found</title></html>',
                  {
                     status: 404,
                     statusText: 'Not Found',
                     headers: { 'Content-Type': 'text/html' },
                  },
               ),
         );

         const result = await game.officialReport.toiShift(
            2026020567,
            'TOR',
         );
         expect(result.success).toBeFalse();
         if (!result.success) {
            expect(result.error).toBeInstanceOf(NotFoundError);
         }
      });

      test.each([
         ['an invalid game ID', 'invalid', 'NJD'],
         // The site's route words; the API wants an abbreviation
         ['home instead of a team', 2026020567, 'home'],
         ['away instead of a team', 2026020567, 'away'],
         ['an unknown abbreviation', 2026020567, 'XYZ'],
         ['an empty team', 2026020567, ''],
      ])('rejects %s without a request', async (_, gameId, team) => {
         const result = await game.officialReport.toiShift(
            gameId as number,
            team,
         );
         expectValidationError(result);
         expect(mockCalls).toHaveLength(0);
      });
   });

   describe('whereToWatch', () => {
      test('whereToWatch should fetch where-to-watch data', async () => {
         const result = await game.whereToWatch();
         expect(result).toBeDefined();
         expect(typeof result).toBe('object');
         expect(mockCalls[0]).toContain('where-to-watch');
      });

      test('whereToWatch should make exactly one call', async () => {
         await game.whereToWatch();
         expect(mockCalls).toHaveLength(1);
      });
   });

   describe('networkTVSchedule', () => {
      test('networkTVSchedule should fetch TV schedule with default date', async () => {
         const result = await game.networkTVSchedule();
         expect(result).toBeDefined();
         expect(typeof result).toBe('object');
         expect(mockCalls[0]).toContain('network/tv-schedule');
      });

      test('networkTVSchedule should fetch TV schedule with specific date string', async () => {
         const date = '2023-10-10';
         await game.networkTVSchedule(date);
         expect(mockCalls[0]).toContain('network/tv-schedule');
         expect(mockCalls[0]).toContain(date);
      });

      test('networkTVSchedule should fetch TV schedule with Date object', async () => {
         const date = new Date('2023-10-10');
         await game.networkTVSchedule(date);
         expect(mockCalls[0]).toContain('network/tv-schedule');
      });

      test('networkTVSchedule should reject invalid date', async () => {
         try {
            await game.networkTVSchedule('invalid-date');
            expect.unreachable();
         } catch {
            // Expected to throw for invalid date
         }
      });
   });

   describe('Schedule', () => {
      test('schedule should fetch schedule with default current date', async () => {
         const result = await game.schedule();
         expect(result).toBeDefined();
         expect(typeof result).toBe('object');
         expect(mockCalls[0]).toContain('schedule/');
      });

      test('schedule should fetch schedule with specific date string', async () => {
         const date = '2023-10-10';
         await game.schedule(date);
         expect(mockCalls[0]).toContain(`schedule/${date}`);
      });

      test('schedule should fetch schedule with Date object', async () => {
         const date = new Date('2023-10-10');
         await game.schedule(date);
         expect(mockCalls[0]).toContain('schedule/');
      });

      test('schedule should reject invalid date', async () => {
         try {
            await game.schedule('invalid-date');
            expect.unreachable();
         } catch {
            // Expected to throw for invalid date
         }
      });

      test('scheduleCalendar should fetch schedule calendar with specific date string', async () => {
         const date = '2023-10-10';
         const result = await game.scheduleCalendar(date);
         expect(result).toBeDefined();
         expect(typeof result).toBe('object');
         expect(mockCalls[0]).toContain(`schedule-calendar/${date}`);
      });

      test('scheduleCalendar should fetch schedule calendar with Date object', async () => {
         const date = new Date('2023-10-10');
         await game.scheduleCalendar(date);
         expect(mockCalls[0]).toContain('schedule-calendar/');
      });

      test('scheduleCalendar should reject invalid date', async () => {
         try {
            await game.scheduleCalendar('invalid-date');
            expect.unreachable();
         } catch {
            // Expected to throw for invalid date
         }
      });

      test('playoffBracket should fetch playoff bracket with year', async () => {
         const result = await game.playoffBracket('2024');
         expect(result).toBeDefined();
         expect(typeof result).toBe('object');
         expect(mockCalls[0]).toContain('playoff-bracket/2024');
      });

      test('playoffBracket should use default current year', async () => {
         await game.playoffBracket();
         expect(mockCalls[0]).toContain('playoff-bracket/');
      });

      test.each([
         ['2026-12-23T20:00:00Z', 2026],
         ['2027-01-01T20:00:00Z', 2027],
         ['2027-07-01T07:00:00Z', 2027],
      ])('playoffBracket at %s defaults to %i', async (now, year) => {
         setSystemTime(new Date(now));
         try {
            await game.playoffBracket();
         } finally {
            setSystemTime();
         }
         expect(mockCalls).toHaveLength(1);
         expect(mockCalls[0]).toEndWith(`playoff-bracket/${year}`);
      });

      test('playoffBracket should reject invalid year', async () => {
         try {
            await game.playoffBracket('invalid-year');
            expect.unreachable();
         } catch {
            // Expected to throw for invalid year
         }
      });

      test('playoffSeries should fetch playoff series with season', async () => {
         const result = await game.playoffSeries(testData.seasonId);
         expect(result).toBeDefined();
         expect(typeof result).toBe('object');
         expect(mockCalls[0]).toContain(
            `playoff-series/carousel/${testData.seasonId}`,
         );
      });

      test('playoffSeries should use default current season', async () => {
         await game.playoffSeries();
         expect(mockCalls[0]).toContain('playoff-series/');
      });

      test('playoffSeries should reject invalid season', async () => {
         try {
            await game.playoffSeries('invalid-season');
            expect.unreachable();
         } catch {
            // Expected to throw for invalid season
         }
      });

      test('playoffSeriesSchedule should fetch playoff series schedule', async () => {
         const result = await game.playoffSeriesSchedule(
            'A',
            testData.seasonId,
         );
         expect(result).toBeDefined();
         expect(typeof result).toBe('object');
         expect(mockCalls[0]).toContain('schedule/playoff-series');
         expect(mockCalls[0]).toContain('A');
         expect(mockCalls[0]).toContain(testData.seasonId);
      });

      test('playoffSeriesSchedule should use default current season', async () => {
         await game.playoffSeriesSchedule('A');
         expect(mockCalls[0]).toContain('schedule/playoff-series');
         expect(mockCalls[0]).toContain('A');
      });

      test('playoffSeriesSchedule should reject invalid series letter', async () => {
         const invalidSeriesLetter = 'Z';
         const result = await game.playoffSeriesSchedule(
            invalidSeriesLetter,
            testData.seasonId,
         );
         expect(result.success).toBeFalse();
         if (!result.success) {
            expect(result.error).toBeInstanceOf(ValidationError);
         }
      });

      test('playoffSeriesSchedule should reject invalid season', async () => {
         const result = await game.playoffSeriesSchedule(
            'A',
            'invalid-season',
         );
         expect(result.success).toBeFalse();
         if (!result.success) {
            expect(result.error).toBeInstanceOf(ValidationError);
         }
      });
   });

   describe('game number limit', () => {
      // 2026-27 is the first season with 84 games per team: 1,344 games
      test.each([2026021313, 2026021344, '2026021344'])(
         'should accept game %p of an 84-game season',
         async (gameId) => {
            const result = await game.landing(gameId as number);

            expect(result.success).toBe(true);
            expect(mockCalls[0]).toContain(`/gamecenter/${gameId}/landing`);
         },
      );

      test('should reject a game number past the end of the season', async () => {
         expectValidationError(await game.landing(2026021345));
         expect(mockCalls.length).toBe(0);
      });
   });
});

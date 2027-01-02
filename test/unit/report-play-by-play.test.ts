import { afterEach, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
   type PlayByPlayOptions,
   type PlayByPlayReport,
   playByPlay,
   type ShiftRoster,
} from '#/api/reports/index.ts';
import { parsePlayByPlay } from '#/api/reports/play-by-play.ts';
import type { APIResult } from '#/client/types.ts';
import { config } from '#/config/index.ts';
import {
   NotFoundError,
   ParseError,
   ValidationError,
} from '#/errors/index.ts';

function fixture(name: string): string {
   return readFileSync(
      new URL(`../fixtures/reports/${name}`, import.meta.url),
      'utf8',
   );
}

/**
 * PL report of 2026020494, EDM @ MIN, saved 2026-12-10, trimmed to events
 * 1-7, 22, 24, 29, 91, 284 and 285. Kept rows are unchanged.
 */
const MODERN = fixture('PL020494-trimmed.HTM');
const MODERN_GAME = 2026020494;
const MODERN_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2026020494.json'),
);

/**
 * PL report of 2010020120, EDM @ CGY (overtime and shootout), saved
 * 2026-12-10, trimmed to events 1-4, 16-18, 293-295 and 316-325. Rows of
 * this era have no `id` attribute.
 */
const LEGACY = fixture('PL020120-2010-trimmed.HTM');
const LEGACY_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2010020120.json'),
);

function parsed(
   html = MODERN,
   roster = MODERN_ROSTER,
   gameId = roster.id,
): PlayByPlayReport {
   const result = parsePlayByPlay(gameId, html, roster);
   if (!result.success) throw result.error;
   return result.data;
}

function parseError(
   html = MODERN,
   roster = MODERN_ROSTER,
   gameId = roster.id,
): string {
   const result = parsePlayByPlay(gameId, html, roster);
   expect(result.success).toBeFalse();
   if (result.success) return '';
   expect(result.error).toBeInstanceOf(ParseError);
   return result.error.message;
}

function event(report: PlayByPlayReport, eventNumber: number) {
   const found = report.events.find((e) => e.eventNumber === eventNumber);
   if (!found) throw new Error(`No event ${eventNumber}`);
   return found;
}

describe('HTML play-by-play parsing', () => {
   it('reads teams from the on-ice headings, away first', () => {
      const report = parsed();
      expect(report.gameId).toBe(MODERN_GAME);
      expect(report.source).toBe('html');
      expect(report.awayTeam).toEqual({ id: 22, abbrev: 'EDM' });
      expect(report.homeTeam).toEqual({ id: 30, abbrev: 'MIN' });
   });

   it('keeps every event row in report order, with its printed number', () => {
      const report = parsed();
      expect(report.total).toBe(13);
      expect(report.events.map((e) => e.eventNumber)).toEqual([
         1, 2, 3, 4, 5, 6, 7, 22, 24, 29, 91, 284, 285,
      ]);
   });

   it('reads a shorthanded goal with both teams on the ice', () => {
      const goal = event(parsed(), 29);
      expect(goal).toMatchObject({
         period: 1,
         strength: 'SH',
         elapsed: '04:19',
         remaining: '15:41',
         type: 'GOAL',
         description: 'EDM #21 JOSEPH(6), Wrist , Off. Zone, 17 ft.',
      });
      expect(goal.onIce.away).toHaveLength(5);
      expect(goal.onIce.away[0]).toEqual({
         playerId: 8478472,
         sweaterNumber: 21,
         position: 'R',
      });
      expect(goal.onIce.away.at(-1)).toEqual({
         playerId: 8482221,
         sweaterNumber: 27,
         position: 'G',
      });
      expect(goal.onIce.home).toHaveLength(6);
      expect(goal.onIce.home.at(-1)?.playerId).toBe(8482661);
   });

   it('gives events without a strength or players null and empty lists', () => {
      const report = parsed();
      expect(event(report, 1)).toEqual({
         eventNumber: 1,
         period: 1,
         strength: null,
         elapsed: '00:00',
         remaining: '20:00',
         type: 'PGSTR',
         description: '',
         onIce: { away: [], home: [] },
      });
      expect(event(report, 285).onIce).toEqual({ away: [], home: [] });
      expect(event(report, 91)).toMatchObject({
         strength: null,
         elapsed: '20:00',
         remaining: '00:00',
         type: 'PEND',
      });
   });

   it('reads the 2010-11 markup, overtime and the shootout', () => {
      const report = parsed(LEGACY, LEGACY_ROSTER);
      expect(report.gameId).toBe(2010020120);
      expect(report.awayTeam).toEqual({ id: 22, abbrev: 'EDM' });
      expect(report.homeTeam).toEqual({ id: 20, abbrev: 'CGY' });
      expect(report.total).toBe(20);

      const powerPlayGoal = event(report, 18);
      expect(powerPlayGoal.strength).toBe('PP');
      expect(powerPlayGoal.onIce.home[0]).toEqual({
         playerId: 8459461,
         sweaterNumber: 8,
         position: 'C',
      });

      // Overtime starts before the home team's skaters are listed.
      const overtime = event(report, 294);
      expect(overtime).toMatchObject({
         period: 4,
         remaining: '05:00',
         type: 'PSTR',
      });
      expect(overtime.onIce.away).toHaveLength(5);
      expect(overtime.onIce.home).toEqual([]);

      // In the shootout only the goalies are listed.
      const shootoutGoal = event(report, 321);
      expect(shootoutGoal).toMatchObject({ period: 5, type: 'GOAL' });
      expect(shootoutGoal.onIce).toEqual({
         away: [{ playerId: 8459140, sweaterNumber: 35, position: 'G' }],
         home: [{ playerId: 8462147, sweaterNumber: 34, position: 'G' }],
      });
      expect(event(report, 323).type).toBe('SOC');
   });

   it('reads the 2007-08 markup', () => {
      // PL report of 2007020120, NYR @ PIT, saved 2026-12-10, trimmed to
      // events 1-3, 22, 91-94, 285 and 286. Kept rows are unchanged.
      const html = fixture('PL020120-2007-trimmed.HTM');
      const roster: ShiftRoster = JSON.parse(
         fixture('roster-2007020120.json'),
      );
      const report = parsed(html, roster);
      expect(report.awayTeam).toEqual({ id: 3, abbrev: 'NYR' });
      expect(report.homeTeam).toEqual({ id: 5, abbrev: 'PIT' });
      expect(report.events.map((e) => e.eventNumber)).toEqual([
         1, 2, 3, 22, 91, 92, 93, 94, 285, 286,
      ]);
      const goal = event(report, 94);
      expect(goal).toMatchObject({ period: 2, type: 'GOAL' });
      expect(goal.onIce.away).toHaveLength(5);
      expect(goal.onIce.home).toHaveLength(6);
   });

   it('fails on an unmapped sweater number instead of guessing', () => {
      const roster = {
         ...MODERN_ROSTER,
         rosterSpots: MODERN_ROSTER.rosterSpots.filter(
            (spot) => !(spot.teamId === 22 && spot.sweaterNumber === 21),
         ),
      };
      expect(parseError(MODERN, roster)).toContain(
         'Unmapped or ambiguous sweater 21 for team 22',
      );
   });

   it('fails on an ambiguous sweater number', () => {
      const roster = {
         ...MODERN_ROSTER,
         rosterSpots: [
            ...MODERN_ROSTER.rosterSpots,
            { teamId: 22, playerId: 1, sweaterNumber: 21 },
         ],
      };
      expect(parseError(MODERN, roster)).toContain('sweater 21');
   });

   it('fails on a roster for another game or without two teams', () => {
      parseError(MODERN, MODERN_ROSTER, MODERN_GAME + 1);
      parseError(MODERN, {
         ...MODERN_ROSTER,
         homeTeam: { id: MODERN_ROSTER.awayTeam.id },
      });
   });

   it('fails on a report printed for another game', () => {
      // The header repeats on every page; one wrong page is enough.
      expect(
         parseError(MODERN.replace('Game 0494', 'Game 0495')),
      ).toContain('Play-by-Play report is not for game 2026020494');
   });

   it('fails on a truncated report', () => {
      expect(parseError(MODERN.slice(0, MODERN.length / 2))).toContain(
         'Incomplete Play-by-Play HTML',
      );
   });

   it('fails on markup it does not recognise', () => {
      const older =
         '<html><body><table><tr><td>Play By Play</td></tr></table></body></html>';
      expect(parseError(older)).toContain('Unsupported');
   });

   it('warns about an unknown strength', () => {
      const html = MODERN.replace(
         '<td class="goal + bborder" align="center">SH</td>',
         '<td class="goal + bborder" align="center">XX</td>',
      );
      expect(html).not.toBe(MODERN);
      const report = parsed(html);
      expect(report.warnings).toHaveLength(1);
      expect(report.warnings[0]).toContain('Invalid strength XX on event');
      expect(report.total).toBe(parsed().total);
   });

   it('keeps an event with a corrupted clock, with a warning (#112)', () => {
      // PL report of 2013020083, BUF @ NYI, saved 2027-01-01, trimmed to
      // events 350-352. 351 is a stray second period end.
      const report = parsed(
         fixture('PL020083-2013-trimmed.HTM'),
         JSON.parse(fixture('roster-2013020083.json')),
      );
      expect(report.warnings).toEqual([
         'Invalid clock -16:0-1 on event 351',
      ]);
      expect(
         report.events.map((e) => [e.eventNumber, e.elapsed, e.remaining]),
      ).toEqual([
         [350, '20:00', '00:00'],
         [351, null, '20:00'],
         [352, '00:00', '05:00'],
      ]);
   });

   it('warns about a clock past 20 minutes and a missing clock', () => {
      expect(parsed().warnings).toEqual([]);
      for (const clock of ['20:01', '25:00']) {
         const late = parsed(
            MODERN.replace('20:00<br>0:00', `${clock}<br>0:00`),
         );
         expect(late.warnings[0]).toContain(`Invalid clock ${clock}`);
         expect(late.events.some((e) => e.elapsed === clock)).toBeTrue();
      }
      const one = parsed(MODERN.replace('20:00<br>0:00', '20:00'));
      expect(one.warnings[0]).toContain('Invalid time 20:00');
      expect(
         one.events.filter((e) => e.elapsed === null && !e.remaining),
      ).toHaveLength(1);
   });

   it('fails on unexpected text in an on-ice cell', () => {
      const html = MODERN.replace(
         '<td align="center">R</td>',
         '<td align="center">R</td></tr><tr><td>stray</td>',
      );
      expect(parseError(html)).toContain('on-ice');
   });
});

describe('reports.playByPlay fetching', () => {
   const originalFetch = globalThis.fetch;
   const originalLogLevel = config.logLevel;
   afterEach(() => {
      globalThis.fetch = originalFetch;
      config.logLevel = originalLogLevel;
   });
   const REPORT_URL =
      'https://www.nhl.com/scores/htmlreports/20262027/PL020494.HTM';
   const PBP_URL = `https://api-web.nhle.com/v1/gamecenter/${MODERN_GAME}/play-by-play`;

   function respond(html = MODERN, reportStatus = 200, pbpStatus = 200) {
      const calls: string[] = [];
      config.logLevel = 'silent';
      globalThis.fetch = (async (url: string) => {
         calls.push(url);
         if (url.endsWith('/play-by-play'))
            return new Response(JSON.stringify(MODERN_ROSTER), {
               status: pbpStatus,
            });
         return new Response(html, { status: reportStatus });
      }) as typeof fetch;
      return calls;
   }

   it('fetches the report and the JSON roster by default', async () => {
      const calls = respond();
      const result: APIResult<PlayByPlayReport> =
         await playByPlay(MODERN_GAME);
      expect(result.success).toBeTrue();
      if (result.success) expect(result.data.total).toBe(13);
      expect(calls.sort()).toEqual([PBP_URL, REPORT_URL]);
   });

   it('reuses a supplied roster', async () => {
      const calls = respond();
      const result = await playByPlay(MODERN_GAME, {
         playByPlay: MODERN_ROSTER,
      });
      expect(result.success).toBeTrue();
      expect(calls).toEqual([REPORT_URL]);
   });

   it('returns raw HTML without the roster request', async () => {
      const calls = respond('unchanged HTML');
      const result: APIResult<string> = await playByPlay(MODERN_GAME, {
         raw: true,
         playByPlay: { ...MODERN_ROSTER, id: 0 },
      });
      expect(result).toEqual({ success: true, data: 'unchanged HTML' });
      expect(calls).toEqual([REPORT_URL]);
   });

   it('propagates an unpublished report without a roster request', async () => {
      const calls = respond(MODERN, 404);
      const result = await playByPlay(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success)
         expect(result.error).toBeInstanceOf(NotFoundError);
      expect(calls).toEqual([REPORT_URL]);
   });

   it('propagates a roster failure', async () => {
      respond(MODERN, 200, 404);
      const result = await playByPlay(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success)
         expect(result.error).toBeInstanceOf(NotFoundError);
   });

   it('names the report URL on a parse failure', async () => {
      respond('<html>not a report</html>');
      const result = await playByPlay(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success) {
         expect(result.error).toBeInstanceOf(ParseError);
         expect(result.error.context.endpoint).toBe(REPORT_URL);
      }
   });

   it('validates inputs before fetching', async () => {
      const calls = respond();
      for (const result of [
         await playByPlay(123),
         await playByPlay(MODERN_GAME, {
            playByPlay: { ...MODERN_ROSTER, id: MODERN_GAME + 1 },
         }),
         await playByPlay(MODERN_GAME, {
            raw: 'yes' as unknown as boolean,
         }),
      ]) {
         expect(result.success).toBeFalse();
         if (!result.success)
            expect(result.error).toBeInstanceOf(ValidationError);
      }
      expect(calls).toEqual([]);
   });

   it('types dynamic options as either result', async () => {
      respond();
      const options: PlayByPlayOptions = { raw: false };
      const result: APIResult<PlayByPlayReport | string> = await playByPlay(
         MODERN_GAME,
         options,
      );
      expect(result.success).toBeTrue();
   });
});

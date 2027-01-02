import { afterEach, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseEventSummary } from '#/api/reports/event-summary.ts';
import {
   type EventSummaryOptions,
   type EventSummaryPlayer,
   type EventSummaryReport,
   eventSummary,
   type ShiftRoster,
} from '#/api/reports/index.ts';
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

/*
 * All three fixtures are complete ES reports, saved 2026-12-10 from
 * https://www.nhl.com/scores/htmlreports/{season}/ES{number}.HTM and not
 * trimmed. Rosters are the `rosterSpots` of the game's JSON play-by-play.
 *
 * - 2026020494, EDM @ MIN, current markup (has a TEAM PENALTY row).
 * - 2010020120, EDM @ CGY, overtime and shootout.
 * - 2008020100, PHI @ NJD, the oldest season the parser supports.
 */
const MODERN = fixture('ES020494.HTM');
const MODERN_GAME = 2026020494;
const MODERN_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2026020494.json'),
);
const LEGACY = fixture('ES020120-2010.HTM');
const LEGACY_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2010020120.json'),
);
const OLDEST = fixture('ES020100-2008.HTM');
const OLDEST_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2008020100.json'),
);

function parsed(
   html = MODERN,
   roster = MODERN_ROSTER,
   gameId = roster.id,
): EventSummaryReport {
   const result = parseEventSummary(gameId, html, roster);
   if (!result.success) throw result.error;
   return result.data;
}

function parseError(
   html = MODERN,
   roster = MODERN_ROSTER,
   gameId = roster.id,
): string {
   const result = parseEventSummary(gameId, html, roster);
   expect(result.success).toBeFalse();
   if (result.success) return '';
   expect(result.error).toBeInstanceOf(ParseError);
   return result.error.message;
}

/** Parse a report whose figures contradict each other: data with warnings. */
function warnings(
   html = MODERN,
   roster = MODERN_ROSTER,
   gameId = roster.id,
): string {
   const list = parsed(html, roster, gameId).warnings;
   expect(list.length).toBeGreaterThan(0);
   return list.join('\n');
}

function player(
   report: EventSummaryReport,
   side: 'awayTeam' | 'homeTeam',
   sweaterNumber: number,
): EventSummaryPlayer {
   const found = report[side].players.find(
      (p) => p.sweaterNumber === sweaterNumber,
   );
   if (!found) throw new Error(`No player ${sweaterNumber}`);
   return found;
}

/** Replace the first `from` after `anchor`; fails the test if nothing changed. */
function change(
   html: string,
   anchor: string,
   from: string,
   to: string,
): string {
   const start = html.indexOf(anchor);
   expect(start).toBeGreaterThan(-1);
   const at = html.indexOf(from, start);
   expect(at).toBeGreaterThan(-1);
   return html.slice(0, at) + to + html.slice(at + from.length);
}

describe('HTML event summary parsing', () => {
   it('reads both teams, away first, with players mapped to IDs', () => {
      const report = parsed();
      expect(report.gameId).toBe(MODERN_GAME);
      expect(report.source).toBe('html');
      expect(report.awayTeam.id).toBe(22);
      expect(report.awayTeam.name).toBe('EDMONTON OILERS');
      expect(report.homeTeam.id).toBe(30);
      expect(report.homeTeam.name).toBe('MINNESOTA WILD');
      // 18 skaters + 2 goalies each
      expect(report.awayTeam.players).toHaveLength(20);
      expect(report.homeTeam.players).toHaveLength(20);
   });

   it('matches the JSON boxscore for cross-checked players', () => {
      const report = parsed();
      // JSON boxscore: McDavid 1 G, 0 A, +1, 0 PIM, 0 hits, 2 SOG, 21:59, 22 shifts, 1 GV, 1 TK, 80%
      const mcdavid = player(report, 'awayTeam', 97);
      expect(mcdavid).toMatchObject({
         playerId: 8478402,
         position: 'C',
         name: 'MCDAVID, CONNOR',
         goals: 1,
         assists: 0,
         points: 1,
         plusMinus: 1,
         penalties: 0,
         penaltyMinutes: 0,
         hits: 0,
         shots: 2,
         blockedShots: 0,
         giveaways: 1,
         takeaways: 1,
         faceoffsWon: 4,
         faceoffsLost: 1,
         faceoffPct: 80,
      });
      expect(mcdavid.toi).toEqual({
         total: '21:59',
         shifts: 22,
         average: '00:59',
         powerPlay: '01:49',
         shorthanded: '00:54',
         evenStrength: '19:16',
      });
      // Eriksson Ek: 2 PIM, 17:47, 21 shifts, 52.6% faceoffs
      const ek = player(report, 'homeTeam', 14);
      expect(ek).toMatchObject({
         playerId: 8478493,
         penalties: 1,
         penaltyMinutes: 2,
         plusMinus: -2,
         faceoffsWon: 10,
         faceoffsLost: 9,
         faceoffPct: 53,
      });
      expect(ek.toi?.total).toBe('17:47');
      // Bouchard: +2, 2 PIM, 1 hit, 3 SOG, 1 BS, 26 shifts
      expect(player(report, 'awayTeam', 2)).toMatchObject({
         playerId: 8480803,
         plusMinus: 2,
         penaltyMinutes: 2,
         hits: 1,
         shots: 3,
         blockedShots: 1,
         attemptsBlocked: 3,
      });
   });

   it('reads blanks as zero and goalies without time on ice', () => {
      const report = parsed();
      const frederic = player(report, 'awayTeam', 10);
      expect(frederic.plusMinus).toBe(0);
      expect(frederic.faceoffPct).toBeNull();
      const [levi, jarry] = report.awayTeam.players.slice(-2);
      expect(levi).toMatchObject({
         sweaterNumber: 27,
         position: 'G',
         toi: null,
         goals: 0,
      });
      expect(jarry?.sweaterNumber).toBe(35);
      expect(player(report, 'homeTeam', 30).giveaways).toBe(1);
   });

   it('gives no time on ice for a skater without a shift, printed as 00:00 with a blank average', () => {
      // As 2007020051 prints #10 BOCHENSKI
      let html = change(MODERN, 'FREDERIC, TRENT', '>09:35<', '>00:00<');
      html = change(html, 'FREDERIC, TRENT', '>14<', '>&nbsp;<');
      html = change(html, 'FREDERIC, TRENT', '>00:41<', '>&nbsp;<');
      html = change(html, 'FREDERIC, TRENT', '>00:16<', '>00:00<');
      html = change(html, 'FREDERIC, TRENT', '>09:19<', '>00:00<');
      expect(player(parsed(html), 'awayTeam', 10).toi).toBeNull();
   });

   it('fails on a blank average for a skater with ice time', () => {
      const html = change(MODERN, 'FREDERIC, TRENT', '>00:41<', '>&nbsp;<');
      const result = parseEventSummary(MODERN_GAME, html, MODERN_ROSTER);
      expect(result.success).toBeFalse();
      if (!result.success)
         expect(result.error.message).toContain('Invalid average shift');
   });

   it('reads totals, the team penalty row and the summaries', () => {
      const { awayTeam, homeTeam } = parsed();
      expect(awayTeam.teamPenalty).toEqual({
         penalties: 1,
         penaltyMinutes: 2,
      });
      expect(homeTeam.teamPenalty).toBeNull();
      expect(awayTeam.totals).toMatchObject({
         goals: 5,
         assists: 6,
         points: 11,
         plusMinus: 18,
         penalties: 3,
         penaltyMinutes: 6,
         shots: 32,
         hits: 22,
         faceoffsWon: 24,
         faceoffsLost: 26,
         faceoffPct: 48,
      });
      expect(awayTeam.shotsSummary).toEqual({
         ev: { goals: 3, shots: 24 },
         pp: { goals: 1, shots: 5 },
         sh: { goals: 1, shots: 3 },
         total: { goals: 5, shots: 32 },
      });
      // Blank strengths are 0-0
      expect(homeTeam.shotsSummary.sh).toEqual({ goals: 0, shots: 0 });
      expect(awayTeam.faceoffSummary.ev).toEqual({
         won: 22,
         total: 46,
         pct: 48,
      });
   });

   it('reads a 2010-11 report (overtime and shootout)', () => {
      const report = parsed(LEGACY, LEGACY_ROSTER);
      expect(report.awayTeam.name).toBe('EDMONTON OILERS');
      expect(report.homeTeam.name).toBe('CALGARY FLAMES');
      // Shootout goals are not in the report: 4 each, JSON score is 4-5
      expect(report.awayTeam.totals.goals).toBe(4);
      expect(report.homeTeam.totals.goals).toBe(4);
      const paajarvi = player(report, 'awayTeam', 91);
      expect(paajarvi).toMatchObject({
         playerId: 8475175,
         goals: 1,
         assists: 1,
         points: 2,
         plusMinus: 2,
         penaltyMinutes: 2,
      });
      expect(paajarvi.toi?.total).toBe('17:16');
      expect(report.awayTeam.teamPenalty).toBeNull();
   });

   it('reads a 2008-09 report, the oldest supported', () => {
      const report = parsed(OLDEST, OLDEST_ROSTER);
      expect(report.awayTeam).toMatchObject({
         id: 4,
         name: 'PHILADELPHIA FLYERS',
      });
      expect(report.homeTeam.id).toBe(1);
      expect(player(report, 'awayTeam', 9)).toMatchObject({
         playerId: 8470105,
         plusMinus: 1,
         penalties: 1,
         penaltyMinutes: 2,
         faceoffsWon: 0,
         faceoffsLost: 1,
         faceoffPct: 0,
      });
      // Goalie assist
      expect(player(report, 'awayTeam', 43)).toMatchObject({
         position: 'G',
         assists: 1,
         points: 1,
         giveaways: 2,
      });
      expect(report.homeTeam.faceoffSummary.sh.pct).toBe(50);
   });
});

describe('HTML event summary errors', () => {
   it('fails on truncated HTML', () => {
      expect(parseError(MODERN.slice(0, 20000))).toContain('Incomplete');
   });

   it('fails on markup it does not know', () => {
      const older =
         '<html><body><table><tr><td>Event Summary</td></tr><tr><td>Game 0494</td></tr></table></body></html>';
      expect(parseError(older)).toContain('Unsupported');
      // The 2005-2007 reports have a goaltender summary, not a shots summary
      expect(
         parseError(
            MODERN.replace(
               'SHOTS SUMMARY (Goals-Shots On Goal)',
               'GOALTENDER SUMMARY',
            ),
         ),
      ).toContain('Unsupported');
   });

   it('fails on a bad value', () => {
      expect(
         parseError(change(MODERN, 'MCDAVID', '>21:59<', '>2x:59<')),
      ).toContain('Invalid time on ice');
      expect(
         parseError(change(MODERN, 'MCDAVID', '>+1<', '>~1<')),
      ).toContain('Invalid plus/minus');
   });

   it('fails when a player row has the wrong number of cells', () => {
      const html = change(
         MODERN,
         'MCDAVID',
         '<td align="center" class="rborder + bborder">1</td>',
         '',
      );
      expect(parseError(html)).toContain('expected 25');
   });

   it('fails on an unknown position', () => {
      const html = change(
         MODERN,
         '>97<',
         '<td align="center" class="bborder + rborder">C</td>',
         '<td align="center" class="bborder + rborder">Q</td>',
      );
      expect(parseError(html)).toContain('Invalid position Q');
   });

   it('warns when a player total does not add up', () => {
      // Points no longer goals + assists
      expect(warnings(change(MODERN, 'MCDAVID', '>1<', '>2<'))).toContain(
         "Points don't add up",
      );
      // Time on ice no longer the sum of its parts
      expect(
         warnings(change(MODERN, 'MCDAVID', '>19:16<', '>19:17<')),
      ).toContain("Time on ice doesn't add up");
      // Faceoff % no longer matches
      expect(warnings(change(MODERN, 'MCDAVID', '>80<', '>81<'))).toContain(
         "Faceoff % doesn't match",
      );
   });

   it('warns when the team totals do not add up to the rows', () => {
      // The team penalty row is part of the penalty total
      const html = change(MODERN, 'TEAM PENALTY', '>1<', '>2<');
      expect(warnings(html)).toContain("penalties don't add up");
   });

   it('warns when the summaries disagree with the totals', () => {
      const html = change(MODERN, 'SHOTS SUMMARY', '>5-32<', '>5-33<');
      expect(warnings(html)).toContain("Strength totals don't add up");
   });

   it('warns about a faceoff summary percentage that does not match', () => {
      const html = change(
         MODERN,
         'FACE-OFF SUMMARY',
         '>22-46/48%<',
         '>22-46/49%<',
      );
      expect(warnings(html)).toContain(
         "Percentage 49% doesn't match 22-46 in the faceoff summary",
      );
   });

   it('warns about impossible figures and returns them as printed', () => {
      const shots = parsed(
         change(MODERN, 'SHOTS SUMMARY', '>5-32<', '>33-32<'),
      );
      expect(shots.warnings.join()).toContain('More goals than shots');
      expect(JSON.stringify(shots)).toContain('{"goals":33,"shots":32}');
      const faceoffs = parsed(
         change(MODERN, 'FACE-OFF SUMMARY', '>22-46/48%<', '>47-46/102%<'),
      );
      expect(faceoffs.warnings.join()).toContain('More won than taken');
      expect(JSON.stringify(faceoffs)).toContain(
         '{"won":47,"total":46,"pct":102}',
      );
      const percent = parsed(change(MODERN, 'MCDAVID', '>80<', '>180<'));
      expect(percent.warnings.join()).toContain("Faceoff % doesn't match");
      expect(player(percent, 'awayTeam', 97).faceoffPct).toBe(180);
   });

   it('fails on an unmapped sweater number', () => {
      const roster: ShiftRoster = {
         ...MODERN_ROSTER,
         rosterSpots: MODERN_ROSTER.rosterSpots.filter(
            (s) => !(s.teamId === 22 && s.sweaterNumber === 97),
         ),
      };
      expect(parseError(MODERN, roster)).toContain(
         'Unmapped or ambiguous sweater 97 for team 22',
      );
   });

   it('fails on an ambiguous sweater number', () => {
      const roster: ShiftRoster = {
         ...MODERN_ROSTER,
         rosterSpots: [
            ...MODERN_ROSTER.rosterSpots,
            { teamId: 22, playerId: 1, sweaterNumber: 97 },
         ],
      };
      expect(parseError(MODERN, roster)).toContain('ambiguous sweater 97');
   });

   it('fails on a roster of another game', () => {
      expect(
         parseError(
            MODERN,
            { ...MODERN_ROSTER, id: MODERN_GAME + 1 },
            MODERN_GAME,
         ),
      ).toContain('Invalid game-specific roster');
      expect(parseError(MODERN, LEGACY_ROSTER, MODERN_GAME)).toContain(
         'Invalid game-specific roster',
      );
   });

   it('fails on a report of another game', () => {
      const roster = { ...MODERN_ROSTER, id: MODERN_GAME + 1 };
      expect(parseError(MODERN, roster)).toContain('not for game');
   });

   it('fails when the home and away teams are swapped', () => {
      const html = change(
         MODERN,
         'EDMONTON OILERS<br>Game',
         'Away Game',
         'Home Game',
      );
      expect(parseError(html)).toContain('not printed as the Away team');
   });
});

describe('reports.eventSummary fetching', () => {
   const originalFetch = globalThis.fetch;
   const originalLogLevel = config.logLevel;
   afterEach(() => {
      globalThis.fetch = originalFetch;
      config.logLevel = originalLogLevel;
   });
   const REPORT_URL =
      'https://www.nhl.com/scores/htmlreports/20262027/ES020494.HTM';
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
      const result: APIResult<EventSummaryReport> =
         await eventSummary(MODERN_GAME);
      expect(result.success).toBeTrue();
      if (result.success)
         expect(result.data.awayTeam.players).toHaveLength(20);
      expect(calls.sort()).toEqual([PBP_URL, REPORT_URL]);
   });

   it('reuses a supplied roster', async () => {
      const calls = respond();
      const result = await eventSummary(MODERN_GAME, {
         playByPlay: MODERN_ROSTER,
      });
      expect(result.success).toBeTrue();
      expect(calls).toEqual([REPORT_URL]);
   });

   it('returns raw HTML without the roster request', async () => {
      const calls = respond('unchanged HTML');
      const result: APIResult<string> = await eventSummary(MODERN_GAME, {
         raw: true,
         playByPlay: { ...MODERN_ROSTER, id: 0 },
      });
      expect(result).toEqual({ success: true, data: 'unchanged HTML' });
      expect(calls).toEqual([REPORT_URL]);
   });

   it('propagates an unpublished report without a roster request', async () => {
      const calls = respond(MODERN, 404);
      const result = await eventSummary(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success)
         expect(result.error).toBeInstanceOf(NotFoundError);
      expect(calls).toEqual([REPORT_URL]);
   });

   it('propagates a roster failure', async () => {
      respond(MODERN, 200, 404);
      const result = await eventSummary(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success)
         expect(result.error).toBeInstanceOf(NotFoundError);
   });

   it('names the report URL on a parse failure', async () => {
      respond('<html>not a report</html>');
      const result = await eventSummary(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success) {
         expect(result.error).toBeInstanceOf(ParseError);
         expect(result.error.context.endpoint).toBe(REPORT_URL);
      }
   });

   it('validates inputs before fetching', async () => {
      const calls = respond();
      for (const result of [
         await eventSummary(123),
         await eventSummary(MODERN_GAME, {
            playByPlay: { ...MODERN_ROSTER, id: MODERN_GAME + 1 },
         }),
         await eventSummary(MODERN_GAME, {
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
      const options: EventSummaryOptions = { raw: false };
      const result: APIResult<EventSummaryReport | string> =
         await eventSummary(MODERN_GAME, options);
      expect(result.success).toBeTrue();
   });
});

describe('HTML event summary warnings', () => {
   it('has none for a consistent report', () => {
      expect(parsed().warnings).toEqual([]);
   });
});

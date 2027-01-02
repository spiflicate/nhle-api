import { afterEach, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseFaceoffSummary } from '#/api/reports/faceoff-summary.ts';
import { faceoffZones } from '#/api/reports/faceoffs.ts';
import {
   type FaceoffSummaryOptions,
   type FaceoffSummaryReport,
   faceoffSummary,
   type ShiftRoster,
} from '#/api/reports/index.ts';
import { runCheckedParser } from '#/api/reports/warnings.ts';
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
 * Fixtures are complete FS reports saved from www.nhl.com on 2026-12-10,
 * unchanged (none was trimmed). Rosters are the `rosterSpots` of the JSON
 * play-by-play of the same game.
 *
 * - FS020494.HTM: 2026020494, EDM @ MIN, regulation.
 * - FS020120-2010.HTM: 2010020120, EDM @ CGY, 2010-11 (the oldest supported
 *   season), overtime period printed `OT`, then a shootout.
 * - FS030184-playoff.HTM: 2025030184, EDM @ ANA playoff overtime, period
 *   printed `4`.
 * - FS020004-2020.HTM: 2020020004, VAN @ EDM, with an empty-net faceoff
 *   the report counts as 5v4.
 *
 * The expected counts below were also compared with the faceoffs of the JSON
 * play-by-play (player x zone, team x zone x strength x period) and agree.
 */
const MODERN = fixture('FS020494.HTM');
const MODERN_GAME = 2026020494;
const MODERN_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2026020494.json'),
);
const LEGACY = fixture('FS020120-2010.HTM');
const LEGACY_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2010020120.json'),
);
/** FS report of 2007020120, saved 2026-12-10, whole: the oldest markup checked. */
const OLDEST = fixture('FS020120-2007.HTM');
const OLDEST_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2007020120.json'),
);
const PLAYOFF = fixture('FS030184-playoff.HTM');
const PLAYOFF_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2025030184.json'),
);
const EMPTY_NET = fixture('FS020004-2020.HTM');
const EMPTY_NET_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2020020004.json'),
);

const rec = (won: number, total: number) => ({
   won,
   lost: total - won,
   total,
});

function parsed(
   html = MODERN,
   roster = MODERN_ROSTER,
   gameId = roster.id,
): FaceoffSummaryReport {
   const result = parseFaceoffSummary(gameId, html, roster);
   if (!result.success) throw result.error;
   return result.data;
}

function parseError(
   html = MODERN,
   roster = MODERN_ROSTER,
   gameId = roster.id,
): string {
   const result = parseFaceoffSummary(gameId, html, roster);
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

/** Replace text that must be present exactly where expected. */
function edit(html: string, from: string | RegExp, to: string): string {
   const result = html.replace(from, to);
   expect(result).not.toBe(html);
   return result;
}

function player(
   report: FaceoffSummaryReport,
   side: 'away' | 'home',
   n: number,
) {
   const found = report[`${side}Team`].players.find(
      (p) => p.sweaterNumber === n,
   );
   if (!found) throw new Error(`No player ${n}`);
   return found;
}

describe('HTML faceoff summary parsing', () => {
   it('reads teams away first, with IDs from the roster', () => {
      const report = parsed();
      expect(report.gameId).toBe(MODERN_GAME);
      expect(report.source).toBe('html');
      expect(report.awayTeam.id).toBe(22);
      expect(report.awayTeam.name).toBe('EDMONTON OILERS');
      expect(report.homeTeam.id).toBe(30);
      expect(report.homeTeam.name).toBe('MINNESOTA WILD');
   });

   it('reads the team period table as won, lost and total', () => {
      const { awayTeam, homeTeam } = parsed();
      expect(awayTeam.periods.map((p) => p.period)).toEqual([1, 2, 3]);
      expect(awayTeam.periods[0]).toEqual({
         period: 1,
         ev: rec(3, 11),
         pp: rec(0, 1),
         sh: rec(1, 2),
         total: rec(4, 14),
      });
      // Blank cells are no faceoffs
      expect(awayTeam.periods[2]?.pp).toEqual(rec(0, 0));
      expect(awayTeam.periodTotals).toEqual({
         ev: rec(22, 46),
         pp: rec(1, 2),
         sh: rec(1, 2),
         total: rec(24, 50),
      });
      expect(homeTeam.periodTotals.total).toEqual(rec(26, 50));
   });

   it('reads the team strength by zone table', () => {
      const { awayTeam } = parsed();
      expect(awayTeam.strengths.map((s) => s.strength)).toEqual([
         '5v5',
         '4v5',
         '5v4',
         '4v4',
      ]);
      expect(awayTeam.strengths[0]).toEqual({
         strength: '5v5',
         offensive: rec(9, 18),
         defensive: rec(6, 13),
         neutral: rec(5, 11),
         total: rec(20, 42),
      });
      expect(awayTeam.totals).toEqual({
         offensive: rec(10, 20),
         defensive: rec(8, 17),
         neutral: rec(6, 13),
         total: rec(24, 50),
      });
   });

   it('maps players to IDs and reads their zone rows (cross-checked)', () => {
      const report = parsed();
      expect(report.awayTeam.players).toHaveLength(7);
      expect(report.homeTeam.players).toHaveLength(4);
      const mcdavid = player(report, 'away', 97);
      expect(mcdavid.playerId).toBe(8478402);
      expect(mcdavid.position).toBe('C');
      expect(mcdavid.name).toBe('MCDAVID, CONNOR');
      expect(mcdavid.totals).toEqual({
         offensive: rec(0, 0),
         defensive: rec(0, 0),
         neutral: rec(4, 5),
         total: rec(4, 5),
      });
      const draisaitl = player(report, 'away', 29);
      expect(draisaitl.playerId).toBe(8477934);
      expect(draisaitl.strengths.map((s) => s.strength)).toEqual([
         '4v5',
         '5v5',
         '5v4',
         '4v4',
      ]);
      expect(draisaitl.totals.total).toEqual(rec(9, 14));
      expect(draisaitl.totals.offensive).toEqual(rec(5, 7));
      expect(player(report, 'home', 14).name).toBe('ERIKSSON EK, JOEL');
      expect(player(report, 'home', 14).totals.total).toEqual(rec(10, 19));
   });

   it('reads the 2010-11 markup with the overtime period printed OT', () => {
      const report = parsed(LEGACY, LEGACY_ROSTER);
      expect(report.awayTeam.name).toBe('EDMONTON OILERS');
      expect(report.homeTeam.name).toBe('CALGARY FLAMES');
      expect(report.awayTeam.periods.map((p) => p.period)).toEqual([
         1, 2, 3, 4,
      ]);
      expect(report.awayTeam.periods[3]?.total).toEqual(rec(2, 3));
      expect(report.awayTeam.totals.total).toEqual(rec(25, 57));
      expect(report.homeTeam.totals.total).toEqual(rec(32, 57));
      expect(report.awayTeam.strengths.map((s) => s.strength)).toEqual([
         '4v4',
         '4v5',
         '5v4',
         '5v5',
      ]);
      expect(player(report, 'away', 10).totals.total).toEqual(rec(14, 25));
   });

   it('reads a numbered playoff overtime period', () => {
      const report = parsed(PLAYOFF, PLAYOFF_ROSTER);
      expect(report.awayTeam.periods.map((p) => p.period)).toEqual([
         1, 2, 3, 4,
      ]);
      expect(report.awayTeam.periods[3]?.total).toEqual(rec(1, 3));
      expect(report.homeTeam.name).toBe('ANAHEIM DUCKS');
   });

   it('keeps the empty-net faceoff in the 5v4 row as printed', () => {
      const report = parsed(EMPTY_NET, EMPTY_NET_ROSTER);
      expect(report.awayTeam.name).toBe('VANCOUVER CANUCKS');
      expect(
         report.homeTeam.strengths.find((s) => s.strength === '5v4')?.total,
      ).toEqual(rec(5, 7));
      expect(
         report.homeTeam.strengths.map((s) => s.strength),
      ).not.toContain('6v4' as never);
   });

   it('reads the 2007-08 markup', () => {
      const report = parsed(OLDEST, OLDEST_ROSTER);
      expect(report.gameId).toBe(2007020120);
      expect(report.warnings).toEqual([]);
      expect(report.awayTeam.totals.total.total).toBe(
         report.homeTeam.totals.total.total,
      );
      expect(report.awayTeam.players.length).toBeGreaterThan(0);
   });
});

describe('HTML faceoff summary failures', () => {
   it('fails on a truncated report', () => {
      expect(parseError(MODERN.slice(0, MODERN.length - 400))).toContain(
         'Incomplete',
      );
      expect(parseError('')).toContain('Incomplete');
   });

   it('fails on markup it does not recognise', () => {
      expect(
         parseError(
            '<html><body><table><tr><td>Hello</td></tr></table></body></html>',
         ),
      ).toContain('Unsupported Faceoff Summary format');
      expect(parseError(edit(MODERN, '>Per<', '>Period<'))).toContain(
         'Unsupported Faceoff Summary format',
      );
   });

   it('fails on a figure it cannot read', () => {
      expect(parseError(edit(MODERN, '3-11/27%', '3 of 11'))).toContain(
         'Invalid faceoff figure',
      );
   });

   it('warns about more faceoffs won than taken, as printed', () => {
      const report = parsed(edit(MODERN, '3-11/27%', '12-11/109%'));
      expect(report.warnings.join()).toContain(
         'More won than taken: 12-11',
      );
      expect(JSON.stringify(report)).toContain(
         '{"won":12,"lost":0,"total":11}',
      );
   });

   it('warns when a printed percentage is wrong', () => {
      expect(warnings(edit(MODERN, '3-11/27%', '3-11/28%'))).toContain(
         "doesn't match",
      );
   });

   it('warns when a row does not add up to its total', () => {
      // EV 3-11 + PP 0-1 + SH 1-2 would be 4-14
      expect(warnings(edit(MODERN, '4-14/29%', '5-14/36%'))).toContain(
         'do not add up',
      );
   });

   it('warns when periods do not add up to TOT', () => {
      expect(warnings(edit(MODERN, '22-46/48%', '23-46/50%'))).toContain(
         'do not add up',
      );
   });

   it('warns when a player row does not add up', () => {
      // Dickinson's 5v5 zones: 1-3 + 1-3 + 1-2 = 3-8
      expect(warnings(edit(MODERN, '3-8/38%', '4-8/50%'))).toContain(
         'do not add up',
      );
   });

   it('warns when players do not add up to the team', () => {
      const start = MODERN.indexOf('DACH, COLTON');
      const end = MODERN.indexOf('MICHAELS, OWEN');
      const changed =
         MODERN.slice(0, start) +
         MODERN.slice(start, end).replaceAll('0-1/0%', '1-1/100%') +
         MODERN.slice(end);
      expect(warnings(changed)).toContain(
         'Players do not add up to the team total',
      );
   });

   it('puts period rows printed out of order (1, 3, 2, OT) in order', () => {
      // 2007021076, saved 2026-12-22, whole
      const report = parsed(
         fixture('FS021076-2007-period-order.HTM'),
         JSON.parse(fixture('roster-2007021076.json')),
      );
      expect(report.warnings).toEqual([]);
      expect(
         report.awayTeam.periods.map((p) => [p.period, p.total]),
      ).toEqual([
         [1, rec(9, 16)],
         [2, rec(9, 21)],
         [3, rec(11, 19)],
         [4, rec(1, 4)],
      ]);
      expect(report.homeTeam.periods.map((p) => p.period)).toEqual([
         1, 2, 3, 4,
      ]);
   });

   it('does not blame zones that add up when one has more won than taken', () => {
      const result = runCheckedParser('test', () =>
         faceoffZones(
            ['2-1/200%', '0-1/0%', '', '2-2/100%'],
            /^(\d+)-(\d+)\/(\d+)%$/,
            'a row',
         ),
      );
      expect(result.success && result.data.warnings).toEqual([
         'More won than taken: 2-1 in a row',
      ]);
   });

   it('fails on a repeated period', () => {
      expect(parseError(edit(MODERN, />3<\/td>/, '>2</td>'))).toContain(
         'Unexpected period "2"',
      );
   });

   it('fails on an unexpected period or strength label', () => {
      expect(parseError(edit(MODERN, />3<\/td>/, '>4</td>'))).toContain(
         'Unexpected period',
      );
      expect(parseError(edit(MODERN, '>4v4<', '>4x4<'))).toContain(
         'Invalid strength',
      );
   });

   it('fails when team headings do not match the game header', () => {
      expect(
         parseError(
            edit(
               MODERN,
               /border" width="50%">MINNESOTA WILD/,
               'border" width="50%">MINNESOTA WILDS',
            ),
         ),
      ).toContain('do not match');
   });

   it('fails on an unmapped sweater number instead of guessing', () => {
      const roster: ShiftRoster = {
         ...MODERN_ROSTER,
         rosterSpots: MODERN_ROSTER.rosterSpots.filter(
            (s) => !(s.teamId === 22 && s.sweaterNumber === 97),
         ),
      };
      expect(parseError(MODERN, roster)).toBe(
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

   it('fails on a roster for another game or without two teams', () => {
      expect(parseError(MODERN, LEGACY_ROSTER, MODERN_GAME)).toBe(
         'Invalid game-specific roster',
      );
      expect(
         parseError(MODERN, {
            ...MODERN_ROSTER,
            homeTeam: MODERN_ROSTER.awayTeam,
         }),
      ).toBe('Invalid game-specific roster');
      // The right game's roster, but the other game's report
      expect(parseError(LEGACY, MODERN_ROSTER)).toContain(
         'Faceoff Summary report is not for game 2026020494',
      );
   });
});

describe('reports.faceoffSummary fetching', () => {
   const originalFetch = globalThis.fetch;
   const originalLogLevel = config.logLevel;
   afterEach(() => {
      globalThis.fetch = originalFetch;
      config.logLevel = originalLogLevel;
   });
   const REPORT_URL =
      'https://www.nhl.com/scores/htmlreports/20262027/FS020494.HTM';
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
      const result: APIResult<FaceoffSummaryReport> =
         await faceoffSummary(MODERN_GAME);
      expect(result.success).toBeTrue();
      if (result.success)
         expect(result.data.awayTeam.totals.total).toEqual(rec(24, 50));
      expect(calls.sort()).toEqual([PBP_URL, REPORT_URL]);
   });

   it('reuses a supplied roster', async () => {
      const calls = respond();
      const result = await faceoffSummary(MODERN_GAME, {
         playByPlay: MODERN_ROSTER,
      });
      expect(result.success).toBeTrue();
      expect(calls).toEqual([REPORT_URL]);
   });

   it('returns raw HTML without the roster request', async () => {
      const calls = respond('unchanged HTML');
      const result: APIResult<string> = await faceoffSummary(MODERN_GAME, {
         raw: true,
         playByPlay: { ...MODERN_ROSTER, id: 0 },
      });
      expect(result).toEqual({ success: true, data: 'unchanged HTML' });
      expect(calls).toEqual([REPORT_URL]);
   });

   it('propagates an unpublished report without a roster request', async () => {
      const calls = respond(MODERN, 404);
      const result = await faceoffSummary(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success)
         expect(result.error).toBeInstanceOf(NotFoundError);
      expect(calls).toEqual([REPORT_URL]);
   });

   it('propagates a roster failure', async () => {
      respond(MODERN, 200, 404);
      const result = await faceoffSummary(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success)
         expect(result.error).toBeInstanceOf(NotFoundError);
   });

   it('names the report URL on a parse failure', async () => {
      respond('<html>not a report</html>');
      const result = await faceoffSummary(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success) {
         expect(result.error).toBeInstanceOf(ParseError);
         expect(result.error.context.endpoint).toBe(REPORT_URL);
      }
   });

   it('validates inputs before fetching', async () => {
      const calls = respond();
      for (const result of [
         await faceoffSummary(123),
         await faceoffSummary(MODERN_GAME, {
            playByPlay: { ...MODERN_ROSTER, id: MODERN_GAME + 1 },
         }),
         await faceoffSummary(MODERN_GAME, {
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
      const options: FaceoffSummaryOptions = { raw: false };
      const result: APIResult<FaceoffSummaryReport | string> =
         await faceoffSummary(MODERN_GAME, options);
      expect(result.success).toBeTrue();
   });
});

describe('HTML faceoff summary warnings', () => {
   it('has none for a consistent report', () => {
      expect(parsed().warnings).toEqual([]);
   });
});

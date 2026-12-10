import { afterEach, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { parseFaceoffComparison } from '#/api/reports/faceoff-comparison.ts';
import {
   type FaceoffComparisonOptions,
   type FaceoffComparisonReport,
   faceoffComparison,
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

/**
 * FC report of 2026020494, EDM @ MIN, saved 2026-12-10. Complete and
 * unchanged. Roster from that game's JSON play-by-play (rosterSpots only).
 */
const MODERN = fixture('FC020494.HTM');
const MODERN_GAME = 2026020494;
const MODERN_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2026020494.json'),
);

/** FC report of 2010020120, EDM @ CGY (overtime), saved 2026-12-10, unchanged. */
const MID = fixture('FC020120-2010.HTM');
const MID_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2010020120.json'),
);

/**
 * FC report of 2007020120, NYR @ PIT, the oldest season read, saved
 * 2026-12-10, unchanged. The JSON play-by-play of that season has no
 * faceoffs, so its values could not be cross-checked.
 */
const OLDEST = fixture('FC020120-2007.HTM');
const OLDEST_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2007020120.json'),
);

/** FC report of 2005020120 (2005-06): other markup, kept to check the error. Unchanged. */
const UNSUPPORTED = fixture('FC020120-2005.HTM');

function parsed(
   html = MODERN,
   roster = MODERN_ROSTER,
   gameId = roster.id,
): FaceoffComparisonReport {
   const result = parseFaceoffComparison(gameId, html, roster);
   if (!result.success) throw result.error;
   return result.data;
}

function parseError(
   html = MODERN,
   roster = MODERN_ROSTER,
   gameId = roster.id,
): string {
   const result = parseFaceoffComparison(gameId, html, roster);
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

/** Replace the first `from` found at or after `after` (default: the start). */
function edit(html: string, from: string, to: string, after = ''): string {
   const start = after ? html.indexOf(after) : 0;
   expect(start).toBeGreaterThanOrEqual(0);
   const at = html.indexOf(from, start);
   expect(at).toBeGreaterThanOrEqual(0);
   return html.slice(0, at) + to + html.slice(at + from.length);
}

const count = (won: number, total: number) => ({
   won,
   lost: total - won,
   total,
});

function pairing(
   report: FaceoffComparisonReport,
   side: 'awayTeam' | 'homeTeam',
   number: number,
   opponent: number,
) {
   const found = report[side].pairings.find(
      (p) =>
         p.player.sweaterNumber === number &&
         p.opponent.sweaterNumber === opponent,
   );
   if (!found) throw new Error(`No pairing ${number} vs ${opponent}`);
   return found;
}

describe('HTML faceoff comparison parsing', () => {
   it('reads both teams, away first, with team IDs from the roster', () => {
      const report = parsed();
      expect(report.gameId).toBe(MODERN_GAME);
      expect(report.source).toBe('html');
      expect(report.awayTeam.id).toBe(22);
      expect(report.awayTeam.name).toBe('EDMONTON OILERS');
      expect(report.homeTeam.id).toBe(30);
      expect(report.homeTeam.name).toBe('MINNESOTA WILD');
      expect(report.awayTeam.players).toHaveLength(7);
      expect(report.awayTeam.pairings).toHaveLength(17);
      expect(report.homeTeam.players).toHaveLength(4);
      expect(report.homeTeam.pairings).toHaveLength(17);
   });

   it('reads a player line with IDs, printed position and name', () => {
      const [line] = parsed().awayTeam.players;
      expect(line?.player).toEqual({
         playerId: 8477450,
         sweaterNumber: 16,
         position: 'C',
         name: 'DICKINSON, JASON',
      });
      // 1-3 offensive, 1-3 defensive, 2-3 neutral, 4-9 in all
      expect(line?.zones).toEqual({
         offensive: count(1, 3),
         defensive: count(1, 3),
         neutral: count(2, 3),
         total: count(4, 9),
      });
   });

   it('reads pairings by zone, blank cells as zero', () => {
      const report = parsed();
      const p = pairing(report, 'awayTeam', 16, 14);
      expect(p.player.playerId).toBe(8477450);
      expect(p.opponent).toEqual({
         playerId: 8478493,
         sweaterNumber: 14,
         position: 'C',
         name: 'ERIKSSON EK, JOEL',
      });
      expect(p.zones).toEqual({
         offensive: count(0, 0),
         defensive: count(0, 1),
         neutral: count(0, 0),
         total: count(0, 1),
      });
      expect(pairing(report, 'awayTeam', 16, 47).zones).toEqual({
         offensive: count(1, 3),
         defensive: count(1, 2),
         neutral: count(1, 1),
         total: count(3, 6),
      });
   });

   it('prints each pairing from both sides, zones mirrored', () => {
      const report = parsed();
      // Dickinson's 0-1 in his defensive zone is Eriksson Ek's 1-1 in his offensive zone
      const back = pairing(report, 'homeTeam', 14, 16);
      expect(back.zones.offensive).toEqual(count(1, 1));
      expect(back.zones.defensive).toEqual(count(0, 0));
      expect(back.zones.total).toEqual(count(1, 1));
   });

   it('matches the JSON play-by-play faceoffs (cross-checked values)', () => {
      // Counted from the faceoff plays of the JSON play-by-play of the same
      // game: winningPlayerId / losingPlayerId, zoneCode from the owner's side.
      const report = parsed();
      const draisaitl = pairing(report, 'awayTeam', 29, 14);
      expect(draisaitl.zones).toEqual({
         offensive: count(3, 4),
         defensive: count(2, 4),
         neutral: count(0, 1),
         total: count(5, 9),
      });
      const total = (side: 'awayTeam' | 'homeTeam') =>
         report[side].pairings.reduce((s, p) => s + p.zones.total.total, 0);
      expect(total('awayTeam')).toBe(50);
      expect(total('homeTeam')).toBe(50);
   });

   it('reads the 2010-11 report', () => {
      const report = parsed(MID, MID_ROSTER);
      expect(report.awayTeam.name).toBe('EDMONTON OILERS');
      expect(report.homeTeam.name).toBe('CALGARY FLAMES');
      expect(report.awayTeam.players).toHaveLength(6);
      expect(report.homeTeam.players).toHaveLength(8);
      const p = pairing(report, 'awayTeam', 10, 8);
      expect(p.player.playerId).toBe(8467423);
      expect(p.opponent.playerId).toBe(8459461);
      expect(p.zones.offensive).toEqual(count(1, 2));
      expect(
         report.awayTeam.pairings.reduce(
            (s, x) => s + x.zones.total.total,
            0,
         ),
      ).toBe(57);
   });

   it('reads the oldest supported report (2007-08)', () => {
      const report = parsed(OLDEST, OLDEST_ROSTER);
      expect(report.awayTeam.name).toBe('NEW YORK RANGERS');
      expect(report.homeTeam.name).toBe('PITTSBURGH PENGUINS');
      const p = pairing(report, 'awayTeam', 15, 87);
      expect(p.opponent.playerId).toBe(8471675);
      expect(p.zones.total).toEqual(count(0, 4));
      expect(
         report.awayTeam.pairings.reduce(
            (s, x) => s + x.zones.total.total,
            0,
         ),
      ).toBe(47);
   });

   it('rejects the 2005-06 markup', () => {
      const roster: ShiftRoster = {
         ...OLDEST_ROSTER,
         id: 2005020120,
      };
      expect(parseError(UNSUPPORTED, roster)).toMatch(
         /Faceoff Comparison|Unsupported/,
      );
   });
});

describe('HTML faceoff comparison errors', () => {
   it('rejects truncated HTML', () => {
      expect(parseError(MODERN.slice(0, MODERN.length / 2))).toContain(
         'Incomplete',
      );
      expect(parseError(MODERN.replace('</html>', ''))).toContain(
         'Incomplete',
      );
   });

   it('rejects HTML that is not a faceoff comparison report', () => {
      expect(parseError('<html><body>nothing</body></html>')).toContain(
         'Unsupported',
      );
      expect(
         parseError(
            MODERN.replace(
               'Faceoffs Won - Faceoffs Total / Percentage',
               'Something else',
            ),
         ),
      ).toContain('Unsupported');
   });

   it('rejects changed column headings', () => {
      expect(parseError(MODERN.replace('>Neu.<', '>Neutral<'))).toContain(
         'headings',
      );
      expect(parseError(MODERN.replace('>Pos<', '>Position<'))).toContain(
         'headings',
      );
   });

   it('rejects a changed table layout', () => {
      expect(
         parseError(MODERN.replaceAll('teamHeading', 'other')),
      ).toContain('two team tables');
   });

   it('rejects a report for another game', () => {
      const roster = { ...MODERN_ROSTER, id: MODERN_GAME + 1 };
      expect(parseError(MODERN, roster)).toContain(
         'not for game 2026020495',
      );
   });

   it('rejects a team that does not match the report header', () => {
      expect(
         parseError(
            MODERN.replace('>MINNESOTA WILD</td>', '>OTHER TEAM</td>'),
         ),
      ).toContain("doesn't match");
   });

   it('rejects an unreadable value', () => {
      expect(
         parseError(edit(MODERN, '1-3 / 33%', 'one / third')),
      ).toContain('Invalid faceoff figure');
   });

   it('warns about a percentage that is not the printed ratio', () => {
      expect(warnings(edit(MODERN, '1-3 / 33%', '1-3 / 34%'))).toContain(
         "doesn't match 1-3",
      );
   });

   it('rejects more faceoffs won than taken', () => {
      // Not representable (lost would be negative), so not a warning.
      expect(parseError(edit(MODERN, '1-3 / 33%', '4-3 / 100%'))).toContain(
         'Invalid faceoff figure "4-3 / 100%"',
      );
   });

   it('warns about zones that do not add up to the total', () => {
      expect(warnings(edit(MODERN, '4-9 / 44%', '5-9 / 56%'))).toContain(
         "don't add up",
      );
   });

   it("warns about pairings that do not add up to the player's line", () => {
      // Dickinson vs Eriksson Ek: 0-1 defensive (and in all) becomes 1-1
      const marker = 'vs. 14 C ERIKSSON EK, JOEL';
      let html = edit(MODERN, '0-1 / 0%', '1-1 / 100%', marker);
      html = edit(html, '0-1 / 0%', '1-1 / 100%', marker);
      expect(warnings(html)).toContain("Pairings don't add up");
   });

   it('warns about a pairing that differs between the two sides', () => {
      // Move Dickinson's 0-1 against Eriksson Ek from defensive to neutral and
      // adjust his line to match, so every sum holds and only the mirrored
      // side (Eriksson Ek's 1-1 offensive) disagrees.
      const marker = 'vs. 14 C ERIKSSON EK, JOEL';
      const blank = 'lborder + bborder ">&nbsp;</td>';
      const name = 'DICKINSON, JASON</td>';
      let html = edit(MODERN, '1-3 / 33%', 'OFF', name); // keep the Off. cell
      html = edit(html, '1-3 / 33%', '1-2 / 50%', name);
      html = edit(html, 'OFF', '1-3 / 33%');
      html = edit(html, '2-3 / 67%', '2-4 / 50%', name);
      html = edit(html, '>0-1 / 0%<', '>&nbsp;<', marker);
      html = edit(html, blank, 'lborder + bborder ">0-1 / 0%</td>', marker);
      expect(warnings(html)).toContain('differs between the two sides');
   });

   it('warns about an opponent who is not listed on the other team', () => {
      // Same number, so the player still maps, but the printed name differs.
      expect(
         warnings(
            edit(
               MODERN,
               'vs. 14 C ERIKSSON EK, JOEL',
               'vs. 14 C ERIKSSON, JOEL',
            ),
         ),
      ).toContain("isn't listed");
   });

   it('rejects an unreadable row', () => {
      expect(
         parseError(
            edit(MODERN, '<td colspan="2"', '<td>x</td><td colspan="2"'),
         ),
      ).toContain('Unreadable faceoff row');
   });

   it('rejects a sweater listed twice', () => {
      expect(
         parseError(
            edit(MODERN, '>29</td>', '>16</td>', 'DICKINSON, JASON'),
         ),
      ).toContain('listed twice');
   });

   it('rejects an unmapped sweater', () => {
      const roster: ShiftRoster = {
         ...MODERN_ROSTER,
         rosterSpots: MODERN_ROSTER.rosterSpots.filter(
            (s) => !(s.teamId === 22 && s.sweaterNumber === 16),
         ),
      };
      expect(parseError(MODERN, roster)).toContain('Unmapped or ambiguous');
   });

   it('rejects an unmapped opponent', () => {
      const roster: ShiftRoster = {
         ...MODERN_ROSTER,
         rosterSpots: MODERN_ROSTER.rosterSpots.filter(
            (s) => !(s.teamId === 30 && s.sweaterNumber === 14),
         ),
      };
      expect(parseError(MODERN, roster)).toContain('Unmapped or ambiguous');
   });

   it('rejects an ambiguous sweater', () => {
      const roster: ShiftRoster = {
         ...MODERN_ROSTER,
         rosterSpots: [
            ...MODERN_ROSTER.rosterSpots,
            { teamId: 22, playerId: 1, sweaterNumber: 16 },
         ],
      };
      expect(parseError(MODERN, roster)).toContain('Unmapped or ambiguous');
   });

   it('rejects a roster from another game', () => {
      expect(parseError(MODERN, MID_ROSTER, MODERN_GAME)).toContain(
         'Invalid game-specific roster',
      );
      const same: ShiftRoster = {
         ...MODERN_ROSTER,
         homeTeam: MODERN_ROSTER.awayTeam,
      };
      expect(parseError(MODERN, same)).toContain(
         'Invalid game-specific roster',
      );
   });
});

describe('reports.faceoffComparison fetching', () => {
   const originalFetch = globalThis.fetch;
   const originalLogLevel = config.logLevel;
   afterEach(() => {
      globalThis.fetch = originalFetch;
      config.logLevel = originalLogLevel;
   });
   const REPORT_URL =
      'https://www.nhl.com/scores/htmlreports/20262027/FC020494.HTM';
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
      const result: APIResult<FaceoffComparisonReport> =
         await faceoffComparison(MODERN_GAME);
      expect(result.success).toBeTrue();
      if (result.success)
         expect(result.data.awayTeam.pairings).toHaveLength(17);
      expect(calls.sort()).toEqual([PBP_URL, REPORT_URL]);
   });

   it('reuses a supplied roster', async () => {
      const calls = respond();
      const result = await faceoffComparison(MODERN_GAME, {
         playByPlay: MODERN_ROSTER,
      });
      expect(result.success).toBeTrue();
      expect(calls).toEqual([REPORT_URL]);
   });

   it('returns raw HTML without the roster request', async () => {
      const calls = respond('unchanged HTML');
      const result: APIResult<string> = await faceoffComparison(
         MODERN_GAME,
         { raw: true, playByPlay: { ...MODERN_ROSTER, id: 0 } },
      );
      expect(result).toEqual({ success: true, data: 'unchanged HTML' });
      expect(calls).toEqual([REPORT_URL]);
   });

   it('propagates an unpublished report without a roster request', async () => {
      const calls = respond(MODERN, 404);
      const result = await faceoffComparison(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success)
         expect(result.error).toBeInstanceOf(NotFoundError);
      expect(calls).toEqual([REPORT_URL]);
   });

   it('propagates a roster failure', async () => {
      respond(MODERN, 200, 404);
      const result = await faceoffComparison(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success)
         expect(result.error).toBeInstanceOf(NotFoundError);
   });

   it('names the report URL on a parse failure', async () => {
      respond('<html>not a report</html>');
      const result = await faceoffComparison(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success) {
         expect(result.error).toBeInstanceOf(ParseError);
         expect(result.error.context.endpoint).toBe(REPORT_URL);
      }
   });

   it('validates inputs before fetching', async () => {
      const calls = respond();
      for (const result of [
         await faceoffComparison(123),
         await faceoffComparison(MODERN_GAME, {
            playByPlay: { ...MODERN_ROSTER, id: MODERN_GAME + 1 },
         }),
         await faceoffComparison(MODERN_GAME, {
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
      const options: FaceoffComparisonOptions = { raw: false };
      const result: APIResult<FaceoffComparisonReport | string> =
         await faceoffComparison(MODERN_GAME, options);
      expect(result.success).toBeTrue();
   });
});

describe('HTML faceoff comparison warnings', () => {
   it('has none for a consistent report', () => {
      expect(parsed().warnings).toEqual([]);
   });
});

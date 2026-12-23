import { afterEach, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
   type ShiftRoster,
   type ShotSummaryOptions,
   type ShotSummaryReport,
   shotSummary,
} from '#/api/reports/index.ts';
import { parseShotSummary } from '#/api/reports/shot-summary.ts';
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
 * Full, unmodified SS reports (a trimmed report would no longer add up, and
 * the parser checks that it does), saved 2026-12-10 from nhl.com:
 *
 * - 2026020494, EDM @ MIN (regulation): `SS020494.HTM`, roster
 *   `roster-2026020494.json`
 * - 2010020120, EDM @ CGY (overtime and shootout, 2010-11 markup):
 *   `SS020120-2010.HTM`, roster `roster-2010020120.json`
 * - 2025030184, EDM @ ANA (playoff overtime, period printed `4`):
 *   `SS030184-playoff.HTM`, roster `roster-2025030184.json`
 *
 * Rosters come from the JSON play-by-play of each game. The expected values
 * below were cross-checked against that play-by-play (shots and goals per
 * player, period and situation) and the JSON boxscore (`sog`, goalie
 * `shotsAgainst`); see the comments on the individual tests.
 */
const MODERN = fixture('SS020494.HTM');
const MODERN_GAME = 2026020494;
const MODERN_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2026020494.json'),
);
/** SS report of 2007020100, saved 2026-12-10, whole: the oldest markup checked. */
const OLDEST = fixture('SS020100-2007.HTM');
const OLDEST_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2007020100.json'),
);
const LEGACY = fixture('SS020120-2010.HTM');
const LEGACY_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2010020120.json'),
);
const PLAYOFF = fixture('SS030184-playoff.HTM');
const PLAYOFF_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2025030184.json'),
);

function parsed(
   html = MODERN,
   roster = MODERN_ROSTER,
   gameId = roster.id,
): ShotSummaryReport {
   const result = parseShotSummary(gameId, html, roster);
   if (!result.success) throw result.error;
   return result.data;
}

function parseError(
   html = MODERN,
   roster = MODERN_ROSTER,
   gameId = roster.id,
): string {
   const result = parseShotSummary(gameId, html, roster);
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

/** Replace the `occurrence`th `from`, which must exist. */
function swap(
   html: string,
   from: string,
   to: string,
   occurrence = 1,
): string {
   let at = -1;
   for (let i = 0; i < occurrence; i++) {
      at = html.indexOf(from, at + 1);
      if (at < 0) throw new Error(`No occurrence ${occurrence} of ${from}`);
   }
   return html.slice(0, at) + to + html.slice(at + from.length);
}

/** Apply `edit` to the part of the report from `start` up to `end`. */
function within(
   html: string,
   start: string,
   end: string,
   edit: (part: string) => string,
): string {
   const from = html.indexOf(start);
   const to = html.indexOf(end, from);
   if (from < 0 || to < 0) throw new Error(`No ${start}..${end}`);
   const changed = edit(html.slice(from, to));
   expect(changed).not.toBe(html.slice(from, to));
   return html.slice(0, from) + changed + html.slice(to);
}

function player(report: ShotSummaryReport, playerId: number) {
   const found = [
      ...report.awayTeam.players,
      ...report.homeTeam.players,
   ].find((p) => p.playerId === playerId);
   if (!found) throw new Error(`No player ${playerId}`);
   return found;
}

const count = (goals: number, shots: number) => ({ goals, shots });

describe('HTML shot summary parsing', () => {
   it('reads both teams, away first, with the IDs from the roster', () => {
      const report = parsed();
      expect(report.gameId).toBe(MODERN_GAME);
      expect(report.source).toBe('html');
      expect(report.awayTeam).toMatchObject({
         id: 22,
         name: 'EDMONTON OILERS',
      });
      expect(report.homeTeam).toMatchObject({
         id: 30,
         name: 'MINNESOTA WILD',
      });
      expect(report.awayTeam.players).toHaveLength(15);
      expect(report.homeTeam.players).toHaveLength(9);
   });

   it('reads the team totals by period, strength and situation', () => {
      // Matches the JSON play-by-play per team x period x situation, and
      // the boxscore: EDM 5 goals on 32 shots, MIN 1 on 18.
      const { awayTeam, homeTeam } = parsed();
      expect(awayTeam.periods.map((p) => p.period)).toEqual([1, 2, 3]);
      expect(awayTeam.periods[0]).toMatchObject({
         period: 1,
         EV: count(0, 5),
         PP: count(1, 2),
         SH: count(1, 3),
         total: count(2, 10),
      });
      expect(awayTeam.periods[0]?.situations).toEqual({
         '5v5': count(0, 5),
         '5v4': count(1, 2),
         '5v3': count(0, 0),
         '4v5': count(1, 3),
         '4v4': count(0, 0),
         '4v3': count(0, 0),
         '3v5': count(0, 0),
         '3v4': count(0, 0),
         '3v3': count(0, 0),
      });
      expect(awayTeam.periods[1]?.situations['4v4']).toEqual(count(1, 3));
      expect(awayTeam.total).toMatchObject({
         EV: count(3, 24),
         PP: count(1, 5),
         SH: count(1, 3),
         total: count(5, 32),
      });
      expect(awayTeam.total.situations['5v5']).toEqual(count(2, 21));
      expect(homeTeam.total).toMatchObject({
         EV: count(0, 17),
         PP: count(1, 1),
         SH: count(0, 0),
         total: count(1, 18),
      });
      expect(homeTeam.total.situations['4v4']).toEqual(count(0, 3));
   });

   it('equals the opposing goalie shots and goals against in the JSON', () => {
      // The report has no goalie lines. Boxscore goalies: Wallstedt (MIN)
      // 32 shots against, 5 goals; Levi (EDM) 18 shots against, 1 goal.
      const { awayTeam, homeTeam } = parsed();
      expect(awayTeam.total.total).toEqual(count(5, 32));
      expect(homeTeam.total.total).toEqual(count(1, 18));
   });

   it('reads a player by period and strength, with the NHL ID', () => {
      // McDavid: boxscore sog 2, goals 1; the goal and a shot at 5v5 in the
      // second period and one shorthanded shot in the first.
      const mcdavid = player(parsed(), 8478402);
      expect(mcdavid).toMatchObject({
         sweaterNumber: 97,
         firstName: 'CONNOR',
         lastName: 'MCDAVID',
      });
      expect(mcdavid.periods).toEqual([
         {
            period: 1,
            EV: count(0, 0),
            PP: count(0, 0),
            SH: count(0, 1),
            total: count(0, 1),
         },
         {
            period: 2,
            EV: count(1, 1),
            PP: count(0, 0),
            SH: count(0, 0),
            total: count(1, 1),
         },
         {
            period: 3,
            EV: count(0, 0),
            PP: count(0, 0),
            SH: count(0, 0),
            total: count(0, 0),
         },
      ]);
      expect(mcdavid.total).toEqual({
         EV: count(1, 1),
         PP: count(0, 0),
         SH: count(0, 1),
         total: count(1, 2),
      });
      // Murphy: boxscore sog 3
      expect(player(parsed(), 8476473).total.total).toEqual(count(0, 3));
   });

   it('has players that add up to their team in every period', () => {
      const report = parsed();
      for (const team of [report.awayTeam, report.homeTeam]) {
         const shots = team.players.reduce(
            (n, p) => n + p.total.total.shots,
            0,
         );
         expect(shots).toBe(team.total.total.shots);
      }
   });

   it('reads the 2010-11 markup with overtime printed as OT', () => {
      // EDM 4 goals on 32 shots (CGY goalie Kiprusoff 32 against), CGY 4 on
      // 39 (Khabibulin 39): the shootout isn't counted.
      const report = parsed(LEGACY, LEGACY_ROSTER);
      expect(report.awayTeam.name).toBe('EDMONTON OILERS');
      expect(report.homeTeam.name).toBe('CALGARY FLAMES');
      expect(report.awayTeam.periods.map((p) => p.period)).toEqual([
         1, 2, 3, 4,
      ]);
      expect(report.awayTeam.total.total).toEqual(count(4, 32));
      expect(report.homeTeam.total.total).toEqual(count(4, 39));
      expect(report.homeTeam.periods[3]?.situations['4v4']).toEqual(
         count(0, 4),
      );
      // Bouwmeester: boxscore sog 5, 1 goal on the power play
      expect(player(report, 8470151).periods[0]).toMatchObject({
         PP: count(1, 1),
         total: count(1, 3),
      });
      expect(player(report, 8470151).total.total).toEqual(count(1, 5));
   });

   it('reads playoff overtime printed as a period number', () => {
      // Poehling scored the overtime winner on his 3rd shot of the game.
      const report = parsed(PLAYOFF, PLAYOFF_ROSTER);
      expect(report.homeTeam.periods.map((p) => p.period)).toEqual([
         1, 2, 3, 4,
      ]);
      expect(report.homeTeam.periods[3]?.total).toEqual(count(1, 2));
      expect(report.awayTeam.total.total).toEqual(count(3, 27));
      expect(report.homeTeam.total.total).toEqual(count(4, 38));
      const poehling = player(report, 8480068);
      expect(poehling.periods[3]?.EV).toEqual(count(1, 1));
      expect(poehling.total.total).toEqual(count(1, 3));
   });

   it('ignores the strength cells of a player TOT row, which can hold stray counts', () => {
      const html = within(MODERN, '>BOUCHARD<', '>CONNOR<', (part) =>
         part.replace(
            '<td align="center" class="bborder + lborder + bold" width="20%">&nbsp;</td>',
            '<td align="center" class="bborder + lborder + bold" width="20%">0-1</td>',
         ),
      );
      expect(player(parsed(html), 8480803).total.SH).toEqual(count(0, 0));
   });

   it('reads the 2007-08 markup', () => {
      const report = parsed(OLDEST, OLDEST_ROSTER);
      expect(report.gameId).toBe(2007020100);
      expect(report.warnings).toEqual([]);
      expect(report.awayTeam.players.length).toBeGreaterThan(0);
   });

   it('fails on a report printed for another game', () => {
      expect(
         parseError(MODERN.replaceAll('Game 0494', 'Game 0495')),
      ).toContain('Shot Summary report is not for game 2026020494');
   });

   it('fails on a truncated report', () => {
      expect(parseError(MODERN.slice(0, MODERN.length / 2))).toContain(
         'Incomplete Shot Summary HTML',
      );
   });

   it('fails on markup it does not recognise', () => {
      const other =
         '<html><body><table><tr><td>Shot Summary</td></tr></table></body></html>';
      expect(parseError(other)).toContain('Unsupported');
   });

   it('fails on changed column headings', () => {
      expect(parseError(swap(MODERN, '>SH<', '>XX<'))).toContain(
         'Unexpected column headings',
      );
   });

   it('fails on a value that is not goals-shots', () => {
      expect(parseError(swap(MODERN, '>2-10<', '>2/10<'))).toContain(
         'Invalid goals-shots 2/10',
      );
   });

   it('returns a goal without a shot as printed, with a warning', () => {
      // Whatever else the edit breaks, the cell is not unreadable markup.
      const report = parsed(swap(MODERN, '>2-10<', '>11-10<'));
      expect(report.warnings).toContain(
         'Goals without shots in team summary of EDMONTON OILERS, period 1: TOT 11-10',
      );
   });

   it('warns when team strengths do not add up to the total', () => {
      expect(warnings(swap(MODERN, '>2-10<', '>2-11<'))).toContain(
         "don't add up",
      );
   });

   it('warns when team periods do not add up to the total row', () => {
      expect(warnings(swap(MODERN, '>5-32<', '>5-33<'))).toContain(
         "don't add up",
      );
   });

   it('warns when situations do not add up to the strengths', () => {
      // The first 5v5 cell of the first team.
      const html = swap(
         MODERN,
         '>0-5<',
         '>0-6<',
         2, // the 1st is the EV column of the first table
      );
      expect(warnings(html)).toMatch(/Situations and EV|don't add up/);
   });

   it('warns when a player period does not add up to its total', () => {
      const html = within(MODERN, '>BOUCHARD<', '>CONNOR<', (part) =>
         part.replaceAll('>0-2<', '>0-3<'),
      );
      expect(warnings(html)).toContain('player 2 EVAN BOUCHARD');
   });

   it('warns when a player strengths do not add up to the period', () => {
      // First period row: drop its TOT cell (the 2nd 0-2 of the block)
      const html = within(MODERN, '>BOUCHARD<', '>CONNOR<', (part) =>
         swap(part, '>0-2<', '>&nbsp;<', 2),
      );
      expect(warnings(html)).toContain('Strengths in player 2 EVAN');
   });

   it('warns when players do not add up to their team', () => {
      // Bouchard's first period EV 0-2 becomes 0-3 everywhere it is
      // counted, so the player alone is consistent.
      const html = within(MODERN, '>BOUCHARD<', '>CONNOR<', (part) =>
         part.replace(
            />0-([23])</g,
            (_, n: string) => `>0-${Number(n) + 1}<`,
         ),
      );
      expect(warnings(html)).toContain(
         "players of EDMONTON OILERS, period 1 (EV) don't add up",
      );
   });

   it('fails on an unreadable player heading', () => {
      expect(parseError(swap(MODERN, '>BOUCHARD<', '><'))).toContain(
         'Unreadable player heading',
      );
   });

   it('puts period rows printed out of order (1, 3, 2, OT) in order', () => {
      // 2007021076, saved 2026-12-22, whole
      const report = parsed(
         fixture('SS021076-2007-period-order.HTM'),
         JSON.parse(fixture('roster-2007021076.json')),
      );
      expect(report.warnings).toEqual([]);
      expect(
         report.awayTeam.periods.map((p) => [p.period, p.total]),
      ).toEqual([
         [1, { goals: 0, shots: 6 }],
         [2, { goals: 2, shots: 7 }],
         [3, { goals: 0, shots: 11 }],
         [4, { goals: 0, shots: 2 }],
      ]);
      for (const player of [
         ...report.awayTeam.players,
         ...report.homeTeam.players,
      ])
         expect(player.periods.map((p) => p.period)).toEqual([1, 2, 3, 4]);
   });

   it('fails on a period that is not in sequence', () => {
      expect(
         parseError(LEGACY.replaceAll('>OT<', '>SO<'), LEGACY_ROSTER),
      ).toContain('Unexpected period SO');
   });

   it('fails when a team is not where the header says', () => {
      const html = swap(
         MODERN,
         '<br>Game 33 Home Game 12',
         '<br>Game 33 Away Game 12',
      );
      expect(parseError(html)).toContain('home team in the header');
   });

   it('fails on an unmapped sweater number instead of guessing', () => {
      const roster = {
         ...MODERN_ROSTER,
         rosterSpots: MODERN_ROSTER.rosterSpots.filter(
            (spot) => !(spot.teamId === 22 && spot.sweaterNumber === 97),
         ),
      };
      expect(parseError(MODERN, roster)).toContain(
         'Unmapped or ambiguous sweater 97 for team 22',
      );
   });

   it('fails on an ambiguous sweater number', () => {
      const roster = {
         ...MODERN_ROSTER,
         rosterSpots: [
            ...MODERN_ROSTER.rosterSpots,
            { teamId: 22, playerId: 1, sweaterNumber: 97 },
         ],
      };
      expect(parseError(MODERN, roster)).toContain('sweater 97');
   });

   it('fails on a roster for another game or without two teams', () => {
      parseError(MODERN, MODERN_ROSTER, MODERN_GAME + 1);
      parseError(MODERN, {
         ...MODERN_ROSTER,
         homeTeam: { id: MODERN_ROSTER.awayTeam.id },
      });
   });

   it('fails on the roster of a different game with the same teams', () => {
      // The playoff roster has other players with other sweater numbers.
      parseError(MODERN, { ...PLAYOFF_ROSTER, id: MODERN_GAME });
   });
});

describe('reports.shotSummary fetching', () => {
   const originalFetch = globalThis.fetch;
   const originalLogLevel = config.logLevel;
   afterEach(() => {
      globalThis.fetch = originalFetch;
      config.logLevel = originalLogLevel;
   });
   const REPORT_URL =
      'https://www.nhl.com/scores/htmlreports/20262027/SS020494.HTM';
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
      const result: APIResult<ShotSummaryReport> =
         await shotSummary(MODERN_GAME);
      expect(result.success).toBeTrue();
      if (result.success)
         expect(result.data.awayTeam.total.total).toEqual(count(5, 32));
      expect(calls.sort()).toEqual([PBP_URL, REPORT_URL]);
   });

   it('reuses a supplied roster', async () => {
      const calls = respond();
      const result = await shotSummary(MODERN_GAME, {
         playByPlay: MODERN_ROSTER,
      });
      expect(result.success).toBeTrue();
      expect(calls).toEqual([REPORT_URL]);
   });

   it('returns raw HTML without the roster request', async () => {
      const calls = respond('unchanged HTML');
      const result: APIResult<string> = await shotSummary(MODERN_GAME, {
         raw: true,
         playByPlay: { ...MODERN_ROSTER, id: 0 },
      });
      expect(result).toEqual({ success: true, data: 'unchanged HTML' });
      expect(calls).toEqual([REPORT_URL]);
   });

   it('propagates an unpublished report without a roster request', async () => {
      const calls = respond(MODERN, 404);
      const result = await shotSummary(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success)
         expect(result.error).toBeInstanceOf(NotFoundError);
      expect(calls).toEqual([REPORT_URL]);
   });

   it('propagates a roster failure', async () => {
      respond(MODERN, 200, 404);
      const result = await shotSummary(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success)
         expect(result.error).toBeInstanceOf(NotFoundError);
   });

   it('names the report URL on a parse failure', async () => {
      respond('<html>not a report</html>');
      const result = await shotSummary(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success) {
         expect(result.error).toBeInstanceOf(ParseError);
         expect(result.error.context.endpoint).toBe(REPORT_URL);
      }
   });

   it('validates inputs before fetching', async () => {
      const calls = respond();
      for (const result of [
         await shotSummary(123),
         await shotSummary(MODERN_GAME, {
            playByPlay: { ...MODERN_ROSTER, id: MODERN_GAME + 1 },
         }),
         await shotSummary(MODERN_GAME, {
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
      const options: ShotSummaryOptions = { raw: false };
      const result: APIResult<ShotSummaryReport | string> =
         await shotSummary(MODERN_GAME, options);
      expect(result.success).toBeTrue();
   });
});

/**
 * SS report of 2020020398, VGK @ MIN, saved 2026-12-10, whole: #25 BRODIN
 * (MIN) prints `1-0` in period 3, EV and TOT, a goal without a shot (#62).
 * The report also has a stray count in a period row of #67 PACIORETTY (#63).
 */
const GOAL_WITHOUT_SHOT = fixture('SS020398-2020-goal-without-shot.HTM');
const GOAL_WITHOUT_SHOT_ROSTER: ShiftRoster = JSON.parse(
   fixture('roster-2020020398.json'),
);
const BRODIN = 8476463;

describe('HTML shot summary with a goal without a shot', () => {
   const report = () => parsed(GOAL_WITHOUT_SHOT, GOAL_WITHOUT_SHOT_ROSTER);

   it('returns the figures as printed', () => {
      const brodin = player(report(), BRODIN);
      expect(brodin.periods[2]?.EV).toEqual(count(1, 0));
      expect(brodin.periods[2]?.total).toEqual(count(1, 0));
      // Plus his two period-1 shots.
      expect(brodin.total.EV).toEqual(count(1, 2));
      expect(brodin.total.total).toEqual(count(1, 2));
   });

   it('warns once for the row, not for each cell or for the TOT row', () => {
      const goals = report().warnings.filter((w) =>
         w.startsWith('Goals without shots'),
      );
      expect(goals).toEqual([
         'Goals without shots in player 25 JONAS BRODIN, period 3: EV 1-0, TOT 1-0',
      ]);
   });

   it("adds no sum warning for the player's own row or for the team", () => {
      // Only the PACIORETTY stray (#63) and its team's EV sum remain.
      expect(report().warnings).toEqual([
         "Strengths in player 67 MAX PACIORETTY, period 2 don't add up: 0-3 vs 0-2",
         'Goals without shots in player 25 JONAS BRODIN, period 3: EV 1-0, TOT 1-0',
         "players of VEGAS GOLDEN KNIGHTS, period 2 (EV) don't add up: 0-11 vs 0-10",
      ]);
   });

   it('sums goals and shots separately, so a team still adds up', () => {
      const team = report().homeTeam;
      const shots = team.players.reduce(
         (n, p) => n + (p.periods[2]?.total.shots ?? 0),
         0,
      );
      expect(shots).toBe(team.periods[2]?.total.shots ?? -1);
   });
});

describe('HTML shot summary warnings', () => {
   it('has none for a consistent report', () => {
      expect(parsed().warnings).toEqual([]);
   });

   it('returns a published report that contradicts itself, with warnings', () => {
      // SS report of 2020020004, VAN @ EDM, saved 2026-12-10, whole. The
      // period-2 row of #6 LARSSON and the period-3 row of #97 MCDAVID each
      // print a shot their strength cells don't, so the team's players come
      // to one shot fewer than its EV row in both periods.
      const html = fixture('SS020004-2020.HTM');
      const roster: ShiftRoster = JSON.parse(
         fixture('roster-2020020004.json'),
      );
      const report = parsed(html, roster);
      expect(report.warnings).toEqual([
         "Strengths in player 6 ADAM LARSSON, period 2 don't add up: 0-1 vs 0-0",
         "Strengths in player 97 CONNOR MCDAVID, period 3 don't add up: 0-1 vs 0-0",
         "players of EDMONTON OILERS, period 2 (EV) don't add up: 1-12 vs 1-11",
         "players of EDMONTON OILERS, period 3 (EV) don't add up: 2-9 vs 2-8",
      ]);
      expect(report.homeTeam.players.length).toBeGreaterThan(0);
   });

   it('keeps the per-strength totals of a period-row stray as printed (#63)', () => {
      // The stray EV shot in Larsson's period-2 row (total 0-0) is in his
      // EV total, which is then more than his total, and `warnings` says so.
      const html = fixture('SS020004-2020.HTM');
      const roster: ShiftRoster = JSON.parse(
         fixture('roster-2020020004.json'),
      );
      const report = parsed(html, roster);
      const larsson = report.homeTeam.players.find(
         (p) => p.lastName === 'LARSSON',
      );
      expect(larsson?.total.EV.shots).toBe(
         (larsson?.total.total.shots ?? 0) + 1,
      );
      expect(report.warnings).toContain(
         "Strengths in player 6 ADAM LARSSON, period 2 don't add up: 0-1 vs 0-0",
      );
   });
});

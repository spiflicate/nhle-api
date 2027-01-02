import { afterEach, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
   type PlayingRosterOptions,
   type PlayingRosterReport,
   playingRoster,
   type ShiftRoster,
} from '#/api/reports/index.ts';
import { parsePlayingRoster } from '#/api/reports/playing-roster.ts';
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

function roster(name: string): ShiftRoster {
   return JSON.parse(fixture(name));
}

/*
 * Provenance: real RO reports, whole, saved 2026-12-10, each with
 * `roster-<game>.json` (id, teams and rosterSpots from the JSON play-by-play
 * of that day).
 * - MODERN: 2026020494, EDM @ MIN. Lineup, captain markers, no standbys.
 * - PLAYOFF: 2025030184, EDM @ ANA. A standby referee, seven scratches.
 * - LEGACY: 2010020120, EDM @ CGY (2010-11 markup).
 * - OLDEST: 2007020177, STL @ MIN. Officials printed beside their headings
 *   (2007-08 to 2010-11).
 * - BILINGUAL: 2012020242, NYR @ OTT. English/French headings.
 * - NO_SCRATCHES: 2010020422, CAR @ DAL. Home team has scratches only.
 */
const MODERN = fixture('RO020494.HTM');
const MODERN_ROSTER = roster('roster-2026020494.json');
const MODERN_GAME = MODERN_ROSTER.id;
const PLAYOFF = fixture('RO030184-playoff.HTM');
const PLAYOFF_ROSTER = roster('roster-2025030184.json');
const LEGACY = fixture('RO020120-2010.HTM');
const LEGACY_ROSTER = roster('roster-2010020120.json');
const OLDEST = fixture('RO020177-2007.HTM');
const OLDEST_ROSTER = roster('roster-2007020177.json');
const BILINGUAL = fixture('RO020242-2012-bilingual.HTM');
const BILINGUAL_ROSTER = roster('roster-2012020242.json');
const NO_SCRATCHES = fixture('RO020422-2010-no-scratches.HTM');
const NO_SCRATCHES_ROSTER = roster('roster-2010020422.json');

function parsed(
   html = MODERN,
   rosterSpots = MODERN_ROSTER,
   gameId = rosterSpots.id,
): PlayingRosterReport {
   const result = parsePlayingRoster(gameId, html, rosterSpots);
   if (!result.success) throw result.error;
   return result.data;
}

function parseError(
   html = MODERN,
   rosterSpots = MODERN_ROSTER,
   gameId = rosterSpots.id,
): string {
   const result = parsePlayingRoster(gameId, html, rosterSpots);
   expect(result.success).toBeFalse();
   if (result.success) return '';
   expect(result.error).toBeInstanceOf(ParseError);
   return result.error.message;
}

function replaced(html: string, from: string | RegExp, to: string): string {
   const out = html.replace(from, to);
   expect(out).not.toBe(html);
   return out;
}

describe('HTML playing roster parsing', () => {
   it('reads both teams, their names and head coaches', () => {
      const report = parsed();
      expect(report.gameId).toBe(MODERN_GAME);
      expect(report.source).toBe('html');
      expect(report.awayTeam.id).toBe(22);
      expect(report.awayTeam.name).toBe('EDMONTON OILERS');
      expect(report.awayTeam.headCoaches).toEqual(['Mike Babcock']);
      expect(report.homeTeam.id).toBe(30);
      expect(report.homeTeam.name).toBe('MINNESOTA WILD');
      expect(report.homeTeam.headCoaches).toEqual(['John Hynes']);
   });

   it('reads the dressed players in report order, mapped to player IDs', () => {
      const { awayTeam, homeTeam } = parsed();
      expect(awayTeam.players).toHaveLength(20);
      expect(homeTeam.players).toHaveLength(20);
      expect(awayTeam.players[0]).toEqual({
         playerId: 8480803,
         sweaterNumber: 2,
         position: 'D',
         name: 'EVAN BOUCHARD',
         starter: true,
         captaincy: null,
      });
      expect(awayTeam.players.at(-1)).toEqual({
         playerId: 8477465,
         sweaterNumber: 35,
         position: 'G',
         name: 'TRISTAN JARRY',
         starter: false,
         captaincy: null,
      });
   });

   it('reads the starting lineup and the captain markers', () => {
      const { awayTeam, homeTeam } = parsed();
      expect(
         awayTeam.players.filter((p) => p.starter).map((p) => p.name),
      ).toEqual([
         'EVAN BOUCHARD',
         'MATTIAS EKHOLM',
         'LEON DRAISAITL',
         'VASILY PODKOLZIN',
         'CONNOR MCDAVID',
         'DEVON LEVI',
      ]);
      expect(
         homeTeam.players.filter((p) => p.starter).map((p) => p.name),
      ).toHaveLength(6);
      const marked = (players: typeof awayTeam.players) =>
         players
            .filter((p) => p.captaincy)
            .map((p) => `${p.name} ${p.captaincy} ${p.starter}`);
      expect(marked(awayTeam.players)).toEqual([
         'LEON DRAISAITL A true',
         'RYAN NUGENT-HOPKINS A false',
         'CONNOR MCDAVID C true',
      ]);
      expect(marked(homeTeam.players)).toEqual([
         'MARCUS FOLIGNO A false',
         'JARED SPURGEON C true',
         'KIRILL KAPRIZOV A true',
      ]);
   });

   it('reads scratches with number, position and name but no ID', () => {
      const { awayTeam, homeTeam } = parsed();
      expect(awayTeam.scratches).toEqual([
         { sweaterNumber: 46, position: 'L', name: 'MAX JONES' },
         { sweaterNumber: 53, position: 'L', name: 'ISAAC HOWARD' },
         { sweaterNumber: 96, position: 'D', name: 'JAKE WALMAN' },
      ]);
      expect(homeTeam.scratches.map((s) => s.name)).toEqual([
         'DYLAN GAMBRELL',
         'DAVID SPACEK',
      ]);
   });

   it('reads officials with their sweater numbers', () => {
      expect(parsed().officials).toEqual({
         referees: [
            { sweaterNumber: 43, name: 'Morgan MacPhee' },
            { sweaterNumber: 11, name: 'Kelly Sutherland' },
         ],
         linespeople: [
            { sweaterNumber: 57, name: 'Dylan Blujus' },
            { sweaterNumber: 83, name: 'Matt MacPherson' },
         ],
         standbyReferees: [],
         standbyLinespeople: [],
      });
   });

   it('reads a playoff report with a standby official and many scratches', () => {
      const report = parsed(PLAYOFF, PLAYOFF_ROSTER);
      expect(report.homeTeam.name).toBe('ANAHEIM DUCKS');
      expect(report.homeTeam.scratches).toHaveLength(7);
      expect(report.officials.standbyReferees).toEqual([
         { sweaterNumber: 3, name: 'Chris Schlenker' },
      ]);
      expect(report.officials.standbyLinespeople).toEqual([]);
      const mcdavid = report.awayTeam.players.find(
         (p) => p.name === 'CONNOR MCDAVID',
      );
      expect(mcdavid).toMatchObject({ captaincy: 'C', starter: false });
   });

   it('reads the 2010-11 markup', () => {
      const report = parsed(LEGACY, LEGACY_ROSTER);
      expect(report.awayTeam.name).toBe('EDMONTON OILERS');
      expect(report.awayTeam.headCoaches).toEqual(['TOM RENNEY']);
      expect(report.awayTeam.players).toHaveLength(20);
      expect(
         report.homeTeam.players.find((p) => p.name === 'JAROME IGINLA'),
      ).toMatchObject({
         playerId: 8462042,
         captaincy: 'C',
         starter: false,
      });
      expect(report.officials.linespeople).toEqual([
         { sweaterNumber: 82, name: 'Ryan Galloway' },
         { sweaterNumber: 56, name: 'Mark Wheler' },
      ]);
   });

   it('reads the 2007-08 markup, which prints officials beside their headings', () => {
      const report = parsed(OLDEST, OLDEST_ROSTER);
      expect(report.awayTeam.name).toBe('ST. LOUIS BLUES');
      expect(report.awayTeam.players).toHaveLength(20);
      expect(report.homeTeam.scratches).toHaveLength(3);
      expect(report.officials).toEqual({
         referees: [
            { sweaterNumber: 20, name: 'Tim Peel' },
            { sweaterNumber: 19, name: 'Michael McGeough' },
         ],
         linespeople: [
            { sweaterNumber: 66, name: 'Darren Gibbs' },
            { sweaterNumber: 47, name: 'Dan Schachte' },
         ],
         standbyReferees: [],
         standbyLinespeople: [],
      });
   });

   it('reads English/French headings', () => {
      const report = parsed(BILINGUAL, BILINGUAL_ROSTER);
      expect(report.awayTeam.name).toBe('NEW YORK RANGERS');
      expect(report.awayTeam.scratches).toHaveLength(3);
      expect(report.officials.referees).toHaveLength(2);
      expect(report.officials.linespeople).toHaveLength(2);
   });

   it('reads a team without scratches as an empty list', () => {
      const report = parsed(NO_SCRATCHES, NO_SCRATCHES_ROSTER);
      expect(report.awayTeam.scratches).toEqual([]);
      expect(report.homeTeam.scratches).toHaveLength(3);
   });

   it('keeps a parenthesis inside a name, and only strips a trailing marker', () => {
      const html = replaced(
         MODERN,
         'CONNOR MURPHY</td>',
         'CONNOR (CJ) MURPHY</td>',
      );
      const murphy = parsed(html).awayTeam.players.find(
         (p) => p.sweaterNumber === 5,
      );
      expect(murphy).toMatchObject({
         name: 'CONNOR (CJ) MURPHY',
         captaincy: null,
      });
   });

   it('reads two head coaches', () => {
      const html = replaced(
         MODERN,
         '<td>Mike Babcock</td>',
         '<td>Mike Babcock</td></tr><tr><td>Second Coach</td>',
      );
      expect(parsed(html).awayTeam.headCoaches).toEqual([
         'Mike Babcock',
         'Second Coach',
      ]);
   });

   it('fails on an unmapped sweater number instead of guessing', () => {
      const spots = {
         ...MODERN_ROSTER,
         rosterSpots: MODERN_ROSTER.rosterSpots.filter(
            (spot) => !(spot.teamId === 22 && spot.sweaterNumber === 97),
         ),
      };
      expect(parseError(MODERN, spots)).toContain(
         'Unmapped or ambiguous sweater 97 for team 22',
      );
   });

   it('fails on an ambiguous sweater number', () => {
      const spots = {
         ...MODERN_ROSTER,
         rosterSpots: [
            ...MODERN_ROSTER.rosterSpots,
            { teamId: 22, playerId: 1, sweaterNumber: 97 },
         ],
      };
      expect(parseError(MODERN, spots)).toContain('sweater 97');
   });

   it('fails when one sweater number is printed twice', () => {
      const html = replaced(MODERN, 'class="">5</td>', 'class="">2</td>');
      expect(parseError(html)).toContain('Duplicate sweater number');
   });

   it('fails on a roster for another game or without two teams', () => {
      parseError(MODERN, MODERN_ROSTER, MODERN_GAME + 1);
      parseError(MODERN, {
         ...MODERN_ROSTER,
         homeTeam: { id: MODERN_ROSTER.awayTeam.id },
      });
   });

   it('fails on a report printed for another game', () => {
      const other = { ...MODERN_ROSTER, id: MODERN_GAME + 1 };
      expect(parseError(MODERN, other)).toContain(
         `Playing Roster report is not for game ${MODERN_GAME + 1}`,
      );
   });

   it('fails on a truncated report', () => {
      expect(parseError(MODERN.slice(0, MODERN.length / 2))).toContain(
         'Incomplete Playing Roster HTML',
      );
   });

   it('fails on the 2006-07 markup and on markup it does not recognise', () => {
      const older =
         '<html><head><title>NHL On-line ReportViewer</title></head><body><table><tr><td>Club Playing Roster</td></tr></table></body></html>';
      expect(parseError(older)).toContain('Unsupported');
      const empty = replaced(
         MODERN,
         /<tr id="HeadCoaches"[\s\S]*?<\/tr>\s*<tr>\s*<td width="100%"/,
         '<tr><td width="100%"',
      );
      expect(parseError(empty)).toContain('Unsupported');
   });

   it('fails on an unknown position', () => {
      const html = replaced(
         MODERN,
         '<td align="center" width="15%" class="bold">D</td>',
         '<td align="center" width="15%" class="bold">X</td>',
      );
      expect(parseError(html)).toContain('Invalid roster position X');
   });

   it('fails on a bad sweater number', () => {
      const html = replaced(
         MODERN,
         'class="">5</td>',
         'class="">five</td>',
      );
      expect(parseError(html)).toContain('Invalid sweater number "five"');
   });

   it('fails on a row with the wrong number of cells', () => {
      const html = replaced(
         MODERN,
         '<td align="left" width="70%" class="">TY EMBERSON</td>',
         '',
      );
      expect(parseError(html)).toContain('Roster row has 2 cells');
   });

   it('warns when the captain marker and the style disagree', () => {
      const html = replaced(
         MODERN,
         'LEON DRAISAITL  (A)',
         'LEON DRAISAITL',
      );
      const report = parsed(html);
      expect(report.warnings).toEqual([
         'Captain marker and style disagree for LEON DRAISAITL',
      ]);
      // The printed marker counts, not the style
      expect(
         report.awayTeam.players.find((p) => p.name === 'LEON DRAISAITL')
            ?.captaincy,
      ).toBeNull();
      expect(parsed().warnings).toEqual([]);
   });

   it('fails on an unknown style', () => {
      const html = replaced(
         MODERN,
         'class="bold">EVAN BOUCHARD',
         'class="bold + underline">EVAN BOUCHARD',
      );
      // Only the name cell changed, so the row is inconsistent as well
      expect(parseError(html)).toContain('Unknown roster style underline');
   });

   it('fails on inconsistent styles within a row', () => {
      const html = replaced(
         MODERN,
         'class="bold">EVAN BOUCHARD',
         'class="">EVAN BOUCHARD',
      );
      expect(parseError(html)).toContain('Inconsistent roster row styles');
   });

   it('fails without exactly one head coach per team', () => {
      expect(
         parseError(replaced(MODERN, '<td>Mike Babcock</td>', '')),
      ).toContain('head coaches');
      expect(
         parseError(
            replaced(
               MODERN,
               '<td>Mike Babcock</td>',
               '<td>A</td></tr><tr><td>B</td></tr><tr><td>C</td>',
            ),
         ),
      ).toContain('head coaches');
   });

   it('fails on an official without a sweater number', () => {
      const html = replaced(MODERN, '#43 Morgan MacPhee', 'Morgan MacPhee');
      expect(parseError(html)).toContain('Invalid official');
   });

   it('fails on an unreadable scratches cell', () => {
      const html = replaced(
         NO_SCRATCHES,
         '<td>&nbsp;</td>',
         '<td>unexpected text</td>',
      );
      expect(parseError(html, NO_SCRATCHES_ROSTER)).toContain(
         'Unreadable scratches cell',
      );
   });
});

describe('reports.playingRoster fetching', () => {
   const originalFetch = globalThis.fetch;
   const originalLogLevel = config.logLevel;
   afterEach(() => {
      globalThis.fetch = originalFetch;
      config.logLevel = originalLogLevel;
   });
   const REPORT_URL =
      'https://www.nhl.com/scores/htmlreports/20262027/RO020494.HTM';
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
      const result: APIResult<PlayingRosterReport> =
         await playingRoster(MODERN_GAME);
      expect(result.success).toBeTrue();
      if (result.success)
         expect(result.data.awayTeam.players).toHaveLength(20);
      expect(calls.sort()).toEqual([PBP_URL, REPORT_URL]);
   });

   it('reuses a supplied roster', async () => {
      const calls = respond();
      const result = await playingRoster(MODERN_GAME, {
         playByPlay: MODERN_ROSTER,
      });
      expect(result.success).toBeTrue();
      expect(calls).toEqual([REPORT_URL]);
   });

   it('returns raw HTML without the roster request', async () => {
      const calls = respond('unchanged HTML');
      const result: APIResult<string> = await playingRoster(MODERN_GAME, {
         raw: true,
         playByPlay: { ...MODERN_ROSTER, id: 0 },
      });
      expect(result).toEqual({ success: true, data: 'unchanged HTML' });
      expect(calls).toEqual([REPORT_URL]);
   });

   it('propagates an unpublished report without a roster request', async () => {
      const calls = respond(MODERN, 404);
      const result = await playingRoster(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success)
         expect(result.error).toBeInstanceOf(NotFoundError);
      expect(calls).toEqual([REPORT_URL]);
   });

   it('propagates a roster failure', async () => {
      respond(MODERN, 200, 404);
      const result = await playingRoster(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success)
         expect(result.error).toBeInstanceOf(NotFoundError);
   });

   it('names the report URL on a parse failure', async () => {
      respond('<html>not a report</html>');
      const result = await playingRoster(MODERN_GAME);
      expect(result.success).toBeFalse();
      if (!result.success) {
         expect(result.error).toBeInstanceOf(ParseError);
         expect(result.error.context.endpoint).toBe(REPORT_URL);
      }
   });

   it('validates inputs before fetching', async () => {
      const calls = respond();
      for (const result of [
         await playingRoster(123),
         await playingRoster(MODERN_GAME, {
            playByPlay: { ...MODERN_ROSTER, id: MODERN_GAME + 1 },
         }),
         await playingRoster(MODERN_GAME, {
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
      const options: PlayingRosterOptions = { raw: false };
      const result: APIResult<PlayingRosterReport | string> =
         await playingRoster(MODERN_GAME, options);
      expect(result.success).toBeTrue();
   });
});

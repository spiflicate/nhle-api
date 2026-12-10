/**
 * The HTML Event Summary report (ES): the per-player box score for both
 * teams, with team totals and shot and faceoff summaries.
 *
 * Read from 2008-09 on. Reports of 2005-06 to 2007-08 use other markup
 * and give a ParseError. Sweater numbers are joined to NHL player IDs with
 * the game's JSON roster, as `reports.shifts` does; an unmapped or
 * ambiguous number is a ParseError, never a guess.
 *
 * The report prints a blank for a zero. Every count below is a number, with
 * blanks read as 0. Each team's printed totals must equal the sum of its
 * rows (and the shot and faceoff summaries must agree with them); a total
 * that doesn't add up is listed in `warnings`, with the figures as printed.
 */
import type { APIResult } from '#/client/types.ts';
import { ParseError } from '#/errors/index.ts';
import type { PositionCode } from '#/types/index.ts';
import { cells, descendants, nodeText, readReport } from './html.ts';
import type { ShiftRoster } from './shifts.ts';
import { collectWarnings, inconsistent } from './warnings.ts';

/** Counting stats shared by a player row and a team's totals row. */
export interface EventSummaryStats {
   goals: number;
   assists: number;
   points: number;
   /** Signed, e.g. `-2`; 0 when the report prints nothing. */
   plusMinus: number;
   /** Number of penalties (the report's `PN`). */
   penalties: number;
   penaltyMinutes: number;
   /** Shots on goal (`S`). */
   shots: number;
   /** Shot attempts by this player that were blocked (`A/B`). */
   attemptsBlocked: number;
   /** Shot attempts that missed the net (`MS`). */
   missedShots: number;
   /** Hits given (`HT`). */
   hits: number;
   giveaways: number;
   takeaways: number;
   /** Shots blocked by this player (`BS`). */
   blockedShots: number;
   faceoffsWon: number;
   faceoffsLost: number;
   /** Whole percent as printed (`F%`); null when no faceoffs were taken. */
   faceoffPct: number | null;
}

/** Time on ice, all `MM:SS` (minutes can exceed 59 in theory, not in practice). */
export interface EventSummaryToi {
   total: string;
   shifts: number;
   /** Average shift length. */
   average: string;
   powerPlay: string;
   shorthanded: string;
   evenStrength: string;
}

/**
 * One dressed player. Goalies are listed too, without time on ice (the
 * report prints none for them) and mostly without stats.
 */
export interface EventSummaryPlayer extends EventSummaryStats {
   playerId: number;
   sweaterNumber: number;
   /** As printed in the report. */
   position: PositionCode;
   /** As printed in the report, e.g. `ERIKSSON EK, JOEL`. */
   name: string;
   /** Null for goalies and for a skater with no ice time. */
   toi: EventSummaryToi | null;
}

/** Goals and shots on goal, as in the report's shots summary (`3-24`). */
export interface EventSummaryShots {
   goals: number;
   shots: number;
}

/** Faceoffs won out of all faceoffs taken (`22-46/48%`). */
export interface EventSummaryFaceoffs {
   won: number;
   total: number;
   /** Whole percent as printed; null when the report prints nothing (no faceoffs). */
   pct: number | null;
}

/** A report's totals by strength: even strength, power play, shorthanded, all. */
export interface ByStrength<T> {
   ev: T;
   pp: T;
   sh: T;
   total: T;
}

export interface EventSummaryTeam {
   id: number;
   /** As printed, e.g. `EDMONTON OILERS`. */
   name: string;
   /** Skaters and goalies in report order. */
   players: EventSummaryPlayer[];
   /** The `TEAM PENALTY` row (bench penalties); null when there is none. */
   teamPenalty: { penalties: number; penaltyMinutes: number } | null;
   /** The `TEAM TOTALS` row; its penalties include the team penalty row. */
   totals: EventSummaryStats;
   /** Goals-shots on goal by strength. */
   shotsSummary: ByStrength<EventSummaryShots>;
   faceoffSummary: ByStrength<EventSummaryFaceoffs>;
}

export interface EventSummaryReport {
   gameId: number;
   source: 'html';
   awayTeam: EventSummaryTeam;
   homeTeam: EventSummaryTeam;
   /**
    * Figures the report prints that contradict each other (a total that
    * isn't the sum of its rows, a percentage that doesn't match its
    * counts), one message each. The data is as printed; empty when the
    * report is consistent.
    */
   warnings: string[];
}

const POSITIONS: readonly string[] = ['C', 'L', 'R', 'D', 'G'];
const STATS_HEADINGS = [
   'G',
   'A',
   'P',
   '+/-',
   'PN',
   'PIM',
   'TOI',
   'S',
   'A/B',
   'MS',
   'HT',
   'GV',
   'TK',
   'BS',
   'FW',
   'FL',
   'F%',
];
const TOI_HEADINGS = ['TOT', 'SHF', 'AVG', 'PP', 'SH', 'EV'];
const STRENGTH_HEADINGS = ['EV', 'PP', 'SH', 'TOT'];
const SHOTS_TITLE = 'SHOTS SUMMARY (Goals-Shots On Goal)';
const FACEOFF_TITLE =
   'FACE-OFF SUMMARY (Face-offs Won-Face-offs Total / Percentage)';

function positive(value: unknown): value is number {
   return (
      typeof value === 'number' && Number.isSafeInteger(value) && value > 0
   );
}

function fail(message: string): never {
   throw new ParseError(message);
}

/** A count; the report prints a blank for zero. */
function count(value: string | undefined, what: string): number {
   if (value === '') return 0;
   if (value === undefined || !/^\d{1,4}$/.test(value))
      fail(`Invalid ${what}: ${value}`);
   return Number(value);
}

function signed(value: string | undefined, what: string): number {
   if (value === '') return 0;
   if (value === undefined || !/^(?:[+-]\d{1,3}|0)$/.test(value))
      fail(`Invalid ${what}: ${value}`);
   return Number(value);
}

function percent(value: string | undefined, what: string): number | null {
   if (value === '') return null;
   if (
      value === undefined ||
      !/^\d{1,3}$/.test(value) ||
      Number(value) > 100
   )
      fail(`Invalid ${what}: ${value}`);
   return Number(value);
}

function clock(value: string | undefined, what: string): string {
   if (value === undefined || !/^\d{2}:[0-5]\d$/.test(value))
      fail(`Invalid ${what}: ${value}`);
   return value;
}

function seconds(value: string): number {
   const [minutes, secs] = value.split(':').map(Number);
   return (minutes ?? 0) * 60 + (secs ?? 0);
}

/** Round half up, as the report does for percentages. */
function pct(won: number, lost: number): number | null {
   return won + lost === 0
      ? null
      : Math.floor((won * 100) / (won + lost) + 0.5);
}

function same(
   actual: readonly string[],
   expected: readonly string[],
): boolean {
   return (
      actual.length === expected.length &&
      actual.every((value, index) => value === expected[index])
   );
}

/** The stat columns, after the identity cells, in `cells` order. */
function stats(
   c: readonly string[],
   offset: number,
   what: string,
): EventSummaryStats {
   // c[offset + 0..5] G A P +/- PN PIM; c[offset + 6..11] is TOI (separate);
   // c[offset + 12..] S A/B MS HT GV TK BS FW FL F%.
   const at = (n: number) => c[offset + n];
   const goals = count(at(0), `goals for ${what}`);
   const assists = count(at(1), `assists for ${what}`);
   const points = count(at(2), `points for ${what}`);
   if (goals + assists !== points)
      inconsistent(`Points don't add up for ${what}`);
   const faceoffsWon = count(at(12 + 7), `faceoffs won for ${what}`);
   const faceoffsLost = count(at(12 + 8), `faceoffs lost for ${what}`);
   const faceoffPct = percent(at(12 + 9), `faceoff % for ${what}`);
   if (faceoffPct !== pct(faceoffsWon, faceoffsLost))
      inconsistent(`Faceoff % doesn't match faceoffs for ${what}`);
   return {
      goals,
      assists,
      points,
      plusMinus: signed(at(3), `plus/minus for ${what}`),
      penalties: count(at(4), `penalties for ${what}`),
      penaltyMinutes: count(at(5), `penalty minutes for ${what}`),
      shots: count(at(12), `shots for ${what}`),
      attemptsBlocked: count(at(13), `attempts blocked for ${what}`),
      missedShots: count(at(14), `missed shots for ${what}`),
      hits: count(at(15), `hits for ${what}`),
      giveaways: count(at(16), `giveaways for ${what}`),
      takeaways: count(at(17), `takeaways for ${what}`),
      blockedShots: count(at(18), `blocked shots for ${what}`),
      faceoffsWon,
      faceoffsLost,
      faceoffPct,
   };
}

function toi(
   c: readonly string[],
   offset: number,
   what: string,
): EventSummaryToi | null {
   const printed = c.slice(offset, offset + 6);
   if (printed.every((value) => value === '')) return null;
   const result: EventSummaryToi = {
      total: clock(printed[0], `time on ice for ${what}`),
      shifts: count(printed[1], `shifts for ${what}`),
      average: clock(printed[2], `average shift for ${what}`),
      powerPlay: clock(printed[3], `power-play time for ${what}`),
      shorthanded: clock(printed[4], `shorthanded time for ${what}`),
      evenStrength: clock(printed[5], `even-strength time for ${what}`),
   };
   if (
      result.shifts < 1 ||
      seconds(result.total) !==
         seconds(result.powerPlay) +
            seconds(result.shorthanded) +
            seconds(result.evenStrength)
   )
      inconsistent(`Time on ice doesn't add up for ${what}`);
   return result;
}

function mapPlayer(
   roster: ShiftRoster,
   teamId: number,
   number: string | undefined,
): number {
   if (number === undefined || !/^\d{1,2}$/.test(number))
      fail(`Invalid sweater number: ${number}`);
   const ids = new Set(
      roster.rosterSpots
         .filter(
            (spot) =>
               spot.teamId === teamId &&
               spot.sweaterNumber === Number(number),
         )
         .map((spot) => spot.playerId),
   );
   const [playerId] = ids;
   if (ids.size !== 1 || !positive(playerId))
      fail(`Unmapped or ambiguous sweater ${number} for team ${teamId}`);
   return playerId;
}

const SUM_KEYS = [
   'goals',
   'assists',
   'points',
   'plusMinus',
   'penalties',
   'penaltyMinutes',
   'shots',
   'attemptsBlocked',
   'missedShots',
   'hits',
   'giveaways',
   'takeaways',
   'blockedShots',
   'faceoffsWon',
   'faceoffsLost',
] as const satisfies readonly (keyof EventSummaryStats)[];

interface Section {
   name: string;
   players: EventSummaryPlayer[];
   teamPenalty: EventSummaryTeam['teamPenalty'];
   totals: EventSummaryStats;
}

/** One team: heading row at `start`, then the TOI heading and the rows. */
function section(
   table: readonly (readonly string[])[],
   start: number,
   teamId: number,
   roster: ShiftRoster,
): Section {
   const name = table[start]?.[0] ?? '';
   if (!same(table[start + 1] ?? [], TOI_HEADINGS))
      fail(`Unreadable column headings for ${name}`);
   const players: EventSummaryPlayer[] = [];
   let teamPenalty: Section['teamPenalty'] = null;
   for (let index = start + 2; ; index++) {
      const c = table[index];
      if (!c) fail(`No team totals for ${name}`);
      if (c[0] === 'TEAM TOTALS') {
         if (c.length !== 23) fail(`Unreadable team totals for ${name}`);
         // 7 cells, 6 of TOI (blank), then the rest; pad to a player row's shape.
         const padded = ['', '', ...c];
         if (padded.slice(9, 15).some((value) => value !== ''))
            fail(`Unexpected time on ice in team totals for ${name}`);
         const totals = stats(padded, 3, `${name} totals`);
         if (!players.length) fail(`No players for ${name}`);
         for (const key of SUM_KEYS) {
            const sum =
               players.reduce((total, p) => total + p[key], 0) +
               (key === 'penalties'
                  ? (teamPenalty?.penalties ?? 0)
                  : key === 'penaltyMinutes'
                    ? (teamPenalty?.penaltyMinutes ?? 0)
                    : 0);
            if (sum !== totals[key])
               inconsistent(
                  `${name} ${key} don't add up to the team totals`,
               );
         }
         return { name, players, teamPenalty, totals };
      }
      if (c.length !== 25)
         fail(`Row has ${c.length} cells, expected 25 (${name})`);
      if (c[2] === 'TEAM PENALTY') {
         if (
            teamPenalty ||
            c[0] !== '' ||
            c[1] !== '' ||
            c.slice(3, 7).some((value) => value !== '') ||
            c.slice(9).some((value) => value !== '')
         )
            fail(`Unreadable team penalty row for ${name}`);
         teamPenalty = {
            penalties: count(c[7], `team penalties for ${name}`),
            penaltyMinutes: count(c[8], `team penalty minutes for ${name}`),
         };
         continue;
      }
      if (teamPenalty) fail(`Player after the team penalty row (${name})`);
      const position = c[1];
      const playerName = c[2];
      if (!position || !POSITIONS.includes(position))
         fail(`Invalid position ${position} for ${name}`);
      if (!playerName) fail(`Missing player name on ${name}`);
      const what = `${playerName} (${c[0]})`;
      const playerToi = toi(c, 9, what);
      if (position === 'G' && playerToi)
         fail(`Unexpected time on ice for goalie ${what}`);
      players.push({
         playerId: mapPlayer(roster, teamId, c[0]),
         sweaterNumber: Number(c[0]),
         position: position as PositionCode,
         name: playerName,
         ...stats(c, 3, what),
         toi: playerToi,
      });
   }
}

/** `3-24` goals-shots; blank (none) is 0-0 */
function shotsCell(value: string | undefined): EventSummaryShots {
   if (value === '') return { goals: 0, shots: 0 };
   const match = /^(\d+)-(\d+)$/.exec(value ?? '');
   if (!match) fail(`Invalid shots summary: ${value}`);
   const goals = Number(match[1]);
   const shots = Number(match[2]);
   if (goals > shots) fail(`Invalid shots summary: ${value}`);
   return { goals, shots };
}

/** `22-46/48%` won-total/percent; blank (none) is 0 of 0 */
function faceoffCell(value: string | undefined): EventSummaryFaceoffs {
   if (value === '') return { won: 0, total: 0, pct: null };
   const match = /^(\d+)-(\d+)\/(\d+)%$/.exec(value ?? '');
   if (!match) fail(`Invalid faceoff summary: ${value}`);
   const won = Number(match[1]);
   const total = Number(match[2]);
   const printed = Number(match[3]);
   if (won > total || printed !== pct(won, total - won))
      fail(`Invalid faceoff summary: ${value}`);
   return { won, total, pct: printed };
}

function byStrength<T>(
   values: readonly string[],
   read: (value: string | undefined) => T,
   what: string,
): ByStrength<T> {
   if (values.length !== 4) fail(`Unreadable ${what}`);
   return {
      ev: read(values[0]),
      pp: read(values[1]),
      sh: read(values[2]),
      total: read(values[3]),
   };
}

/**
 * The two summaries sit above the player tables: a title row, then for each
 * team (away first) a strength heading row and a values row, plus a 5v5...3v3
 * breakdown pair per team in the shots summary.
 */
function summaries(table: readonly (readonly string[])[]): {
   shots: [ByStrength<EventSummaryShots>, ByStrength<EventSummaryShots>];
   faceoffs: [
      ByStrength<EventSummaryFaceoffs>,
      ByStrength<EventSummaryFaceoffs>,
   ];
} {
   const only = (title: string): number => {
      const found = table.flatMap((c, i) => (c[0] === title ? [i] : []));
      if (found.length !== 1 || !found[0])
         fail(`Unsupported Event Summary format (no ${title})`);
      return found[0];
   };
   const shotsAt = only(SHOTS_TITLE);
   const faceoffAt = only(FACEOFF_TITLE);
   const shotRows = (team: number) => {
      const heading = table[shotsAt + 1 + team * 4];
      const values = table[shotsAt + 2 + team * 4];
      const breakdown = table[shotsAt + 3 + team * 4];
      if (
         !heading ||
         !same(heading, STRENGTH_HEADINGS) ||
         !values ||
         breakdown?.length !== 9 ||
         table[shotsAt + 4 + team * 4]?.length !== 9
      )
         fail('Unreadable shots summary');
      return byStrength(values, shotsCell, 'shots summary');
   };
   const faceoffRows = (team: number) => {
      const heading = table[faceoffAt + 1 + team * 2];
      const values = table[faceoffAt + 2 + team * 2];
      if (!heading || !same(heading, STRENGTH_HEADINGS) || !values)
         fail('Unreadable faceoff summary');
      return byStrength(values, faceoffCell, 'faceoff summary');
   };
   const result = {
      shots: [shotRows(0), shotRows(1)] as [
         ByStrength<EventSummaryShots>,
         ByStrength<EventSummaryShots>,
      ],
      faceoffs: [faceoffRows(0), faceoffRows(1)] as [
         ByStrength<EventSummaryFaceoffs>,
         ByStrength<EventSummaryFaceoffs>,
      ],
   };
   for (const s of result.shots) {
      if (
         s.ev.goals + s.pp.goals + s.sh.goals !== s.total.goals ||
         s.ev.shots + s.pp.shots + s.sh.shots !== s.total.shots
      )
         inconsistent("Strength totals don't add up in the shots summary");
   }
   for (const s of result.faceoffs) {
      if (
         s.ev.won + s.pp.won + s.sh.won !== s.total.won ||
         s.ev.total + s.pp.total + s.sh.total !== s.total.total
      )
         inconsistent(
            "Strength totals don't add up in the faceoff summary",
         );
   }
   return result;
}

function readEventSummary(
   gameId: number,
   html: string,
   roster: ShiftRoster,
): APIResult<Omit<EventSummaryReport, 'warnings'>> {
   try {
      if (
         roster.id !== gameId ||
         !positive(roster.homeTeam?.id) ||
         !positive(roster.awayTeam?.id) ||
         roster.homeTeam.id === roster.awayTeam.id ||
         !Array.isArray(roster.rosterSpots)
      ) {
         throw new ParseError('Invalid game-specific roster');
      }
      const root = readReport(html, 'Event Summary');
      // Rows that hold no table themselves, in document order, as text cells.
      const table = descendants(root, 'tr')
         .filter((row) =>
            cells(row).every((cell) => !descendants(cell, 'tr').length),
         )
         .map((row) => cells(row).map(nodeText));

      const gameNumber = String(gameId % 10000).padStart(4, '0');
      if (
         !table.some((c) => c.length === 1 && c[0] === `Game ${gameNumber}`)
      )
         fail(`Event Summary report is not for game ${gameId}`);

      const headings = table.flatMap((c, index) =>
         c.length === 18 && same(c.slice(1), STATS_HEADINGS) && c[0]
            ? [index]
            : [],
      );
      const [awayAt, homeAt, ...extra] = headings;
      if (awayAt === undefined || homeAt === undefined || extra.length)
         fail('Unsupported Event Summary format (no team tables)');

      const away = section(table, awayAt, roster.awayTeam.id, roster);
      const home = section(table, homeAt, roster.homeTeam.id, roster);
      // The title rows name each team and whether it is the away or home side.
      for (const [side, team] of [
         ['Away', away],
         ['Home', home],
      ] as const) {
         const printed = `${team.name} Game`;
         if (
            !table.some(
               (c) =>
                  c.length === 1 &&
                  c[0]?.startsWith(printed) &&
                  new RegExp(`^Game \\d+ ${side} Game \\d+$`).test(
                     c[0].slice(team.name.length + 1),
                  ),
            )
         )
            fail(`${team.name} is not printed as the ${side} team`);
      }

      const { shots, faceoffs } = summaries(table);
      const build = (
         team: Section,
         id: number,
         index: 0 | 1,
      ): EventSummaryTeam => {
         const shotsSummary = shots[index];
         const faceoffSummary = faceoffs[index];
         if (
            team.totals.goals !== shotsSummary.total.goals ||
            team.totals.shots !== shotsSummary.total.shots ||
            team.totals.faceoffsWon !== faceoffSummary.total.won ||
            team.totals.faceoffsWon + team.totals.faceoffsLost !==
               faceoffSummary.total.total
         )
            inconsistent(
               `${team.name} totals don't match the shot/faceoff summary`,
            );
         return {
            id,
            name: team.name,
            players: team.players,
            teamPenalty: team.teamPenalty,
            totals: team.totals,
            shotsSummary,
            faceoffSummary,
         };
      };
      return {
         success: true,
         data: {
            gameId,
            source: 'html',
            awayTeam: build(away, roster.awayTeam.id, 0),
            homeTeam: build(home, roster.homeTeam.id, 1),
         },
      };
   } catch (error) {
      if (error instanceof ParseError) return { success: false, error };
      return {
         success: false,
         error: new ParseError('Unable to parse the Event Summary report', {
            cause: error,
         }),
      };
   }
}

export function parseEventSummary(
   gameId: number,
   html: string,
   roster: ShiftRoster,
): APIResult<EventSummaryReport> {
   const { value, warnings } = collectWarnings(() =>
      readEventSummary(gameId, html, roster),
   );
   return value.success
      ? { success: true, data: { ...value.data, warnings } }
      : value;
}

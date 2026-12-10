/**
 * The HTML shot summary report (SS): goals and shots on goal by team and by
 * player, per period and by strength.
 *
 * Read from 2007-08 on; checked against the JSON play-by-play and boxscore
 * from 2010-11 on (earlier JSON lacks situation codes). Markup the parser
 * doesn't recognise gives a ParseError. Sweater numbers are joined
 * to NHL player IDs with the game's JSON roster, as `reports.shifts` does; an
 * unmapped or ambiguous number is a ParseError, never a guess. Every sum the
 * report implies (periods, strengths, situations, players) is checked; a
 * sum that doesn't add up is listed in `warnings`, with the figures as
 * printed. The one exception: the strength cells of a player's TOT row are
 * sometimes wrong in published reports, so a player's strength totals are
 * summed from the period rows and those cells are ignored.
 */
import type { APIResult } from '#/client/types.ts';
import { ParseError } from '#/errors/index.ts';
import {
   descendants,
   nodeText,
   type ReportNode,
   readReport,
   rows,
} from './html.ts';
import type { ReportStrength } from './play-by-play.ts';
import type { ShiftRoster } from './shifts.ts';
import { collectWarnings, inconsistent } from './warnings.ts';

/** Goals and shots on goal, from a printed `goals-shots` cell. A goal is also a shot. */
export interface ShotCount {
   goals: number;
   shots: number;
}

/**
 * Skater counts for the team the shots are credited to: `EV` is 5v5, 4v4
 * and 3v3; `PP` is 5v4, 5v3 and 4v3; `SH` is 4v5, 3v5 and 3v4. Empty cells
 * are zero.
 */
export interface ShotsByStrength {
   EV: ShotCount;
   PP: ShotCount;
   SH: ShotCount;
   total: ShotCount;
}

/** Skaters on the ice as `shooting team v opponent`, e.g. `5v4` is a power play. */
export type ShotSituation =
   | '5v5'
   | '5v4'
   | '5v3'
   | '4v5'
   | '4v4'
   | '4v3'
   | '3v5'
   | '3v4'
   | '3v3';

export interface TeamShotCounts extends ShotsByStrength {
   situations: Record<ShotSituation, ShotCount>;
}

export interface TeamShotPeriod extends TeamShotCounts {
   /** 1-3, then 4 and up for overtime (printed `OT` in the regular season). */
   period: number;
}

export interface PlayerShotPeriod extends ShotsByStrength {
   period: number;
}

/**
 * A skater (or goalie) with at least one row in the player summary.
 * Names are as printed (upper case); the report doesn't list goalie saves.
 */
export interface ShotSummaryPlayer {
   playerId: number;
   sweaterNumber: number;
   firstName: string;
   lastName: string;
   periods: PlayerShotPeriod[];
   total: ShotsByStrength;
}

export interface ShotSummaryTeam {
   id: number;
   /** As printed, e.g. `EDMONTON OILERS`. */
   name: string;
   periods: TeamShotPeriod[];
   total: TeamShotCounts;
   /** In report order (by sweater number). */
   players: ShotSummaryPlayer[];
}

/** Shootout attempts are not in this report. */
export interface ShotSummaryReport {
   gameId: number;
   source: 'html';
   awayTeam: ShotSummaryTeam;
   homeTeam: ShotSummaryTeam;
   /**
    * Figures the report prints that contradict each other (a total that
    * isn't the sum of its rows, a percentage that doesn't match its
    * counts), one message each. The data is as printed; empty when the
    * report is consistent.
    */
   warnings: string[];
}

const SITUATIONS: readonly ShotSituation[] = [
   '5v5',
   '5v4',
   '5v3',
   '4v5',
   '4v4',
   '4v3',
   '3v5',
   '3v4',
   '3v3',
];
const STRENGTH_OF: Record<ShotSituation, ReportStrength> = {
   '5v5': 'EV',
   '4v4': 'EV',
   '3v3': 'EV',
   '5v4': 'PP',
   '5v3': 'PP',
   '4v3': 'PP',
   '4v5': 'SH',
   '3v5': 'SH',
   '3v4': 'SH',
};
const STRENGTH_HEADER = ['Per', 'EV', 'PP', 'SH', 'TOT'];
const SITUATION_HEADER = ['Per', ...SITUATIONS];

function positive(value: unknown): value is number {
   return (
      typeof value === 'number' && Number.isSafeInteger(value) && value > 0
   );
}

const zero = (): ShotCount => ({ goals: 0, shots: 0 });

function add(a: ShotCount, b: ShotCount): ShotCount {
   return { goals: a.goals + b.goals, shots: a.shots + b.shots };
}

function same(a: ShotCount, b: ShotCount): boolean {
   return a.goals === b.goals && a.shots === b.shots;
}

function sum(counts: ShotCount[]): ShotCount {
   return counts.reduce(add, zero());
}

/** A `goals-shots` cell; an empty cell is zero. */
function count(value: string, where: string): ShotCount {
   if (value === '') return zero();
   const match = /^(\d{1,3})-(\d{1,3})$/.exec(value);
   const goals = Number(match?.[1]);
   const shots = Number(match?.[2]);
   if (!match || goals > shots)
      throw new ParseError(`Invalid goals-shots ${value} in ${where}`);
   return { goals, shots };
}

interface Row<K extends string> {
   label: string;
   values: Record<K, ShotCount>;
}

/** A table of `Per` rows and `goals-shots` columns, ending with `TOT`. */
function grid<K extends string>(
   table: string[][],
   header: readonly string[],
   where: string,
): { periods: Row<K>[]; total: Row<K>['values'] } {
   const [head, ...body] = table;
   if (!head || head.join('|') !== header.join('|'))
      throw new ParseError(`Unexpected column headings in ${where}`);
   const parsed = body.map((row): Row<K> => {
      if (row.length !== header.length)
         throw new ParseError(
            `Row has ${row.length} cells, expected ${header.length}, in ${where}`,
         );
      const [label = '', ...values] = row;
      return {
         label,
         values: Object.fromEntries(
            values.map((value, i) => [
               header[i + 1],
               count(value, `${where}, period ${label}`),
            ]),
         ) as Record<K, ShotCount>,
      };
   });
   const total = parsed.pop();
   if (total?.label !== 'TOT' || !parsed.length)
      throw new ParseError(`Missing period rows or total in ${where}`);
   return { periods: parsed, total: total.values };
}

/** Period labels must run 1, 2, 3, ...; the fourth may print as `OT`. */
function periodNumbers(labels: string[], where: string): number[] {
   return labels.map((label, i) => {
      const period = i + 1;
      if (label !== String(period) && !(period === 4 && label === 'OT'))
         throw new ParseError(`Unexpected period ${label} in ${where}`);
      return period;
   });
}

function expectEqual(a: ShotCount, b: ShotCount, what: string): void {
   if (!same(a, b))
      inconsistent(
         `${what} don't add up: ${a.goals}-${a.shots} vs ${b.goals}-${b.shots}`,
      );
}

/** Per-strength columns with `total` checked against their sum. */
function byStrength(
   values: Record<'EV' | 'PP' | 'SH' | 'TOT', ShotCount>,
   where: string,
): ShotsByStrength {
   expectEqual(
      sum([values.EV, values.PP, values.SH]),
      values.TOT,
      `Strengths in ${where}`,
   );
   return {
      EV: values.EV,
      PP: values.PP,
      SH: values.SH,
      total: values.TOT,
   };
}

function teamCounts(
   strength: Record<'EV' | 'PP' | 'SH' | 'TOT', ShotCount>,
   situation: Record<ShotSituation, ShotCount>,
   where: string,
): TeamShotCounts {
   for (const key of ['EV', 'PP', 'SH'] as const) {
      expectEqual(
         sum(
            SITUATIONS.filter((s) => STRENGTH_OF[s] === key).map(
               (s) => situation[s],
            ),
         ),
         strength[key],
         `Situations and ${key} in ${where}`,
      );
   }
   return { ...byStrength(strength, where), situations: situation };
}

/** The per-period rows must sum to the TOT row, column by column. */
function expectPeriodsSum<K extends string>(
   periods: Row<K>[],
   total: Record<K, ShotCount>,
   where: string,
): void {
   for (const key of Object.keys(total) as K[]) {
      expectEqual(
         sum(periods.map((p) => p.values[key])),
         total[key],
         `Periods in ${where} (${key})`,
      );
   }
}

function teamSummary(
   name: string,
   strength: string[][],
   situation: string[][],
): Pick<ShotSummaryTeam, 'periods' | 'total'> & { labels: string } {
   const where = `team summary of ${name}`;
   const s = grid<'EV' | 'PP' | 'SH' | 'TOT'>(
      strength,
      STRENGTH_HEADER,
      where,
   );
   const d = grid<ShotSituation>(situation, SITUATION_HEADER, where);
   expectPeriodsSum(s.periods, s.total, where);
   expectPeriodsSum(d.periods, d.total, where);
   const numbers = periodNumbers(
      s.periods.map((p) => p.label),
      where,
   );
   if (
      d.periods.map((p) => p.label).join() !==
      s.periods.map((p) => p.label).join()
   )
      throw new ParseError(`Period rows differ between tables in ${where}`);
   return {
      labels: s.periods.map((p) => p.label).join(),
      periods: numbers.map((period, i) => ({
         period,
         ...teamCounts(
            s.periods[i]?.values as Record<
               'EV' | 'PP' | 'SH' | 'TOT',
               ShotCount
            >,
            d.periods[i]?.values as Record<ShotSituation, ShotCount>,
            `${where}, period ${period}`,
         ),
      })),
      total: teamCounts(s.total, d.total, where),
   };
}

function playerSummary(
   teamId: number,
   roster: ShiftRoster,
   head: string[][],
   data: string[][],
   expectedLabels: string,
): ShotSummaryPlayer {
   if (
      head.length !== 3 ||
      head.some((row) => row.length !== 1) ||
      !/^\d{1,2}$/.test(head[0]?.[0] ?? '') ||
      !head[1]?.[0] ||
      !head[2]?.[0]
   )
      throw new ParseError(
         'Unreadable player heading in the player summary',
      );
   const number = head[0]?.[0] ?? '';
   const firstName = head[1]?.[0] ?? '';
   const lastName = head[2]?.[0] ?? '';
   const where = `player ${number} ${firstName} ${lastName}`;
   const g = grid<'EV' | 'PP' | 'SH' | 'TOT'>(
      [STRENGTH_HEADER, ...data],
      STRENGTH_HEADER,
      where,
   );
   const labels = g.periods.map((p) => p.label).join();
   if (labels !== expectedLabels)
      throw new ParseError(
         `Period rows differ from the team's in ${where}`,
      );
   const numbers = periodNumbers(
      g.periods.map((p) => p.label),
      where,
   );
   const sweaterNumber = Number(number);
   const ids = new Set(
      roster.rosterSpots
         .filter(
            (spot) =>
               spot.teamId === teamId &&
               spot.sweaterNumber === sweaterNumber,
         )
         .map((spot) => spot.playerId),
   );
   const [playerId] = ids;
   if (ids.size !== 1 || !positive(playerId))
      throw new ParseError(
         `Unmapped or ambiguous sweater ${number} for team ${teamId}`,
      );
   const periods = numbers.map((period, i) => ({
      period,
      ...byStrength(
         g.periods[i]?.values as Record<
            'EV' | 'PP' | 'SH' | 'TOT',
            ShotCount
         >,
         `${where}, period ${period}`,
      ),
   }));
   // The strength cells of a player's TOT row are not reliable (a stray count
   // shows up in them in roughly one player per game, which the JSON
   // play-by-play does not support), so the totals are summed from the
   // period rows; the TOT cell is still checked against them.
   const total: ShotsByStrength = {
      EV: sum(periods.map((p) => p.EV)),
      PP: sum(periods.map((p) => p.PP)),
      SH: sum(periods.map((p) => p.SH)),
      total: sum(periods.map((p) => p.total)),
   };
   expectEqual(total.total, g.total.TOT, `Periods in ${where}`);
   return {
      playerId,
      sweaterNumber,
      firstName,
      lastName,
      periods,
      total,
   };
}

/** `Per EV PP SH TOT` alone in a table opens a team's player list. */
function isPlayerListHeading(table: string[][]): boolean {
   return (
      table.length === 1 &&
      table[0]?.join('|') === STRENGTH_HEADER.join('|')
   );
}

function teamHeaderCell(
   root: ReportNode,
   name: string,
   side: 'Away' | 'Home',
): void {
   const wanted = `${name} Game `;
   const found = descendants(root, 'td').some((td) => {
      const text = nodeText(td);
      return (
         text.startsWith(wanted) &&
         new RegExp(`^Game \\d+ ${side} Game \\d+$`).test(
            text.slice(name.length + 1),
         )
      );
   });
   if (!found)
      throw new ParseError(
         `Team ${name} isn't the ${side.toLowerCase()} team in the header`,
      );
}

function readSummary(
   root: ReportNode,
   awayId: number,
   homeId: number,
   roster: ShiftRoster,
): { away: ShotSummaryTeam; home: ShotSummaryTeam } {
   const texts = descendants(root, 'td').map(nodeText);
   for (const heading of [
      /^TEAM SUMMARY \(\s*Goals-Shots\s*\)$/,
      /^PLAYER SUMMARY \(\s*Goals-Shots\s*\)$/,
   ]) {
      if (texts.filter((t) => heading.test(t)).length !== 1)
         throw new ParseError(
            'Unsupported shot summary format (no team and player summaries)',
         );
   }
   // The tables that hold the data have no tables inside them.
   const tables = descendants(root, 'table')
      .filter((table) => !descendants(table, 'table').length)
      .map(rows);
   const names = tables.findIndex(
      (t) => t.length === 1 && t[0]?.length === 2 && t[0].every(Boolean),
   );
   const [awayName = '', homeName = ''] = tables[names]?.[0] ?? [];
   if (names < 0 || awayName === homeName)
      throw new ParseError(
         'Unsupported shot summary format (no team tables)',
      );
   teamHeaderCell(root, awayName, 'Away');
   teamHeaderCell(root, homeName, 'Home');

   const [awayStrength, awayDetail, homeStrength, homeDetail, ...rest] =
      tables.slice(names + 1);
   if (!awayStrength || !awayDetail || !homeStrength || !homeDetail)
      throw new ParseError('Incomplete team summary');
   const awayTotals = teamSummary(awayName, awayStrength, awayDetail);
   const homeTotals = teamSummary(homeName, homeStrength, homeDetail);

   const lists: ShotSummaryPlayer[][] = [];
   for (let i = 0; i < rest.length; ) {
      const table = rest[i];
      if (table && isPlayerListHeading(table)) {
         lists.push([]);
         i += 1;
         continue;
      }
      const list = lists[lists.length - 1];
      const data = rest[i + 1];
      if (!table || !data || !list)
         throw new ParseError('Unexpected table in the player summary');
      list.push(
         playerSummary(
            lists.length === 1 ? awayId : homeId,
            roster,
            table,
            data,
            (lists.length === 1 ? awayTotals : homeTotals).labels,
         ),
      );
      i += 2;
   }
   if (lists.length !== 2)
      throw new ParseError('Expected a player list for each team');
   const build = (
      id: number,
      name: string,
      { periods, total }: Pick<ShotSummaryTeam, 'periods' | 'total'>,
      players: ShotSummaryPlayer[],
   ): ShotSummaryTeam => {
      const where = `players of ${name}`;
      const seen = new Set(players.map((p) => p.playerId));
      if (seen.size !== players.length)
         throw new ParseError(`A player is listed twice for ${name}`);
      for (const [i, period] of periods.entries()) {
         for (const key of ['EV', 'PP', 'SH', 'total'] as const) {
            expectEqual(
               sum(players.map((p) => p.periods[i]?.[key] ?? zero())),
               period[key],
               `${where}, period ${period.period} (${key})`,
            );
         }
      }
      return { id, name, periods, total, players };
   };
   return {
      away: build(awayId, awayName, awayTotals, lists[0] ?? []),
      home: build(homeId, homeName, homeTotals, lists[1] ?? []),
   };
}

function readShotSummary(
   gameId: number,
   html: string,
   roster: ShiftRoster,
): APIResult<Omit<ShotSummaryReport, 'warnings'>> {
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
      const root = readReport(html, 'shot summary');
      const { away, home } = readSummary(
         root,
         roster.awayTeam.id,
         roster.homeTeam.id,
         roster,
      );
      return {
         success: true,
         data: { gameId, source: 'html', awayTeam: away, homeTeam: home },
      };
   } catch (error) {
      if (error instanceof ParseError) return { success: false, error };
      return {
         success: false,
         error: new ParseError('Unable to parse the shot summary report', {
            cause: error,
         }),
      };
   }
}

export function parseShotSummary(
   gameId: number,
   html: string,
   roster: ShiftRoster,
): APIResult<ShotSummaryReport> {
   const { value, warnings } = collectWarnings(() =>
      readShotSummary(gameId, html, roster),
   );
   return value.success
      ? { success: true, data: { ...value.data, warnings } }
      : value;
}

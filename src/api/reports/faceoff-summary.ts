/**
 * The HTML faceoff summary report (FS): faceoffs won and lost by team and by
 * player, split by period, strength and zone.
 *
 * Read from 2007-08 on (the markup is identical through 2026-27). Before
 * 2009-10 the JSON play-by-play has no faceoffs to cross-check against.
 * Markup the parser doesn't recognise gives a ParseError. Sweater numbers
 * are joined to NHL player IDs with the game's JSON roster, as
 * `reports.shifts` does; an unmapped or ambiguous number is a ParseError,
 * never a guess.
 *
 * Every figure is checked against the others in the report (won + lost =
 * total, printed percentages, columns and rows adding up, the two teams'
 * results mirroring each other); a mismatch is listed in `warnings`, with
 * the figures as printed.
 */
import type { APIResult } from '#/client/types.ts';
import { ParseError } from '#/errors/index.ts';
import type { PositionCode } from '#/types/index.ts';
import {
   addFaceoffs,
   type FaceoffRecord,
   type FaceoffZones,
   faceoffRecord,
   faceoffZones,
   sameFaceoffs,
} from './faceoffs.ts';
import {
   attribute,
   descendants,
   nodeText,
   type ReportNode,
   readReport,
   rows,
   sameCells,
} from './html.ts';
import {
   checkGameNumber,
   checkRoster,
   isPosition,
   playerIdFor,
} from './parser.ts';
import type { ShiftRoster } from './shifts.ts';
import {
   consistent,
   type ReportWarnings,
   runCheckedParser,
} from './warnings.ts';

/**
 * Skaters on the ice for the team vs the opponent, as printed: `5v5`,
 * `4v5` (the team is shorthanded), `5v4`, `3v3`, `6v5` and so on.
 */
export type FaceoffStrengthLabel = `${number}v${number}`;

/** Faceoffs at one strength, split by zone. */
export interface FaceoffStrengthRow extends FaceoffZones {
   strength: FaceoffStrengthLabel;
}

/** Even strength, power play and shorthanded, as the team table groups them. */
export interface FaceoffByState {
   ev: FaceoffRecord;
   pp: FaceoffRecord;
   sh: FaceoffRecord;
   total: FaceoffRecord;
}

export interface FaceoffPeriodRow extends FaceoffByState {
   /** 1-3; 4 and up for overtime (printed `OT` in the regular season, a number in the playoffs). */
   period: number;
}

/** One player's faceoffs. The report has no per-period breakdown for players. */
export interface FaceoffSummaryPlayer {
   /** From the game's JSON roster; the report prints only the sweater number. */
   playerId: number;
   sweaterNumber: number;
   /** As printed (the report's position for the player, e.g. `C`). */
   position: PositionCode;
   /** As printed, e.g. `MCDAVID, CONNOR`. */
   name: string;
   /** Rows in the report's order. */
   strengths: FaceoffStrengthRow[];
   /** The `TOT` row: every strength together. */
   totals: FaceoffZones;
}

export interface FaceoffSummaryTeam {
   id: number;
   /** As printed, e.g. `EDMONTON OILERS`. */
   name: string;
   /** One row per period played, in order. */
   periods: FaceoffPeriodRow[];
   /** The `TOT` row of the period table. */
   periodTotals: FaceoffByState;
   /** Rows in the report's order. */
   strengths: FaceoffStrengthRow[];
   /** The `TOT` row of the zone table: the team's game total. */
   totals: FaceoffZones;
   /** Players who took a faceoff, in report order. */
   players: FaceoffSummaryPlayer[];
}

export interface FaceoffSummaryReport extends ReportWarnings {
   gameId: number;
   source: 'html';
   awayTeam: FaceoffSummaryTeam;
   homeTeam: FaceoffSummaryTeam;
}

type Row = readonly string[];

/** A printed faceoff cell: `won-total/percent`. */
const FIGURE = /^(\d{1,3})-(\d{1,3})\/(\d{1,3})%$/;
const ZONE_ROW: Row = ['Strength', 'Off.', 'Def.', 'Neu.', 'TOT'];
const PERIOD_ROW: Row = ['Per', 'EV', 'PP', 'SH', 'TOT'];

function record(value: string | undefined, where: string): FaceoffRecord {
   return faceoffRecord(value, FIGURE, where);
}

/** A row of a zone table: its label, then Off., Def., Neu. and TOT. */
function zones(columns: Row, where: string): FaceoffZones {
   return faceoffZones(columns.slice(1), FIGURE, where);
}

/**
 * The strength-by-zone rows (after the two heading rows) up to and including
 * `TOT`. Returns the rows and the number of table rows consumed.
 */
function strengthRows(
   table: readonly Row[],
   start: number,
   where: string,
): { strengths: FaceoffStrengthRow[]; totals: FaceoffZones; end: number } {
   if (
      !(
         table[start]?.length === 3 &&
         table[start]?.[0] === '' &&
         table[start]?.[1] === 'Zone' &&
         table[start]?.[2] === '' &&
         sameCells(table[start + 1], ZONE_ROW)
      )
   )
      throw new ParseError(`Unexpected zone table headings in ${where}`);
   const strengths: FaceoffStrengthRow[] = [];
   let index = start + 2;
   for (; index < table.length; index++) {
      const columns = table[index] as Row;
      if (columns.length !== 5)
         throw new ParseError(`Malformed row in ${where}`);
      const label = columns[0] ?? '';
      if (label === 'TOT') {
         if (!strengths.length)
            throw new ParseError(`No strength rows in ${where}`);
         const totals = zones(columns, `${where} TOT`);
         for (const key of [
            'offensive',
            'defensive',
            'neutral',
            'total',
         ] as const) {
            consistent(
               sameFaceoffs(
                  totals[key],
                  addFaceoffs(strengths.map((row) => row[key])),
               ),
               `Strength rows do not add up to TOT (${key}) in ${where}`,
            );
         }
         return { strengths, totals, end: index + 1 };
      }
      if (!/^\dv\d$/.test(label))
         throw new ParseError(`Invalid strength "${label}" in ${where}`);
      if (strengths.some((row) => row.strength === label))
         throw new ParseError(`Duplicate strength ${label} in ${where}`);
      strengths.push({
         strength: label as FaceoffStrengthLabel,
         ...zones(columns, `${where} ${label}`),
      });
   }
   throw new ParseError(`Missing TOT row in ${where}`);
}

function periodState(columns: Row, where: string): FaceoffByState {
   const [, ev, pp, sh, tot] = columns;
   const result = {
      ev: record(ev, where),
      pp: record(pp, where),
      sh: record(sh, where),
      total: record(tot, where),
   };
   consistent(
      sameFaceoffs(
         result.total,
         addFaceoffs([result.ev, result.pp, result.sh]),
      ),
      `EV, PP and SH do not add up to the total in ${where}`,
   );
   return result;
}

function periodTable(
   table: readonly Row[],
   where: string,
): { periods: FaceoffPeriodRow[]; totals: FaceoffByState } {
   if (!sameCells(table[0], PERIOD_ROW))
      throw new ParseError(`Unexpected period table in ${where}`);
   const periods: FaceoffPeriodRow[] = [];
   for (const columns of table.slice(1, -1)) {
      if (columns.length !== 5)
         throw new ParseError(`Malformed period row in ${where}`);
      const label = columns[0] ?? '';
      const period =
         label === 'OT' ? 4 : /^[1-9]$/.test(label) ? Number(label) : 0;
      if (!period || periods.some((row) => row.period === period))
         throw new ParseError(`Unexpected period "${label}" in ${where}`);
      periods.push({
         period,
         ...periodState(columns, `${where} P${label}`),
      });
   }
   // Some reports print the rows out of order (2007021076: 1, 3, 2, OT).
   periods.sort((a, b) => a.period - b.period);
   const gap = periods.find((row, i) => row.period !== i + 1);
   if (gap)
      throw new ParseError(`Unexpected period "${gap.period}" in ${where}`);
   const last = table[table.length - 1] ?? [];
   if (periods.length < 3 || last.length !== 5 || last[0] !== 'TOT')
      throw new ParseError(`Missing period rows or TOT in ${where}`);
   const totals = periodState(last, `${where} TOT`);
   for (const key of ['ev', 'pp', 'sh', 'total'] as const) {
      consistent(
         sameFaceoffs(
            totals[key],
            addFaceoffs(periods.map((row) => row[key])),
         ),
         `Period rows do not add up to TOT (${key}) in ${where}`,
      );
   }
   return { periods, totals };
}

function playersTable(
   table: readonly Row[],
   teamId: number,
   roster: ShiftRoster,
   where: string,
): FaceoffSummaryPlayer[] {
   const players: FaceoffSummaryPlayer[] = [];
   let index = 0;
   while (index < table.length) {
      const heading = table[index];
      const match = /^(\d{1,2}) ([A-Z]) (\S.*)$/.exec(heading?.[0] ?? '');
      if (heading?.length !== 1 || !match)
         throw new ParseError(`Unreadable player heading in ${where}`);
      const [, number, position, name] = match as RegExpExecArray;
      if (!isPosition(position))
         throw new ParseError(`Invalid position "${position}" in ${where}`);
      const sweaterNumber = Number(number);
      if (players.some((p) => p.sweaterNumber === sweaterNumber))
         throw new ParseError(
            `Duplicate sweater ${sweaterNumber} in ${where}`,
         );
      const { strengths, totals, end } = strengthRows(
         table,
         index + 1,
         `${where} #${number}`,
      );
      players.push({
         playerId: playerIdFor(roster, teamId, sweaterNumber),
         sweaterNumber,
         position,
         name: name ?? '',
         strengths,
         totals,
      });
      // A blank spacer row follows every player, except possibly the last.
      const spacer = table[end];
      if (end < table.length && (spacer?.length !== 1 || spacer[0] !== ''))
         throw new ParseError(
            `Unexpected row after player #${number} in ${where}`,
         );
      index = end + 1;
   }
   if (!players.length) throw new ParseError(`No players in ${where}`);
   return players;
}

/** Leaf tables from the first team heading on; the page's header tables come before it. */
function bodyTables(root: ReportNode): Row[][] {
   const tables = descendants(root, 'table')
      .filter((table) => !descendants(table, 'table').length)
      .map(rows);
   // The first team heading is the table right before the first period table.
   const start = tables.findIndex((_, i) =>
      sameCells(tables[i + 1]?.[0], PERIOD_ROW),
   );
   if (start < 0)
      throw new ParseError(
         'Unsupported Faceoff Summary format (no team tables)',
      );
   return tables.slice(start);
}

function sideName(root: ReportNode, id: 'Visitor' | 'Home'): string {
   const table = descendants(root, 'table').find(
      (t) => attribute(t, 'id') === id,
   );
   if (!table) throw new ParseError(`Missing ${id} heading`);
   return nodeText(table);
}

function readFaceoffSummary(
   gameId: number,
   html: string,
   roster: ShiftRoster,
): Omit<FaceoffSummaryReport, 'warnings'> {
   checkRoster(roster, gameId);
   const root = readReport(html, 'Faceoff Summary');
   checkGameNumber(root, gameId, 'Faceoff Summary');
   const tables = bodyTables(root);
   // Away summary, home summary, then the players of each team.
   if (tables.length !== 10)
      throw new ParseError(
         `Unsupported Faceoff Summary format (${tables.length} tables, expected 10)`,
      );
   const name = (index: number): string => {
      const table = tables[index];
      const text = table?.[0]?.[0] ?? '';
      if (table?.length !== 1 || table[0]?.length !== 1 || text === '')
         throw new ParseError('Unreadable team heading');
      return text;
   };
   const [awayName, homeName] = [name(0), name(3)];
   if (name(6) !== awayName || name(8) !== homeName)
      throw new ParseError(
         'Team headings do not match between summary and players',
      );
   if (
      !(
         awayName !== homeName &&
         sideName(root, 'Visitor').includes(awayName) &&
         sideName(root, 'Home').includes(homeName)
      )
   )
      throw new ParseError('Team headings do not match the game header');
   const team = (
      id: number,
      teamName: string,
      summary: number,
      players: number,
   ): FaceoffSummaryTeam => {
      const period = periodTable(
         tables[summary + 1] ?? [],
         `${teamName} periods`,
      );
      const zone = strengthRows(
         tables[summary + 2] ?? [],
         0,
         `${teamName} zones`,
      );
      if (zone.end !== tables[summary + 2]?.length)
         throw new ParseError(
            `Unexpected rows after TOT in ${teamName} zones`,
         );
      consistent(
         sameFaceoffs(zone.totals.total, period.totals.total),
         `Period and zone totals disagree for ${teamName}`,
      );
      const list = playersTable(
         tables[players] ?? [],
         id,
         roster,
         `${teamName} players`,
      );
      for (const key of [
         'offensive',
         'defensive',
         'neutral',
         'total',
      ] as const) {
         consistent(
            sameFaceoffs(
               zone.totals[key],
               addFaceoffs(list.map((p) => p.totals[key])),
            ),
            `Players do not add up to the team total (${key}) for ${teamName}`,
         );
      }
      return {
         id,
         name: teamName,
         periods: period.periods,
         periodTotals: period.totals,
         strengths: zone.strengths,
         totals: zone.totals,
         players: list,
      };
   };
   const awayTeam = team(roster.awayTeam.id, awayName, 0, 7);
   const homeTeam = team(roster.homeTeam.id, homeName, 3, 9);
   consistent(
      awayTeam.totals.total.won + homeTeam.totals.total.won ===
         awayTeam.totals.total.total &&
         awayTeam.totals.total.total === homeTeam.totals.total.total &&
         awayTeam.periods.length === homeTeam.periods.length,
      'The two teams faceoff totals do not mirror each other',
   );
   return { gameId, source: 'html', awayTeam, homeTeam };
}

export function parseFaceoffSummary(
   gameId: number,
   html: string,
   roster: ShiftRoster,
): APIResult<FaceoffSummaryReport> {
   return runCheckedParser('Faceoff Summary', () =>
      readFaceoffSummary(gameId, html, roster),
   );
}

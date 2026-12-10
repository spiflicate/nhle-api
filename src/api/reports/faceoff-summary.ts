/**
 * The HTML faceoff summary report (FS): faceoffs won and lost by team and by
 * player, split by period, strength and zone.
 *
 * Read from 2007-08 on (the markup is identical through 2026-27). Before
 * 2010-11 the JSON play-by-play has no faceoffs to cross-check against.
 * Markup the parser doesn't recognise gives a ParseError. Sweater numbers are joined
 * to NHL player IDs with the game's JSON roster, as `reports.shifts` does; an
 * unmapped or ambiguous number is a ParseError, never a guess.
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
   attribute,
   descendants,
   nodeText,
   type ReportNode,
   readReport,
   rows,
} from './html.ts';
import type { ShiftRoster } from './shifts.ts';
import { collectWarnings, consistent } from './warnings.ts';

/** Faceoffs won, lost and taken. `lost` is derived: `total - won`. A blank cell in the report is all zeros. */
export interface FaceoffRecord {
   won: number;
   lost: number;
   total: number;
}

/** By zone, from the team's own point of view (a faceoff won in the offensive zone is in `offensive`). */
export interface FaceoffZones {
   offensive: FaceoffRecord;
   defensive: FaceoffRecord;
   neutral: FaceoffRecord;
   total: FaceoffRecord;
}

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

export interface FaceoffSummaryReport {
   gameId: number;
   source: 'html';
   awayTeam: FaceoffSummaryTeam;
   homeTeam: FaceoffSummaryTeam;
   /**
    * Figures the report prints that contradict each other (a total that
    * isn't the sum of its rows, a percentage that doesn't match its
    * counts), one message each. The data is as printed; empty when the
    * report is consistent.
    */
   warnings: string[];
}

type Row = readonly string[];

const POSITIONS: readonly string[] = ['C', 'L', 'R', 'D', 'G'];
const ZONE_ROW: Row = ['Strength', 'Off.', 'Def.', 'Neu.', 'TOT'];
const PERIOD_ROW: Row = ['Per', 'EV', 'PP', 'SH', 'TOT'];

function positive(value: unknown): value is number {
   return (
      typeof value === 'number' && Number.isSafeInteger(value) && value > 0
   );
}

function same(a: Row | undefined, b: Row): boolean {
   return !!a && a.length === b.length && a.every((v, i) => v === b[i]);
}

/** `9-19/47%`, or an empty cell when there were none. */
function record(value: string | undefined, where: string): FaceoffRecord {
   if (value === '') return { won: 0, lost: 0, total: 0 };
   const match = /^(\d{1,3})-(\d{1,3})\/(\d{1,3})%$/.exec(value ?? '');
   const won = Number(match?.[1]);
   const total = Number(match?.[2]);
   const percent = Number(match?.[3]);
   if (!match || total < 1 || won > total || percent > 100)
      throw new ParseError(`Invalid faceoff figure "${value}" in ${where}`);
   consistent(
      percent === Math.round((100 * won) / total),
      `Percentage ${percent}% does not match ${won}-${total} in ${where}`,
   );
   return { won, lost: total - won, total };
}

function add(records: FaceoffRecord[]): FaceoffRecord {
   const won = records.reduce((n, r) => n + r.won, 0);
   const total = records.reduce((n, r) => n + r.total, 0);
   return { won, lost: total - won, total };
}

function equal(a: FaceoffRecord, b: FaceoffRecord): boolean {
   return a.won === b.won && a.total === b.total;
}

function check(ok: boolean, message: string): void {
   if (!ok) throw new ParseError(message);
}

function zones(columns: Row, where: string): FaceoffZones {
   const [, off, def, neu, tot] = columns;
   const result = {
      offensive: record(off, where),
      defensive: record(def, where),
      neutral: record(neu, where),
      total: record(tot, where),
   };
   consistent(
      equal(
         result.total,
         add([result.offensive, result.defensive, result.neutral]),
      ),
      `Zones do not add up to the total in ${where}`,
   );
   return result;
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
   check(
      table[start]?.length === 3 &&
         table[start]?.[0] === '' &&
         table[start]?.[1] === 'Zone' &&
         table[start]?.[2] === '' &&
         same(table[start + 1], ZONE_ROW),
      `Unexpected zone table headings in ${where}`,
   );
   const strengths: FaceoffStrengthRow[] = [];
   let index = start + 2;
   for (; index < table.length; index++) {
      const columns = table[index] as Row;
      check(columns.length === 5, `Malformed row in ${where}`);
      const label = columns[0] ?? '';
      if (label === 'TOT') {
         check(strengths.length > 0, `No strength rows in ${where}`);
         const totals = zones(columns, `${where} TOT`);
         for (const key of [
            'offensive',
            'defensive',
            'neutral',
            'total',
         ] as const) {
            consistent(
               equal(totals[key], add(strengths.map((row) => row[key]))),
               `Strength rows do not add up to TOT (${key}) in ${where}`,
            );
         }
         return { strengths, totals, end: index + 1 };
      }
      if (!/^\dv\d$/.test(label))
         throw new ParseError(`Invalid strength "${label}" in ${where}`);
      check(
         !strengths.some((row) => row.strength === label),
         `Duplicate strength ${label} in ${where}`,
      );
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
      equal(result.total, add([result.ev, result.pp, result.sh])),
      `EV, PP and SH do not add up to the total in ${where}`,
   );
   return result;
}

function periodTable(
   table: readonly Row[],
   where: string,
): { periods: FaceoffPeriodRow[]; totals: FaceoffByState } {
   check(same(table[0], PERIOD_ROW), `Unexpected period table in ${where}`);
   const periods: FaceoffPeriodRow[] = [];
   for (const columns of table.slice(1, -1)) {
      check(columns.length === 5, `Malformed period row in ${where}`);
      const label = columns[0] ?? '';
      const period =
         label === 'OT' ? 4 : /^[1-9]$/.test(label) ? Number(label) : 0;
      check(
         period === periods.length + 1 && (label !== 'OT' || period === 4),
         `Unexpected period "${label}" in ${where}`,
      );
      periods.push({
         period,
         ...periodState(columns, `${where} P${label}`),
      });
   }
   const last = table[table.length - 1] ?? [];
   check(
      periods.length >= 3 && last.length === 5 && last[0] === 'TOT',
      `Missing period rows or TOT in ${where}`,
   );
   const totals = periodState(last, `${where} TOT`);
   for (const key of ['ev', 'pp', 'sh', 'total'] as const) {
      consistent(
         equal(totals[key], add(periods.map((row) => row[key]))),
         `Period rows do not add up to TOT (${key}) in ${where}`,
      );
   }
   return { periods, totals };
}

function lookup(
   roster: ShiftRoster,
   teamId: number,
   sweaterNumber: number,
): number {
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
         `Unmapped or ambiguous sweater ${sweaterNumber} for team ${teamId}`,
      );
   return playerId;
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
      check(
         heading?.length === 1 && !!match,
         `Unreadable player heading in ${where}`,
      );
      const [, number, position, name] = match as RegExpExecArray;
      if (!POSITIONS.includes(position ?? ''))
         throw new ParseError(`Invalid position "${position}" in ${where}`);
      const sweaterNumber = Number(number);
      check(
         !players.some((p) => p.sweaterNumber === sweaterNumber),
         `Duplicate sweater ${sweaterNumber} in ${where}`,
      );
      const { strengths, totals, end } = strengthRows(
         table,
         index + 1,
         `${where} #${number}`,
      );
      players.push({
         playerId: lookup(roster, teamId, sweaterNumber),
         sweaterNumber,
         position: position as PositionCode,
         name: name ?? '',
         strengths,
         totals,
      });
      // A blank spacer row follows every player, except possibly the last.
      const spacer = table[end];
      check(
         end >= table.length || (spacer?.length === 1 && spacer[0] === ''),
         `Unexpected row after player #${number} in ${where}`,
      );
      index = end + 1;
   }
   check(players.length > 0, `No players in ${where}`);
   return players;
}

/** Leaf tables from the first team heading on; the page's header tables come before it. */
function bodyTables(root: ReportNode): Row[][] {
   const tables = descendants(root, 'table')
      .filter((table) => !descendants(table, 'table').length)
      .map(rows);
   // The first team heading is the table right before the first period table.
   const start = tables.findIndex((_, i) =>
      same(tables[i + 1]?.[0], PERIOD_ROW),
   );
   if (start < 0)
      throw new ParseError(
         'Unsupported faceoff summary format (no team tables)',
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
): APIResult<Omit<FaceoffSummaryReport, 'warnings'>> {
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
      const root = readReport(html, 'faceoff summary');
      const tables = bodyTables(root);
      // Away summary, home summary, then the players of each team.
      check(
         tables.length === 10,
         `Unsupported faceoff summary format (${tables.length} tables, expected 10)`,
      );
      const name = (index: number): string => {
         const table = tables[index];
         const text = table?.[0]?.[0] ?? '';
         check(
            table?.length === 1 && table[0]?.length === 1 && text !== '',
            'Unreadable team heading',
         );
         return text;
      };
      const [awayName, homeName] = [name(0), name(3)];
      check(
         name(6) === awayName && name(8) === homeName,
         'Team headings do not match between summary and players',
      );
      check(
         awayName !== homeName &&
            sideName(root, 'Visitor').includes(awayName) &&
            sideName(root, 'Home').includes(homeName),
         'Team headings do not match the game header',
      );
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
         check(
            zone.end === tables[summary + 2]?.length,
            `Unexpected rows after TOT in ${teamName} zones`,
         );
         consistent(
            equal(zone.totals.total, period.totals.total),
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
               equal(zone.totals[key], add(list.map((p) => p.totals[key]))),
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
      return {
         success: true,
         data: { gameId, source: 'html', awayTeam, homeTeam },
      };
   } catch (error) {
      if (error instanceof ParseError) return { success: false, error };
      return {
         success: false,
         error: new ParseError('Unable to parse the faceoff summary', {
            cause: error,
         }),
      };
   }
}

export function parseFaceoffSummary(
   gameId: number,
   html: string,
   roster: ShiftRoster,
): APIResult<FaceoffSummaryReport> {
   const { value, warnings } = collectWarnings(() =>
      readFaceoffSummary(gameId, html, roster),
   );
   return value.success
      ? { success: true, data: { ...value.data, warnings } }
      : value;
}

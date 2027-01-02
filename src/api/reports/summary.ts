import type { APIResult } from '#/client/types.ts';
import { ParseError } from '#/errors/index.ts';
import {
   attribute,
   cells,
   descendants,
   nodeText,
   type ReportNode,
   readReport,
   rows,
} from './html.ts';
import { type GameTimes, parseGameTimes } from './parse.ts';
import { checkGameNumber, clockSeconds } from './parser.ts';
import {
   consistent,
   inconsistent,
   type ReportWarnings,
   runCheckedParser,
} from './warnings.ts';

export interface SummaryTeam {
   name: string;
   score: number;
}
export interface SummaryGoal {
   /** Null for a missed penalty shot, which the sheet numbers `-`. */
   number: number | null;
   /** Label as printed: e.g. 1, OT, 2OT, SO. */
   period: string;
   time: string;
   strength: string;
   team: string;
   /** Printed sweater/name/stat text; not an NHL player ID. */
   scorer: string;
   assists: string[];
   /**
    * `scored` or `missed` for a penalty shot, which the sheet lists among
    * the goals with the shooter and goalie on ice and no assists; a missed
    * one isn't a goal. Null for every other entry.
    */
   penaltyShot: 'scored' | 'missed' | null;
   onIce: { away: number[]; home: number[] };
}
export interface SummaryPenalty {
   number: number;
   period: string;
   time: string;
   player: string;
   minutes: number;
   penalty: string;
}
export interface SummaryPeriod {
   /** Includes the report's TOT row. */
   period: string;
   goals: number;
   shots: number;
   penalties: number;
   penaltyMinutes: number;
}
export interface SummaryStrength {
   situation: string;
   goals: number;
   occurrences: number;
   time: string;
}
export interface SummaryGoalie {
   kind: 'goalie' | 'empty-net' | 'team-total';
   sweaterNumber: number | null;
   /** As printed, without the decision, e.g. `SOROKIN, ILYA`. */
   name: string;
   /**
    * `W`, `L` or `OT`, printed after the name once the game is final. `OT` is
    * a regular-season overtime or shootout loss; a playoff overtime loss is
    * `L`. Null until it is printed, for a goalie without a decision, and for
    * the empty-net and team-total rows.
    */
   decision: 'W' | 'L' | 'OT' | null;
   timeOnIce: {
      evenStrength: string | null;
      powerPlay: string | null;
      shortHanded: string | null;
      total: string | null;
   };
   goalsShotsAgainst: {
      period: string;
      goals: number | null;
      shots: number | null;
   }[];
}
export interface SummaryStar {
   rank: number;
   team: string;
   position: string;
   player: string;
}

/**
 * Data printed on the GS sheet, not merged with JSON game statistics.
 * `warnings` lists figures the sheet prints that contradict each other (see
 * `checkSummary` for what is compared), times without a UTC time and an
 * unreadable attendance.
 */
export interface GameSummary extends ReportWarnings {
   gameId: number;
   source: 'html';
   times: GameTimes;
   awayTeam: SummaryTeam;
   homeTeam: SummaryTeam;
   /**
    * Null until it is printed, which can be after the final, and when it
    * can't be read, with a warning.
    */
   attendance: number | null;
   venue: string | null;
   /**
    * As printed, e.g. `Period 2 (09:49 Remaining)`, `End of Period 1` or
    * `Final`; empty until shortly before the puck drops.
    */
   status: string;
   /** Includes the deciding SO entry if printed; not a reconstructed goal feed. */
   goals: SummaryGoal[];
   penalties: { away: SummaryPenalty[]; home: SummaryPenalty[] };
   byPeriod: { away: SummaryPeriod[]; home: SummaryPeriod[] };
   powerPlays: { away: SummaryStrength[]; home: SummaryStrength[] };
   evenStrength: { away: SummaryStrength[]; home: SummaryStrength[] };
   goalies: { away: SummaryGoalie[]; home: SummaryGoalie[] };
   officials: {
      referees: string[];
      linespeople: string[];
      standbyReferees: string[];
      standbyLinespeople: string[];
   };
   /**
    * Empty until the stars are chosen. The placeholder rows printed during
    * the game, which name only a team, are left out.
    */
   stars: SummaryStar[];
}

function integer(value: string | undefined): number {
   if (value === undefined || !/^\d+$/.test(value))
      throw new ParseError(`Invalid Game Summary number: ${value}`);
   return Number(value);
}
function required<T>(value: T | undefined, label: string): T {
   if (value === undefined)
      throw new ParseError(`Missing Game Summary ${label}`);
   return value;
}
function width(row: string[], count: number): void {
   if (row.length !== count)
      throw new ParseError('Unreadable Game Summary row');
}
function dataRows(table: ReportNode): string[][] {
   return rows(table)
      .slice(1)
      .filter((row) => row.some(Boolean));
}
function pair<T>(
   tables: ReportNode[],
   parse: (table: ReportNode) => T,
): { away: T; home: T } {
   if (tables.length !== 2)
      throw new ParseError('Expected away/home Game Summary tables');
   return {
      away: parse(required(tables[0], 'away table')),
      home: parse(required(tables[1], 'home table')),
   };
}

type Side = 'away' | 'home';
const SIDES: readonly Side[] = ['away', 'home'];
const opponent = (side: Side): Side => (side === 'away' ? 'home' : 'away');

/** Warns for each of `keys` on which `rows` don't add up to `total`. */
function consistentTotal<K extends string>(
   rows: readonly Record<K, number>[],
   total: Record<K, number>,
   keys: readonly K[],
   what: string,
): void {
   for (const key of keys) {
      const sum = rows.reduce((acc, row) => acc + row[key], 0);
      consistent(
         sum === total[key],
         `${what} don't add up (${key}: ${sum} vs ${total[key]})`,
      );
   }
}

/** Seconds of a printed time, 0 when blank. */
function time(value: string | null, where: string): number {
   return value ? clockSeconds(value, where) : 0;
}

/**
 * Cross-checks the sheet's figures (#57): goals listed against the score
 * and the period rows, period rows against the TOT row, the even-strength
 * rows against their TOT, and each team's goalie lines against their team
 * totals, the other team's shots and goals and the strength times. Tables a
 * sheet doesn't print yet (a game in progress) are skipped. Only the
 * printed figures are compared; nothing here reads the JSON feeds.
 */
function checkSummary(
   summary: Omit<GameSummary, 'warnings'>,
   teamCodes: Record<Side, string>,
): void {
   const { byPeriod, evenStrength, powerPlays, goalies } = summary;
   const goals = summary.goals.filter(
      (goal) => goal.penaltyShot !== 'missed',
   );
   const score = {
      away: summary.awayTeam.score,
      home: summary.homeTeam.score,
   };
   for (const goal of goals)
      consistent(
         goal.team === teamCodes.away || goal.team === teamCodes.home,
         `Goal ${goal.number} lists an unknown team (${goal.team})`,
      );
   const strengthSeconds = (rows: SummaryStrength[], where: string) =>
      rows.reduce((acc, row) => acc + time(row.time, where), 0);
   for (const side of SIDES) {
      const listed = goals.filter((goal) => goal.team === teamCodes[side]);
      consistent(
         listed.length === score[side],
         `The ${side} team has ${listed.length} listed goals for a score of ${score[side]}`,
      );
      const periods = byPeriod[side].filter((row) => row.period !== 'TOT');
      for (const period of periods) {
         const count = listed.filter(
            (goal) => goal.period === period.period,
         ).length;
         consistent(
            count === period.goals,
            `The ${side} team has ${count} listed goals in period ${period.period}, ${period.goals} in its period row`,
         );
      }
      const total = byPeriod[side].find((row) => row.period === 'TOT');
      if (total) {
         consistentTotal(
            periods,
            total,
            ['goals', 'shots', 'penalties', 'penaltyMinutes'],
            `The ${side} team's periods`,
         );
         consistent(
            score[side] ===
               total.goals +
                  (listed.some((goal) => goal.period === 'SO') ? 1 : 0),
            `The ${side} team's score (${score[side]}) doesn't match its total goals (${total.goals})`,
         );
      }
      const even = evenStrength[side].filter(
         (row) => row.situation !== 'TOT',
      );
      const evenTotal = evenStrength[side].find(
         (row) => row.situation === 'TOT',
      );
      const where = `the ${side} team's strength summary`;
      if (evenTotal) {
         consistentTotal(
            even,
            evenTotal,
            ['goals', 'occurrences'],
            `The ${side} team's even-strength rows`,
         );
         consistent(
            strengthSeconds(even, where) === time(evenTotal.time, where),
            `The ${side} team's even-strength times don't add up to ${evenTotal.time}`,
         );
      }
      checkGoalies(side, goalies[side], byPeriod[opponent(side)], {
         evenStrength: evenTotal ? time(evenTotal.time, where) : null,
         powerPlay: strengthSeconds(powerPlays[side], where),
         shortHanded: strengthSeconds(powerPlays[opponent(side)], where),
      });
   }
}

/**
 * One team's goalie lines: the goalies and the empty net add up to the
 * team totals, which match the other team's goals and shots by period and
 * the team's time at each strength.
 */
const TIME_LABELS = {
   evenStrength: 'even-strength',
   powerPlay: 'power-play',
   shortHanded: 'shorthanded',
   total: 'total',
} as const;

function checkGoalies(
   side: Side,
   lines: SummaryGoalie[],
   against: SummaryPeriod[],
   strengthTimes: Record<
      'evenStrength' | 'powerPlay' | 'shortHanded',
      number | null
   >,
): void {
   const team = lines.find((line) => line.kind === 'team-total');
   if (!team) return;
   const where = `the ${side} goalie summary`;
   const individual = lines.filter((line) => line.kind !== 'team-total');
   team.goalsShotsAgainst.forEach((cell, index) => {
      if (cell.goals === null || cell.shots === null) return;
      const rows = individual.map((line) => {
         const own = line.goalsShotsAgainst[index];
         return { goals: own?.goals ?? 0, shots: own?.shots ?? 0 };
      });
      consistentTotal(
         rows,
         { goals: cell.goals, shots: cell.shots },
         ['goals', 'shots'],
         `The ${side} goalies' period ${cell.period} lines`,
      );
      const period = against.find((row) => row.period === cell.period);
      if (period) {
         for (const stat of ['goals', 'shots'] as const)
            consistent(
               period[stat] === cell[stat],
               `The ${side} goalies face ${cell[stat]} ${stat} in period ${cell.period}, the other team has ${period[stat]}`,
            );
      }
   });
   for (const key of Object.keys(
      TIME_LABELS,
   ) as (keyof typeof TIME_LABELS)[]) {
      const total = team.timeOnIce[key];
      if (total === null) continue;
      const sum = individual.reduce(
         (acc, line) => acc + time(line.timeOnIce[key], where),
         0,
      );
      consistent(
         sum === time(total, where),
         `The ${side} goalies' ${TIME_LABELS[key]} times don't add up to ${total}`,
      );
      const strength = key === 'total' ? null : strengthTimes[key];
      if (strength !== null && strength !== undefined)
         consistent(
            strength === time(total, where),
            `The ${side} goalies' ${TIME_LABELS[key]} time (${total}) doesn't match the strength summary`,
         );
   }
}

/** `SOROKIN, ILYA (W)` to the name and the decision. */
function splitDecision(
   printed: string,
): Pick<SummaryGoalie, 'name' | 'decision'> {
   for (const decision of ['W', 'L', 'OT'] as const) {
      const suffix = `(${decision})`;
      if (printed.endsWith(suffix))
         return {
            name: printed.slice(0, -suffix.length).trimEnd(),
            decision,
         };
   }
   return { name: printed, decision: null };
}

/**
 * The venue of a sheet with no attendance line yet: the header prints it
 * alone, on the line after the date.
 */
function venueAlone(info: string[]): string | null {
   const date = info.findIndex((value) =>
      /^\w+day,\s+\w+\s+\d{1,2},\s+\d{4}$/.test(value),
   );
   const next = date >= 0 ? info[date + 1] : undefined;
   return next && !/^(?:Start|End|Game|Attendance)\b/.test(next)
      ? next
      : null;
}

export function parseGameSummary(
   gameId: number,
   html: string,
   scheduledStart?: Date,
): APIResult<GameSummary> {
   const times = parseGameTimes(html, scheduledStart);
   if (!times.success) return times;
   const { warnings: timeWarnings, ...printedTimes } = times.data;
   return runCheckedParser('Game Summary', () => {
      for (const warning of timeWarnings) inconsistent(warning);
      const root = readReport(html, 'Game Summary');
      checkGameNumber(root, gameId, 'Game Summary');
      const tables = descendants(root, 'table');
      const byId = (id: string) =>
         required(
            tables.find((table) => attribute(table, 'id') === id),
            id,
         );
      const matching = (prefix: string[]) =>
         tables.filter((table) =>
            prefix.every((cell, index) => rows(table)[0]?.[index] === cell),
         );
      const team = (id: string): SummaryTeam => {
         const table = byId(id);
         const values = descendants(table, 'td').map(nodeText);
         const name = values
            .map(
               (value) =>
                  /^(.*?)\s+Game\s+\d+\s+(?:Away|Home) Game\s+\d+$/.exec(
                     value,
                  )?.[1],
            )
            .find(Boolean);
         const score = values.find((value) => /^\d+$/.test(value));
         return {
            name: required(name, `${id} name`),
            score: integer(score),
         };
      };
      const info = rows(byId('GameInfo')).flat();
      // Printed without the number until it is known: `Attendance at X`
      const attendanceLine = info.find((value) =>
         /^Attendance\s+\S/.test(value),
      );
      const [, attendance, attendanceVenue] =
         /^Attendance\s+(?:(?!at\s)(.+?)\s+)?at\s+(.+)$/.exec(
            attendanceLine ?? '',
         ) ?? [];
      const readable =
         attendance !== undefined && /^\d[\d,]*$/.test(attendance);
      if (attendanceLine && !attendanceVenue)
         inconsistent(`Unreadable attendance and venue: ${attendanceLine}`);
      else if (attendance !== undefined && !readable)
         inconsistent(`Unreadable attendance: ${attendance}`);
      const scoring = required(
         matching(['G', 'Per', 'Time', 'Str', 'Team'])[0],
         'scoring table',
      );
      const sweaters = (value: string) =>
         value ? value.split(',').map((part) => integer(part.trim())) : [];
      const goals = dataRows(scoring).map((printed): SummaryGoal => {
         // A penalty shot prints its outcome across the two assist cells.
         const shot = /^(Unsuccessful )?Penalty Shot$/.exec(
            printed[6] ?? '',
         );
         const penaltyShot =
            shot && printed.length === 9
               ? shot[1]
                  ? ('missed' as const)
                  : ('scored' as const)
               : null;
         const row = penaltyShot
            ? [...printed.slice(0, 6), '', '', ...printed.slice(7)]
            : printed;
         width(row, 10);
         return {
            number:
               penaltyShot === 'missed' && row[0] === '-'
                  ? null
                  : integer(row[0]),
            period: row[1] ?? '',
            time: row[2] ?? '',
            strength: row[3] ?? '',
            team: row[4] ?? '',
            scorer: row[5] ?? '',
            assists: row.slice(6, 8).filter(Boolean),
            penaltyShot,
            onIce: {
               away: sweaters(row[8] ?? ''),
               home: sweaters(row[9] ?? ''),
            },
         };
      });
      const penalties = pair(
         matching(['#', 'Per', 'Time', 'Player', 'PIM', 'Penalty']),
         (table) =>
            dataRows(table).map((row) => {
               width(row, 6);
               return {
                  number: integer(row[0]),
                  period: row[1] ?? '',
                  time: row[2] ?? '',
                  player: row[3] ?? '',
                  minutes: integer(row[4]),
                  penalty: row[5] ?? '',
               };
            }),
      );
      const byPeriod = pair(
         matching(['Per', 'Goals', 'Shots', 'PN', 'PIM']),
         (table) =>
            dataRows(table).map((row) => {
               width(row, 5);
               return {
                  period: row[0] ?? '',
                  goals: integer(row[1]),
                  shots: integer(row[2]),
                  penalties: integer(row[3]),
                  penaltyMinutes: integer(row[4]),
               };
            }),
      );
      const strength = (table: ReportNode): SummaryStrength[] => {
         const [columns = [], values = []] = rows(table);
         return values.flatMap((value, i) => {
            if (!value) return [];
            const match = /^(\d+)-(\d+)\/(\d+:\d{2})$/.exec(value);
            if (!match)
               throw new ParseError(
                  `Unreadable strength summary: ${value}`,
               );
            return [
               {
                  situation: columns[i] ?? '',
                  goals: integer(match[1]),
                  occurrences: integer(match[2]),
                  time: match[3] ?? '',
               },
            ];
         });
      };
      const goalieTable = required(
         tables.find(
            (table) =>
               rows(table)[0]?.[1] === 'TOI' &&
               rows(table)[0]?.[2] === 'GOALS-SHOTS AGAINST',
         ),
         'goaltender table',
      );
      const goalieRows = goalieTable.children.filter(
         (child): child is ReportNode =>
            typeof child !== 'string' && child.tag === 'tr',
      );
      const goalies: GameSummary['goalies'] = { away: [], home: [] };
      let side: 'away' | 'home' = 'away';
      let periods: string[] = [];
      for (const row of goalieRows) {
         const nodes = cells(row);
         const values = nodes.map(nodeText);
         if (values.includes('GOALS-SHOTS AGAINST')) {
            side = attribute(
               required(nodes[0], 'goalie heading'),
               'class',
            )?.includes('homesectionheading')
               ? 'home'
               : 'away';
            continue;
         }
         if (values[0] === 'EV') {
            periods = values.slice(4);
            continue;
         }
         if (!values.some(Boolean)) continue;
         const kind = values.includes('EMPTY NET')
            ? 'empty-net'
            : values[0] === 'TEAM TOTALS'
              ? 'team-total'
              : 'goalie';
         const offset =
            kind === 'goalie' ? 3 : kind === 'empty-net' ? 2 : 1;
         width(values, offset + 4 + periods.length);
         goalies[side].push({
            kind,
            sweaterNumber: kind === 'goalie' ? integer(values[0]) : null,
            ...splitDecision(values[offset - 1] ?? ''),
            timeOnIce: {
               evenStrength: values[offset] || null,
               powerPlay: values[offset + 1] || null,
               shortHanded: values[offset + 2] || null,
               total: values[offset + 3] || null,
            },
            goalsShotsAgainst: periods.map((period, i) => {
               const value = values[offset + 4 + i] ?? '';
               const match = /^(\d+)-(\d+)$/.exec(value);
               if (value && !match)
                  throw new ParseError(
                     `Unreadable goalie goals/shots: ${value}`,
                  );
               return {
                  period,
                  goals: match ? integer(match[1]) : null,
                  shots: match ? integer(match[2]) : null,
               };
            }),
         });
      }
      const officialsTable = required(
         tables.find(
            (table) =>
               rows(table)[0]?.[0] === 'Referee' &&
               /^(Linesperson|Linesman)$/.test(rows(table)[0]?.[1] ?? ''),
         ),
         'officials table',
      );
      const officialRows = officialsTable.children.filter(
         (child): child is ReportNode =>
            typeof child !== 'string' && child.tag === 'tr',
      );
      const officialsAt = (row: number, column: number): string[] => {
         const cell = cells(required(officialRows[row], 'officials row'))[
            column
         ];
         if (!cell) return [];
         return descendants(cell, 'td').map(nodeText).filter(Boolean);
      };
      const starTable = tables.find((table) =>
         /^1\.$/.test(rows(table)[0]?.[0] ?? ''),
      );
      const stars = starTable
         ? rows(starTable).flatMap((row) => {
              width(row, 4);
              // A placeholder, e.g. `1. BUF .`: no position, no player
              if (!row[2] && /^\.?$/.test(row[3] ?? '')) return [];
              return [
                 {
                    rank: integer(row[0]?.replace('.', '')),
                    team: row[1] ?? '',
                    position: row[2] ?? '',
                    player: row[3] ?? '',
                 },
              ];
           })
         : [];
      const summary: Omit<GameSummary, 'warnings'> = {
         gameId,
         source: 'html',
         times: printedTimes,
         awayTeam: team('Visitor'),
         homeTeam: team('Home'),
         attendance: readable
            ? integer(attendance.replaceAll(',', ''))
            : null,
         venue: attendanceVenue ?? venueAlone(info),
         status: required(info[info.length - 1], 'status'),
         goals,
         penalties,
         byPeriod,
         powerPlays: pair(matching(['5v4', '5v3', '4v3']), strength),
         evenStrength: pair(matching(['5v5', '4v4', '3v3']), strength),
         goalies,
         officials: {
            referees: officialsAt(1, 0),
            linespeople: officialsAt(1, 1),
            standbyReferees: officialRows[3] ? officialsAt(3, 0) : [],
            standbyLinespeople: officialRows[3] ? officialsAt(3, 1) : [],
         },
         stars,
      };
      const scoringHeaders = rows(scoring)[0];
      const teamCode = (column: number) =>
         required(scoringHeaders?.[column], 'on-ice heading').replace(
            /\s+on ice$/i,
            '',
         );
      checkSummary(summary, { away: teamCode(8), home: teamCode(9) });
      return summary;
   });
}

/**
 * The HTML play-by-play report (PL): every event with the players on the
 * ice for both teams, which the JSON play-by-play doesn't carry.
 *
 * Read from 2007-08 on. Earlier reports use other markup (2006-07 has no
 * event table this parser recognises) and give a ParseError. Sweater
 * numbers are joined to NHL player IDs with the game's JSON roster, as
 * `reports.shifts` does; an unmapped or ambiguous number is a ParseError,
 * never a guess.
 */
import type { APIResult } from '#/client/types.ts';
import { ParseError } from '#/errors/index.ts';
import type { PositionCode } from '#/types/index.ts';
import {
   attribute,
   cells,
   descendants,
   nodeText,
   type ReportNode,
   readReport,
   rows,
} from './html.ts';
import {
   checkGameNumber,
   checkRoster,
   isPosition,
   playerIdFor,
   positive,
   sweaterNumber,
} from './parser.ts';
import type { ShiftRoster } from './shifts.ts';
import {
   inconsistent,
   type ReportWarnings,
   runCheckedParser,
} from './warnings.ts';

/**
 * Event codes seen in reports from 2010-11 to 2026-27. Others may appear;
 * they're kept as printed.
 *
 * - `PGSTR` / `PGEND` pre-game start / end, `ANTHEM`
 * - `PSTR` / `PEND` period start / end, `GEND` game end, `GOFF` game official
 * - `SOC` shootout completed
 * - `FAC` faceoff, `SHOT` shot on goal, `MISS` missed shot, `BLOCK` blocked shot
 * - `GOAL`, `HIT`, `GIVE` giveaway, `TAKE` takeaway
 * - `PENL` penalty, `DELPEN` delayed penalty, `STOP` stoppage
 */
export type ReportEventType =
   | 'PGSTR'
   | 'PGEND'
   | 'ANTHEM'
   | 'PSTR'
   | 'PEND'
   | 'GEND'
   | 'GOFF'
   | 'SOC'
   | 'FAC'
   | 'SHOT'
   | 'MISS'
   | 'BLOCK'
   | 'GOAL'
   | 'HIT'
   | 'GIVE'
   | 'TAKE'
   | 'PENL'
   | 'DELPEN'
   | 'STOP'
   | (string & {});

/** Strength of the team the event is credited to: even, power play, shorthanded. */
export type ReportStrength = 'EV' | 'PP' | 'SH';

/** A player on the ice at an event. */
export interface ReportOnIcePlayer {
   playerId: number;
   sweaterNumber: number;
   /** As printed in the report. */
   position: PositionCode;
}

/** One row of the play-by-play report. */
export interface ReportEvent {
   /** The report's event number, as printed (numbers can skip). */
   eventNumber: number;
   /** 1-3, then 4 and up for overtime; a regular-season shootout is 5. */
   period: number;
   /**
    * Null on events that carry no strength, such as period start and end, and
    * when it can't be read, with a warning.
    */
   strength: ReportStrength | null;
   /** Time elapsed in the period, `MM:SS`. Null when it can't be read, with a warning. */
   elapsed: string | null;
   /** Time remaining in the period, `MM:SS`. Null when it can't be read, with a warning. */
   remaining: string | null;
   type: ReportEventType;
   /** As printed, e.g. `EDM won Neu. Zone - EDM #97 MCDAVID vs MIN #14 ERIKSSON EK`. Empty when the report has none. */
   description: string;
   /** Players on the ice, in report order. Empty for events without any (e.g. `PGSTR`). */
   onIce: { away: ReportOnIcePlayer[]; home: ReportOnIcePlayer[] };
}

/** A team as the play-by-play report names it. */
export interface ReportTeam {
   id: number;
   /** As printed in the on-ice column heading, e.g. `N.J`, `L.A`, `EDM`. */
   abbrev: string;
}

/** `warnings` lists the clocks and strengths that can't be read or are out of range. */
export interface PlayByPlayReport extends ReportWarnings {
   gameId: number;
   source: 'html';
   awayTeam: ReportTeam;
   homeTeam: ReportTeam;
   total: number;
   events: ReportEvent[];
}

const STRENGTHS: readonly ReportStrength[] = ['EV', 'PP', 'SH'];

function isStrength(value: string): value is ReportStrength {
   return STRENGTHS.some((strength) => strength === value);
}
/** Columns of an event row: the on-ice cells come after the six event cells. */
const AWAY_ON_ICE = 6;
const HOME_ON_ICE = 7;

/**
 * `M:SS` or `MM:SS` to `MM:SS`. An unreadable clock is null, with a warning:
 * 2013020083 prints a stray period end at `-16:0-1`.
 */
function clock(value: string, event: number): string | null {
   const match = /^(\d{1,2}):([0-5]\d)$/.exec(value);
   if (!match || Number(match[1]) * 60 + Number(match[2]) > 1200)
      inconsistent(`Invalid clock ${value} on event ${event}`);
   if (!match) return null;
   return `${match[1]?.padStart(2, '0')}:${match[2]}`;
}

/** The on-ice cell: one nested two-row table (number, position) per player. */
function readOnIce(
   cell: ReportNode,
   teamId: number,
   roster: ShiftRoster,
   event: number,
): ReportOnIcePlayer[] {
   const players = descendants(cell, 'table')
      .map(rows)
      .filter(
         (table) =>
            table.length === 2 &&
            table[0]?.length === 1 &&
            table[1]?.length === 1,
      )
      .map((table) => ({
         number: table[0]?.[0] ?? '',
         position: table[1]?.[0] ?? '',
      }));
   // Everything printed in the cell must be one of the players read above.
   const printed = players
      .map((p) => `${p.number} ${p.position}`)
      .join(' ');
   if (nodeText(cell) !== printed)
      throw new ParseError(`Unreadable on-ice cell on event ${event}`);
   return players.map(({ number, position }) => {
      if (!isPosition(position))
         throw new ParseError(
            `Invalid on-ice position ${position} on event ${event}`,
         );
      const sweater = sweaterNumber(number, `event ${event}`);
      return {
         playerId: playerIdFor(roster, teamId, sweater),
         sweaterNumber: sweater,
         position,
      };
   });
}

function readEvent(
   row: ReportNode,
   awayId: number,
   homeId: number,
   roster: ShiftRoster,
): ReportEvent {
   const columns = cells(row);
   if (columns.length !== 8)
      throw new ParseError(
         `Play-by-play event row has ${columns.length} cells, expected 8`,
      );
   const [printedNumber, printedPeriod, strength, time, type, description] =
      columns.slice(0, 6).map(nodeText);
   const eventNumber = Number(printedNumber);
   if (!positive(eventNumber) || !/^\d+$/.test(printedNumber ?? ''))
      throw new ParseError(`Invalid event number: ${printedNumber}`);
   const period = Number(printedPeriod);
   if (!positive(period) || !/^\d+$/.test(printedPeriod ?? ''))
      throw new ParseError(
         `Invalid period ${printedPeriod} on event ${eventNumber}`,
      );
   if (strength && !isStrength(strength))
      inconsistent(`Invalid strength ${strength} on event ${eventNumber}`);
   const times = (time ?? '').split(' ');
   const readable = times.length === 2;
   if (!readable)
      inconsistent(`Invalid time ${time} on event ${eventNumber}`);
   if (!type || !/^[A-Z]+$/.test(type))
      throw new ParseError(
         `Invalid event type ${type} on event ${eventNumber}`,
      );
   const away = columns[AWAY_ON_ICE],
      home = columns[HOME_ON_ICE];
   if (!away || !home)
      throw new ParseError(`Missing on-ice cells on event ${eventNumber}`);
   return {
      eventNumber,
      period,
      strength: strength && isStrength(strength) ? strength : null,
      elapsed: readable ? clock(times[0] ?? '', eventNumber) : null,
      remaining: readable ? clock(times[1] ?? '', eventNumber) : null,
      type,
      description: description ?? '',
      onIce: {
         away: readOnIce(away, awayId, roster, eventNumber),
         home: readOnIce(home, homeId, roster, eventNumber),
      },
   };
}

/** `EDM On Ice` / `N.J On Ice` headings: away first, then home. */
function teamHeadings(root: ReportNode): [string, string] {
   // The heading row repeats on every page; it must name the same teams.
   const headings: [string, string][] = [];
   for (const row of descendants(root, 'tr')) {
      const columns = cells(row).map(nodeText);
      if (columns.length !== 8 || columns[0] !== '#') continue;
      const away = /^(\S+) On Ice$/.exec(columns[AWAY_ON_ICE] ?? '')?.[1];
      const home = /^(\S+) On Ice$/.exec(columns[HOME_ON_ICE] ?? '')?.[1];
      if (!away || !home)
         throw new ParseError('Unreadable Play-by-Play column headings');
      if (!headings.some(([a, h]) => a === away && h === home))
         headings.push([away, home]);
   }
   const [only, ...others] = headings;
   if (!only || others.length)
      throw new ParseError(
         'Unsupported Play-by-Play format (no event table)',
      );
   return only;
}

export function parsePlayByPlay(
   gameId: number,
   html: string,
   roster: ShiftRoster,
): APIResult<PlayByPlayReport> {
   return runCheckedParser('Play-by-Play', () => {
      checkRoster(roster, gameId);
      const root = readReport(html, 'Play-by-Play');
      checkGameNumber(root, gameId, 'Play-by-Play');
      const [away, home] = teamHeadings(root);
      const events = descendants(root, 'tr')
         .filter((row) =>
            /\b(evenColor|oddColor)\b/.test(attribute(row, 'class') ?? ''),
         )
         .map((row) =>
            readEvent(row, roster.awayTeam.id, roster.homeTeam.id, roster),
         );
      if (!events.length)
         throw new ParseError('Play-by-Play report contains no events');
      return {
         gameId,
         source: 'html' as const,
         awayTeam: { id: roster.awayTeam.id, abbrev: away },
         homeTeam: { id: roster.homeTeam.id, abbrev: home },
         total: events.length,
         events,
      };
   });
}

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
import type { ShiftRoster } from './shifts.ts';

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
   /** Missing on events that carry no strength, such as period start and end. */
   strength: ReportStrength | null;
   /** Time elapsed in the period, `MM:SS`. */
   elapsed: string;
   /** Time remaining in the period, `MM:SS`. */
   remaining: string;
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

export interface PlayByPlayReport {
   gameId: number;
   source: 'html';
   awayTeam: ReportTeam;
   homeTeam: ReportTeam;
   total: number;
   events: ReportEvent[];
}

const STRENGTHS: readonly string[] = ['EV', 'PP', 'SH'];
const POSITIONS: readonly string[] = ['C', 'L', 'R', 'D', 'G'];

function positive(value: unknown): value is number {
   return (
      typeof value === 'number' && Number.isSafeInteger(value) && value > 0
   );
}

/** `M:SS` or `MM:SS` to `MM:SS` */
function clock(value: string, event: number): string {
   const match = /^(\d{1,2}):([0-5]\d)$/.exec(value);
   if (!match || Number(match[1]) > 20)
      throw new ParseError(`Invalid clock ${value} on event ${event}`);
   return `${match[1]?.padStart(2, '0')}:${match[2]}`;
}

/** The on-ice cell: one nested two-row table (number, position) per player. */
function onIce(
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
      if (!/^\d{1,2}$/.test(number) || !POSITIONS.includes(position)) {
         throw new ParseError(
            `Invalid on-ice player ${number} ${position} on event ${event}`,
         );
      }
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
      if (ids.size !== 1 || !positive(playerId)) {
         throw new ParseError(
            `Unmapped or ambiguous sweater ${number} for team ${teamId}`,
         );
      }
      return {
         playerId,
         sweaterNumber,
         position: position as PositionCode,
      };
   });
}

function event(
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
   const [number, per, str, time, type, description] = columns
      .slice(0, 6)
      .map(nodeText);
   const eventNumber = Number(number);
   if (!positive(eventNumber) || !/^\d+$/.test(number ?? ''))
      throw new ParseError(`Invalid event number: ${number}`);
   const period = Number(per);
   if (!positive(period) || !/^\d+$/.test(per ?? ''))
      throw new ParseError(`Invalid period ${per} on event ${number}`);
   if (str && !STRENGTHS.includes(str))
      throw new ParseError(`Invalid strength ${str} on event ${number}`);
   const times = (time ?? '').split(' ');
   if (times.length !== 2)
      throw new ParseError(`Invalid time ${time} on event ${number}`);
   if (!type || !/^[A-Z]+$/.test(type))
      throw new ParseError(`Invalid event type ${type} on event ${number}`);
   const away = columns[6],
      home = columns[7];
   if (!away || !home)
      throw new ParseError(`Missing on-ice cells on event ${number}`);
   return {
      eventNumber,
      period,
      strength: str ? (str as ReportStrength) : null,
      elapsed: clock(times[0] ?? '', eventNumber),
      remaining: clock(times[1] ?? '', eventNumber),
      type,
      description: description ?? '',
      onIce: {
         away: onIce(away, awayId, roster, eventNumber),
         home: onIce(home, homeId, roster, eventNumber),
      },
   };
}

/** `EDM On Ice` / `N.J On Ice` headings: away first, then home. */
function teamHeadings(root: ReportNode): [string, string] {
   const headings = new Set<string>();
   for (const row of descendants(root, 'tr')) {
      const columns = cells(row).map(nodeText);
      if (columns.length !== 8 || columns[0] !== '#') continue;
      const away = /^(\S+) On Ice$/.exec(columns[6] ?? '')?.[1];
      const home = /^(\S+) On Ice$/.exec(columns[7] ?? '')?.[1];
      if (!away || !home)
         throw new ParseError('Unreadable play-by-play column headings');
      headings.add(`${away} ${home}`);
   }
   const [only, ...others] = headings;
   if (!only || others.length)
      throw new ParseError(
         'Unsupported play-by-play report format (no event table)',
      );
   const [away, home] = only.split(' ');
   return [away ?? '', home ?? ''];
}

export function parsePlayByPlay(
   gameId: number,
   html: string,
   roster: ShiftRoster,
): APIResult<PlayByPlayReport> {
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
      const root = readReport(html, 'play-by-play');
      const [away, home] = teamHeadings(root);
      const events = descendants(root, 'tr')
         .filter((row) =>
            /\b(evenColor|oddColor)\b/.test(attribute(row, 'class') ?? ''),
         )
         .map((row) =>
            event(row, roster.awayTeam.id, roster.homeTeam.id, roster),
         );
      if (!events.length)
         throw new ParseError('Play-by-play report contains no events');
      return {
         success: true,
         data: {
            gameId,
            source: 'html',
            awayTeam: { id: roster.awayTeam.id, abbrev: away },
            homeTeam: { id: roster.homeTeam.id, abbrev: home },
            total: events.length,
            events,
         },
      };
   } catch (error) {
      if (error instanceof ParseError) return { success: false, error };
      return {
         success: false,
         error: new ParseError('Unable to parse the play-by-play report', {
            cause: error,
         }),
      };
   }
}

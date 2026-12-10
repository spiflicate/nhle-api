/**
 * Pure HTML time-on-ice parsing, adapted from who-starts' toi-report.ts at
 * 6688f47f3bdad0f16fc305b2ec84c369ab023666 (original SHA-256:
 * 6c2bc9268d946ae19c28f179fdd304a53d2e5582faabc5ea35b1ce9720c9a580).
 * Adds explicit validation rather than silently skipping unreadable shift rows.
 * No name lookups, text garbling, synthetic source IDs or JSON shift fallback.
 */
import type { APIResult } from '#/client/types.ts';
import { ParseError } from '#/errors/index.ts';
import type { GamecenterPlayByPlay } from '#/types/index.ts';
import {
   checkRoster,
   clockSeconds,
   periodSeconds,
   playerIdFor,
   positive,
} from './parser.ts';
import {
   inconsistent,
   type ReportWarnings,
   runCheckedParser,
} from './warnings.ts';

/** Minimal game-specific context needed to resolve report sweater numbers. */
export interface ShiftRoster {
   id: number;
   homeTeam: Pick<GamecenterPlayByPlay['homeTeam'], 'id'>;
   awayTeam: Pick<GamecenterPlayByPlay['awayTeam'], 'id'>;
   rosterSpots: Pick<
      GamecenterPlayByPlay['rosterSpots'][number],
      'teamId' | 'playerId' | 'sweaterNumber'
   >[];
}

/** One HTML shift. Clocks are elapsed within the period, formatted MM:SS. */
export interface ReportShift {
   /** HTML does not publish the JSON feed's shift/event IDs. */
   id: null;
   eventNumber: null;
   gameId: number;
   teamId: number;
   playerId: number;
   sweaterNumber: number;
   period: number;
   shiftNumber: number;
   startTime: string;
   endTime: string;
   duration: string;
}

export interface ShiftChart extends ReportWarnings {
   gameId: number;
   source: 'html';
   total: number;
   data: ReportShift[];
}

function text(html: string): string {
   return html
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;|&#160;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
}

/** A shift clock, `elapsed / remaining`; the elapsed part, as `MM:SS`. */
function clock(value: string): { value: string; seconds: number } {
   const elapsed = value.split('/')[0]?.trim() ?? '';
   const seconds = clockSeconds(elapsed, 'a shift');
   return { value: elapsed.padStart(5, '0'), seconds };
}

/**
 * Warns about a shift whose clocks contradict each other: it ends before it
 * starts or after its period does, or its printed duration isn't end minus
 * start.
 */
function checkShift(
   shift: ReportShift,
   seconds: { start: number; end: number; duration: number },
   where: string,
): void {
   const { start, end, duration } = seconds;
   const what = `Shift ${shift.shiftNumber} of #${shift.sweaterNumber} (${where})`;
   if (end < start)
      inconsistent(
         `${what} ends before it starts (${shift.startTime}-${shift.endTime})`,
      );
   else if (end - start !== duration)
      inconsistent(
         `${what} lasts ${shift.duration}, not ${shift.startTime}-${shift.endTime}`,
      );
   if (end > periodSeconds(shift.gameId, shift.period))
      inconsistent(
         `${what} ends at ${shift.endTime}, after the end of period ${shift.period}`,
      );
}

function teamShifts(
   html: string,
   gameId: number,
   teamId: number,
   roster: ShiftRoster,
   where: 'home' | 'away',
): ReportShift[] {
   if (!/TIME ON ICE/i.test(text(html)) || !/<\/html\s*>/i.test(html)) {
      throw new ParseError('Missing or incomplete time-on-ice report');
   }
   const blocks = html
      .split(/class=["']playerHeading[^"']*["'][^>]*>/i)
      .slice(1);
   if (!blocks.length)
      throw new ParseError('Time-on-ice report has no player headings');
   const shifts: ReportShift[] = [];
   for (const block of blocks) {
      const heading = text(block.slice(0, block.search(/<\/td>/i)));
      const sweater = /^(\d+)\s/.exec(heading)?.[1];
      if (!sweater)
         throw new ParseError(`Unreadable player heading: ${heading}`);
      const sweaterNumber = Number(sweater);
      // Stop before per-period totals, whose numeric cells are not shifts.
      const summary = /<td[^>]*>\s*Per\s*<\/td>\s*<td[^>]*>\s*SHF/i.exec(
         block,
      );
      if (!summary)
         throw new ParseError(
            `Incomplete shift table for sweater ${sweater}`,
         );
      const table = block.slice(0, summary.index);
      for (const row of table.split(/<tr[^>]*>/i).slice(1)) {
         const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(
            (m) => text(m[1] ?? ''),
         );
         const [shift, per, start, end, duration] = cells;
         if (shift === 'Shift #' || cells.length === 0) continue;
         if (cells.length === 1 && !shift && /\bspacer\b/i.test(row))
            continue;
         if (
            !shift ||
            !/^\d+$/.test(shift) ||
            !per ||
            !start ||
            !end ||
            !duration
         ) {
            throw new ParseError(
               `Unreadable shift row for sweater ${sweater}`,
            );
         }
         const period =
            per === 'OT' ? 4 : /^\d+$/.test(per) ? Number(per) : NaN;
         if (!positive(period) || !positive(Number(shift)))
            throw new ParseError('Invalid shift period or number');
         const from = clock(start),
            to = clock(end),
            length = clock(duration);
         const playerId = playerIdFor(roster, teamId, sweaterNumber);
         const parsed: ReportShift = {
            id: null,
            eventNumber: null,
            gameId,
            teamId,
            playerId,
            sweaterNumber,
            period,
            shiftNumber: Number(shift),
            startTime: from.value,
            endTime: to.value,
            duration: length.value,
         };
         checkShift(
            parsed,
            {
               start: from.seconds,
               end: to.seconds,
               duration: length.seconds,
            },
            where,
         );
         shifts.push(parsed);
      }
   }
   if (!shifts.length)
      throw new ParseError('Time-on-ice report contains no shifts');
   return shifts;
}

export function parseShifts(
   gameId: number,
   home: string,
   away: string,
   roster: ShiftRoster,
): APIResult<ShiftChart> {
   return runCheckedParser(
      'time-on-ice',
      (): Omit<ShiftChart, 'warnings'> => {
         checkRoster(roster, gameId);
         const data = [
            ...teamShifts(home, gameId, roster.homeTeam.id, roster, 'home'),
            ...teamShifts(away, gameId, roster.awayTeam.id, roster, 'away'),
         ];
         return { gameId, source: 'html', total: data.length, data };
      },
   );
}

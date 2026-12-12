/**
 * Steps every HTML report parser shares: checking the game's JSON roster,
 * joining printed sweater numbers to NHL player IDs, reading printed
 * positions, and turning a thrown error into an `APIResult`.
 *
 * Error messages name the report the way the NHL titles it (`Event
 * Summary`, `Faceoff Summary`, ...): `Unsupported <report> format (...)`
 * for markup a parser doesn't recognise, `<report> report is not for game
 * <id>` for a report of another game, and `Unable to parse the <report>
 * report` for anything unexpected.
 */
import type { APIResult } from '#/client/types.ts';
import { ParseError } from '#/errors/index.ts';
import type { PositionCode } from '#/types/index.ts';
import {
   attribute,
   descendants,
   nodeText,
   type ReportNode,
} from './html.ts';
import type { ShiftRoster } from './shifts.ts';

const POSITIONS: readonly PositionCode[] = ['C', 'L', 'R', 'D', 'G'];

export function positive(value: unknown): value is number {
   return (
      typeof value === 'number' && Number.isSafeInteger(value) && value > 0
   );
}

/** A position as the reports print it: `C`, `L`, `R`, `D` or `G`. */
export function isPosition(value: unknown): value is PositionCode {
   return POSITIONS.some((position) => position === value);
}

/** Throws unless `roster` is the JSON roster of `gameId`, with two teams. */
export function checkRoster(roster: ShiftRoster, gameId: number): void {
   if (
      roster.id !== gameId ||
      !positive(roster.homeTeam?.id) ||
      !positive(roster.awayTeam?.id) ||
      roster.homeTeam.id === roster.awayTeam.id ||
      !Array.isArray(roster.rosterSpots)
   ) {
      throw new ParseError('Invalid game-specific roster');
   }
}

/** A printed sweater number, 0-99. */
export function sweaterNumber(
   text: string | undefined,
   where: string,
): number {
   if (text === undefined || !/^\d{1,2}$/.test(text))
      throw new ParseError(`Invalid sweater number "${text}" in ${where}`);
   return Number(text);
}

/**
 * A printed clock or duration, `M:SS` to `MMM:SS` (totals such as a team's
 * time on ice run past 59 minutes), in seconds.
 */
export function clockSeconds(
   text: string | undefined,
   where: string,
): number {
   const match =
      text === undefined ? null : /^(\d{1,3}):([0-5]\d)$/.exec(text);
   if (!match) throw new ParseError(`Invalid clock "${text}" in ${where}`);
   return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * The length of `period` in `gameId`, in seconds: 20 minutes, except a
 * regular-season or preseason overtime, which is 5. Game IDs encode the
 * game type in digits 5-6 (`02` regular season, `03` playoffs).
 */
export function periodSeconds(gameId: number, period: number): number {
   const playoffs = Math.trunc(gameId / 1e4) % 100 === 3;
   return period > 3 && !playoffs ? 300 : 1200;
}

/**
 * The NHL player ID of the `teamId` player wearing `sweaterNumber`, from the
 * game's JSON roster. An unmapped or ambiguous number is a ParseError, never
 * a guess.
 */
export function playerIdFor(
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

/**
 * Throws unless the report's game header (`GameInfo`, repeated on every
 * page of a long report) prints the last four digits of `gameId`, e.g.
 * `Game 0494`, so a report of another game is never parsed as this one.
 */
export function checkGameNumber(
   root: ReportNode,
   gameId: number,
   report: string,
): void {
   const headers = descendants(root, 'table').filter(
      (table) => attribute(table, 'id') === 'GameInfo',
   );
   if (!headers.length)
      throw new ParseError(`Unsupported ${report} format (no game header)`);
   const expected = String(gameId % 10000).padStart(4, '0');
   if (
      headers.some(
         (header) =>
            /\bGame (\d{4})\b/.exec(nodeText(header))?.[1] !== expected,
      )
   )
      throw new ParseError(`${report} report is not for game ${gameId}`);
}

/**
 * Runs a parse that throws on failure and returns its result. A ParseError
 * is returned as is; anything else is wrapped as `Unable to parse the
 * <report> report`.
 */
export function runParser<T>(report: string, read: () => T): APIResult<T> {
   try {
      return { success: true, data: read() };
   } catch (error) {
      return {
         success: false,
         error:
            error instanceof ParseError
               ? error
               : new ParseError(`Unable to parse the ${report} report`, {
                    cause: error,
                 }),
      };
   }
}

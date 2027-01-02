/**
 * Odd values inside a report: printed figures that contradict each other (a
 * total that isn't the sum of its rows, a percentage that doesn't match its
 * counts, more faceoffs won than taken), and a few single values that can't
 * be read (a clock, a strength, a time zone, the attendance).
 *
 * The report is still what the NHL published, so a parser returns its
 * figures as printed, or null for one it can't read, and lists each in
 * `warnings` instead of failing. Markup it can't read, other values it
 * doesn't recognise and sweater numbers it can't map are still ParseErrors.
 *
 * Parsing is synchronous, so the list being filled is module state, set
 * for the duration of one `runCheckedParser` call. A parser that ever
 * becomes asynchronous has to pass the list explicitly instead.
 */
import type { APIResult } from '#/client/types.ts';
import { ParseError } from '#/errors/index.ts';
import { runParser } from './parser.ts';

/** The `warnings` of a report whose figures are cross-checked. */
export interface ReportWarnings {
   /**
    * Odd values in the report, one message each: figures that contradict
    * each other (a total that isn't the sum of its rows), which are returned
    * as printed, and single values that can't be read, which are null. Empty
    * when there are none.
    */
   warnings: string[];
}

let active: string[] | null = null;

/**
 * `runParser`, adding the inconsistencies `read` records with
 * `inconsistent` or `consistent` as `warnings`.
 */
export function runCheckedParser<T>(
   report: string,
   read: () => T,
): APIResult<T & ReportWarnings> {
   const previous = active;
   const warnings: string[] = [];
   active = warnings;
   try {
      const result = runParser(report, read);
      return result.success
         ? { success: true, data: { ...result.data, warnings } }
         : result;
   } finally {
      active = previous;
   }
}

/**
 * Record an inconsistency. Outside `runCheckedParser` it throws, so a check
 * never passes silently.
 */
export function inconsistent(message: string): void {
   if (!active) throw new ParseError(message);
   active.push(message);
}

/** Record `message` unless `ok`. */
export function consistent(ok: boolean, message: string): void {
   if (!ok) inconsistent(message);
}

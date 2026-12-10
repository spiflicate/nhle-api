/**
 * Inconsistencies inside a report: printed figures that contradict each
 * other (a total that isn't the sum of its rows, a percentage that doesn't
 * match its counts, the two sides of a pairing disagreeing).
 *
 * The report is still what the NHL published, so a parser returns its
 * figures as printed and lists each inconsistency in `warnings` instead of
 * failing. Markup it can't read, values it doesn't recognise and sweater
 * numbers it can't map are still ParseErrors.
 *
 * Parsing is synchronous, so the collector is module state set for the
 * duration of one `collectWarnings` call.
 */
import { ParseError } from '#/errors/index.ts';

let active: string[] | null = null;

/** Run a parse and gather the inconsistencies it finds. */
export function collectWarnings<T>(parse: () => T): {
   value: T;
   warnings: string[];
} {
   const previous = active;
   const warnings: string[] = [];
   active = warnings;
   try {
      return { value: parse(), warnings };
   } finally {
      active = previous;
   }
}

/**
 * Record an inconsistency. Outside `collectWarnings` it throws, so a check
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

/**
 * Parsers for the official HTML game reports. Kept out of the public
 * `reports` namespace; they are exercised through it and by fixture
 * tests.
 */

import type { APIResult } from '#/client/types.ts';
import { ParseError } from '#/errors/index.ts';
import type { ReportWarnings } from './warnings.ts';

/** A recorded start or end time from the Game Summary header */
export interface ReportTime {
   /** Local time as printed, 12-hour without am/pm, e.g. '2:16' */
   local: string;
   /** Zone abbreviation as printed, e.g. 'CDT'; empty when none is printed */
   zone: string;
   /**
    * The time in UTC, e.g. '2026-10-25T19:16:00Z'. Null when it can't be
    * worked out: a time that doesn't exist (`2:76`), an unknown zone, a start
    * that isn't near the scheduled one, or an end whose start has no UTC
    * time. A warning says which.
    */
   utc: string | null;
}

/** When a game actually started and ended, from its Game Summary report */
export interface GameTimes {
   /** Local game date, e.g. '2026-10-25' */
   date: string;
   /** Null before the game has started */
   start: ReportTime | null;
   /** Null while the game is in progress */
   end: ReportTime | null;
}

/** The times, with a warning for each one that has no UTC time */
export interface GameTimesReport extends GameTimes, ReportWarnings {}

/**
 * UTC offsets in hours of the zone abbreviations the reports print:
 * North American venues, plus Global Series games in Europe, which print
 * local time too. A time in any other zone has no UTC time, rather than
 * a wrong one.
 *
 * `PCT`, `ABT` and `MBT` are what Vancouver, Edmonton/Calgary and Winnipeg
 * reports print from November 1, 2026: the daylight-time offsets kept
 * through the winter, so they match the API's `venueUTCOffset` (-07:00,
 * -06:00 and -05:00).
 * `BST` is London 2007 (2007020001); no report has printed `GMT` yet.
 */
export const ZONE_OFFSETS: Readonly<Record<string, number>> = {
   EST: -5,
   EDT: -4,
   CST: -6,
   CDT: -5,
   MST: -7,
   MDT: -6,
   PST: -8,
   PDT: -7,
   PCT: -7,
   ABT: -6,
   MBT: -5,
   CET: 1,
   CEST: 2,
   EET: 2,
   EEST: 3,
   GMT: 0,
   BST: 1,
};

const MONTHS = [
   'January',
   'February',
   'March',
   'April',
   'May',
   'June',
   'July',
   'August',
   'September',
   'October',
   'November',
   'December',
];

const DATE_RE = new RegExp(
   `(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day,\\s+(${MONTHS.join('|')})\\s+(\\d{1,2}),\\s+(\\d{4})`,
);
// The zone is optional here so that a missing one gives a warning
// instead of reading as "not started"
const TIME_RE = (label: string) =>
   new RegExp(`\\b${label}\\s+(\\d{1,2}):(\\d{2})(?:\\s+([A-Za-z]+))?`);

const DAY = 24 * 60;

/** How far the actual start may be from the scheduled one, in minutes */
export const START_WINDOW = { before: 60, after: 6 * 60 } as const;

/**
 * Read the local date and the start and end times from a Game Summary
 * (`GS`) report.
 *
 * The report prints 12-hour times without am/pm:
 * - with `scheduledStart`, the start is whichever reading falls between
 *   {@link START_WINDOW} `before` minutes before and `after` minutes
 *   after it; when neither does, the times have no UTC time;
 * - without it, a start at 10:xx or 11:xx is morning, 12:xx is noon and
 *   1:xx to 9:xx is afternoon or evening, since NHL games start between
 *   late morning and night local time;
 * - the end is the first time after the start that matches the printed
 *   value, so an end before the start falls on the next day.
 *
 * A time in a zone not in {@link ZONE_OFFSETS} has no UTC time either. Each
 * time without one is returned as printed, with a warning.
 *
 * @param html - The report page
 * @param scheduledStart - The scheduled start in UTC, e.g. a game's
 * `startTimeUTC`, used to tell morning from evening
 * @returns The times, or a ParseError when the page has no game date or
 * an end without a start
 */
export function parseGameTimes(
   html: string,
   scheduledStart?: Date,
): APIResult<GameTimesReport> {
   const text = html.replace(/&nbsp;|\u00a0/g, ' ');
   const dateMatch = DATE_RE.exec(text);
   if (!dateMatch) return failure('No game date found in the Game Summary');
   const [, monthName = '', day = '', year = ''] = dateMatch;
   const date = `${year}-${pad(MONTHS.indexOf(monthName) + 1)}-${pad(Number(day))}`;

   const start = TIME_RE('Start').exec(text);
   const end = TIME_RE('End').exec(text);
   if (end && !start) return failure(`'${end[0].trim()}' without a start`);

   const warnings: string[] = [];
   // Whether a printed time exists and its zone is known
   const convertible = (match: RegExpExecArray): boolean => {
      const [printed, hour, minute, zone] = match;
      if (Number(hour) > 23 || Number(minute) > 59) {
         warnings.push(`Invalid time in '${printed.trim()}'`);
         return false;
      }
      if (zone !== undefined && Object.hasOwn(ZONE_OFFSETS, zone))
         return true;
      warnings.push(
         `Unknown time zone ${zone === undefined ? '(none)' : `'${zone}'`} in '${printed.trim()}'`,
      );
      return false;
   };

   // Minutes after local midnight of the game date
   let startMinutes: number | null = null;
   if (start && convertible(start)) {
      startMinutes = scheduledStart
         ? scheduledToMinutes(start, date, scheduledStart)
         : startToMinutes(start);
      if (scheduledStart && startMinutes === null)
         warnings.push(
            `'${start[0].trim()}' is neither am nor pm within ${START_WINDOW.before} minutes before to ${START_WINDOW.after} minutes after the scheduled start ${isoMinutes(scheduledStart.getTime())}`,
         );
   }
   // The end is only am or pm relative to the start
   let endMinutes: number | null = null;
   if (end && convertible(end)) {
      if (startMinutes !== null)
         endMinutes = endToMinutes(end, startMinutes);
      else
         warnings.push(
            `'${end[0].trim()}' can't be converted to UTC without the start`,
         );
   }

   return {
      success: true,
      data: {
         date,
         start: start && toReportTime(start, date, startMinutes),
         end: end && toReportTime(end, date, endMinutes),
         warnings,
      },
   };
}

function failure(message: string): APIResult<never> {
   return { success: false, error: new ParseError(message) };
}

function startToMinutes(match: RegExpExecArray): number {
   const hour = Number(match[1]);
   const minute = Number(match[2]);
   const hour24 = hour >= 10 ? hour : hour + 12;
   return hour24 * 60 + minute;
}

/** The am or pm reading of `match` that is near `scheduled`, if any */
function scheduledToMinutes(
   match: RegExpExecArray,
   date: string,
   scheduled: Date,
): number | null {
   const base = (Number(match[1]) % 12) * 60 + Number(match[2]);
   const from = scheduled.getTime() - START_WINDOW.before * 60_000;
   const to = scheduled.getTime() + START_WINDOW.after * 60_000;
   for (const candidate of [base, base + DAY / 2]) {
      const ms = utcMs(date, candidate, match[3] ?? '');
      if (ms >= from && ms <= to) return candidate;
   }
   return null;
}

function endToMinutes(match: RegExpExecArray, after: number): number {
   const base = (Number(match[1]) % 12) * 60 + Number(match[2]);
   for (const candidate of [base, base + DAY / 2, base + DAY]) {
      if (candidate >= after) return candidate;
   }
   return base + DAY + DAY / 2;
}

function toReportTime(
   match: RegExpExecArray,
   date: string,
   minutes: number | null,
): ReportTime {
   const [, hour = '', minute = '', zone = ''] = match;
   return {
      local: `${Number(hour)}:${minute}`,
      zone,
      utc: minutes === null ? null : isoMinutes(utcMs(date, minutes, zone)),
   };
}

/** Epoch ms of `minutes` after local midnight of `date` in `zone` */
function utcMs(date: string, minutes: number, zone: string): number {
   const offset = ZONE_OFFSETS[zone] ?? 0;
   const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
   return Date.UTC(y, m - 1, d, 0, minutes - offset * 60);
}

/** '2026-10-25T19:16:00Z' */
function isoMinutes(ms: number): string {
   return new Date(ms).toISOString().replace(/:\d{2}\.\d{3}Z$/, ':00Z');
}

function pad(n: number): string {
   return String(n).padStart(2, '0');
}

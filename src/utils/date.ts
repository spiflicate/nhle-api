/**
 * NHL season and date utilities.
 *
 * These helpers define the calendar semantics used by NHL API parameters.
 * Calendar values are evaluated in Pacific time ({@link NHL_TIMEZONE}),
 * regardless of the process's local time zone. Use `getNHLDate` and
 * `getNHLMonth` for the NHL date or month at a moment, such as a game's
 * start time. To choose a day or a month, write `'2024-01-05'` or `'2024-01'`.
 */

/**
 * Time zone that decides which NHL date a moment belongs to.
 *
 * The NHL lists a game under one date, even when it runs past midnight in
 * the East. Late games are over by midnight Pacific, so the date changes
 * between one night's games and the next day's. In the East it would change
 * while games are still being played.
 */
export const NHL_TIMEZONE = 'America/Los_Angeles';

/**
 * Returns the NHL date (`YYYY-MM-DD`) at a moment, wherever the caller is.
 *
 * The date is resolved in {@link NHL_TIMEZONE}, not UTC or local time, so
 * midnight in a zone east of it, such as `new Date(2024, 0, 5)` in Toronto,
 * gives the day before. For a chosen day, use the string `'2024-01-05'`.
 * @param date - The moment, such as `new Date()` for now.
 * @returns The date formatted as `YYYY-MM-DD`.
 * @throws RangeError If `date` is invalid.
 */
export const getNHLDate = (date: Date): string =>
   new Intl.DateTimeFormat('en-CA', {
      timeZone: NHL_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
   }).format(date);
/**
 * Returns the NHL date now, as `YYYY-MM-DD`. It changes at midnight Pacific.
 * @returns The current date formatted as `YYYY-MM-DD`.
 */
export const getCurrentNHLDate = (): string => getNHLDate(new Date());

/**
 * Returns the NHL month at a moment, as `YYYY-MM`.
 *
 * The calendar month is resolved in {@link NHL_TIMEZONE}, not UTC. Midnight
 * on the 1st in a zone east of Pacific, such as `new Date(2024, 0, 1)` in
 * Toronto, gives the month before (`'2023-12'`). For a chosen month, use the
 * string `'2024-01'`.
 * @param date - The moment, such as a game's start time.
 * @returns The month formatted as `YYYY-MM`.
 * @throws RangeError If `date` is invalid.
 */
export const getNHLMonth = (date: Date): string => {
   return new Intl.DateTimeFormat('en-CA', {
      timeZone: NHL_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
   }).format(date);
};

/**
 * Returns the current month as `YYYY-MM` in {@link NHL_TIMEZONE}.
 * @returns The current month formatted as `YYYY-MM`.
 */
export const getCurrentNHLMonth = (): string => getNHLMonth(new Date());

/**
 * Formats a date as `YYYY` in {@link NHL_TIMEZONE}.
 * @param date - A valid date to format.
 * @returns The year formatted as `YYYY`.
 * @throws RangeError If `date` is invalid.
 */
export const getYear = (date: Date): string =>
   new Intl.DateTimeFormat('en-CA', {
      timeZone: NHL_TIMEZONE,
      year: 'numeric',
   }).format(date);
/**
 * Returns the current year as `YYYY` in {@link NHL_TIMEZONE}.
 * @returns The current year formatted as `YYYY`.
 */
export const getCurrentNHLYear = (): string => getYear(new Date());

/** Season label for a calendar month. A new season starts in July. */
const seasonOf = (year: number, month: number): string =>
   month < 7 ? `${year - 1}${year}` : `${year}${year + 1}`;

/**
 * Returns the NHL season label associated with a date as `yyyyYYYY` (for
 * example, `20232024`). The season label starts on July 1: dates from
 * January through June belong to the season that started in the previous
 * calendar year, while dates from July through December belong to the season
 * starting in the current calendar year.
 *
 * A `'YYYY-MM-DD'` or `'YYYY-MM'` string is a chosen calendar day or month
 * and is used as written: `'2024-07-01'` is in `'20242025'`. A `Date`, or a
 * string with a time, is a moment, and its month is resolved in
 * {@link NHL_TIMEZONE}.
 * @param date - A `'YYYY-MM-DD'` or `'YYYY-MM'` string, a valid `Date`, or
 * another date string accepted by the `Date` constructor.
 * @returns The season formatted as `yyyyYYYY`.
 * @throws RangeError If the date is invalid, including a day or month that
 * does not exist, such as `'2024-02-31'`.
 */
export const getSeason = (date: string | Date): string => {
   if (typeof date === 'string' && /^\d{4}-\d{2}(-\d{2})?$/.test(date)) {
      const day = date.length === 7 ? `${date}-01` : date;
      const parsed = new Date(`${day}T00:00:00Z`);
      // `Date` rolls 31 February over into March, so compare what it read
      if (
         Number.isNaN(parsed.getTime()) ||
         !parsed.toISOString().startsWith(day)
      ) {
         throw new RangeError(`Invalid date: ${date}`);
      }
      return seasonOf(Number(day.slice(0, 4)), Number(day.slice(5, 7)));
   }
   const format = new Intl.DateTimeFormat('en-CA', {
      timeZone: NHL_TIMEZONE,
      year: 'numeric',
      month: 'numeric',
   }).formatToParts(date instanceof Date ? date : new Date(date));
   const month = format.find((part) => part.type === 'month')?.value;
   const year = format.find((part) => part.type === 'year')?.value;
   if (!year) {
      throw new Error('Invalid date provided, could not extract year');
   }
   return seasonOf(parseInt(year, 10), Number(month));
};
/**
 * Returns the current NHL season as `yyyyYYYY` in {@link NHL_TIMEZONE}.
 * @returns The current season formatted as `yyyyYYYY`.
 */
export const getCurrentSeason = (): string => getSeason(new Date());

/** Lower bound used when validating NHL API date ranges. */
export const NHL_START_DATE = new Date('1917-12-01');

/**
 * Upper bound for the current NHL season, set to June 30 of its ending year.
 */
export const NHL_END_DATE = new Date(
   `${getCurrentSeason().slice(4, 8)}-06-30`,
);

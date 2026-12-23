import { type Out, type Type, type } from 'arktype';
import type { APIResult } from '#/client/types.ts';
import { EDGE, NHL } from '#/constants/index.ts';
import { ValidationError } from '#/errors/index.ts';
import {
   getCurrentNHLDate,
   getCurrentNHLYear,
   getCurrentSeason,
   getNHLDate,
} from '#/utils/date.ts';

export function isParseError(value: unknown): value is type.errors {
   return value instanceof type.errors;
}

/** A failed result for parameters that did not pass validation */
export function invalidParams<T>(
   errors: type.errors,
   endpoint: string,
): APIResult<T> {
   return {
      success: false,
      error: new ValidationError(errors.summary, { endpoint }),
   };
}

export function createValidationError(
   parsed: unknown,
   path: string,
): ValidationError | null {
   if (parsed instanceof type.errors) {
      return new ValidationError(parsed.summary, { endpoint: path });
   }
   return null;
}

function isIntegerBetween(
   value: number,
   min: number,
   max: number,
): boolean {
   return Number.isInteger(value) && value >= min && value <= max;
}

/**
 * A number, or a numeric string converted to one, that passes `isValid`.
 *
 * The check runs on the value as passed. Narrowing `string.numeric.parse`
 * would check after the conversion, where the error can't use the schema's
 * description ("must be valid according to an anonymous predicate") and quotes
 * the converted number. A single check for both kinds of input also keeps the
 * message to one line.
 */
function numeric(isValid: (value: number) => boolean) {
   return type('number | string.numeric')
      .narrow((v) => isValid(Number(v)))
      .pipe((v) => Number(v));
}

// The upper bound is read from the clock on each check, so a process that runs
// past July 1 accepts the new season. The message keeps the bound from load.
export const Year = numeric((v) =>
   isIntegerBetween(v, NHL.START_YEAR, NHL.CURRENT.YEAR),
).describe(`a valid year from ${NHL.START_YEAR} to ${NHL.END_YEAR}`);

export const NHLMonth = type('string')
   .narrow((v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(v))
   .describe('a valid month, formatted as YYYY-MM');

/**
 * Whether a string is a `YYYY-MM-DD` date that exists. arktype's
 * `string.date.iso` only checks the format, and `Date` turns `2024-02-31`
 * into March 2.
 */
function isFullDate(value: string): boolean {
   if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
   const date = new Date(value);
   return (
      !Number.isNaN(date.valueOf()) &&
      date.toISOString().slice(0, 10) === value
   );
}

/**
 * The date the NHL records a game under. A string is that date, used as
 * written, so it can't have a time. A `Date` is a moment, and gives the NHL
 * date at that moment.
 */
export const NHLDate = type('Date | string')
   .narrow((v) => v instanceof Date || isFullDate(v))
   .pipe((v) => (typeof v === 'string' ? v : getNHLDate(v)))
   .describe(
      'a valid date, either as a string (formatted as YYYY-MM-DD) or a Date object',
   );

/** Whether a season that has begun, or is current, starts in `year` */
function isSeasonStartYear(year: number): boolean {
   return isIntegerBetween(year, NHL.START_YEAR, NHL.CURRENT.YEAR - 1);
}

export const Season = numeric((v) => {
   const year = Math.trunc(v / 10000);
   return isSeasonStartYear(year) && year + 1 === v % 10000;
})
   .pipe((v) => v.toString())
   .describe(`a valid NHL season, e.g. ${NHL.CURRENT.SEASON}`);

const TeamAbbrevCode = type.enumerated(
   ...(Object.keys(NHL.TeamsEnum) as (keyof typeof NHL.TeamsEnum)[]),
   ...(Object.keys(
      NHL.InactiveTeamsEnum,
   ) as (keyof typeof NHL.InactiveTeamsEnum)[]),
);

/**
 * A team abbreviation in any case, sent in upper case: the form the APIs
 * document and always accept (some also take lower case).
 *
 * The code is checked before the conversion, not by piping into
 * `TeamAbbrevCode`: that would quote the converted value in the error, and
 * list every code instead of using the description.
 */
export const TeamAbbrev = type('string')
   .narrow((v) => TeamAbbrevCode.allows(v.toUpperCase()))
   .pipe((v) => v.toUpperCase() as typeof TeamAbbrevCode.infer)
   .describe('a valid NHL team abbreviation, e.g. TOR');

export const TeamId = type
   .enumerated(
      ...Object.values(NHL.TeamsEnum),
      ...Object.values(NHL.InactiveTeamsEnum),
   )
   .describe('a valid NHL team ID');

export const GameType = type
   .enumerated(
      ...(Object.keys(
         NHL.GameTypeEnum,
      ) as (keyof typeof NHL.GameTypeEnum)[]),
   )
   .pipe((v) => NHL.GameTypeEnum[v])
   .or(type('1|2|3|4|19'))
   .describe('a valid NHL game type (e.g., REG, PRE, POST)');

/** Regular-season games in the longest season: 84 per team since 2026-27 */
const MAX_GAME_NUMBER = (84 * 32) / 2;

export const GameNumber = numeric((v) =>
   isIntegerBetween(v, 1, MAX_GAME_NUMBER),
)
   .pipe((v) => v.toString())
   .describe(`a valid NHL game number between 1 and ${MAX_GAME_NUMBER}`);

export const DraftRound = type('number')
   .narrow((v) => isIntegerBetween(v, 1, 7))
   .or(type(/^(1|2|3|4|5|6|7)$/))
   .pipe((v) => (typeof v === 'number' ? v.toString() : v))
   .describe('a valid NHL draft round (1-7)');

export const PlayoffRound = type('number')
   .narrow((v) => isIntegerBetween(v, 1, 4))
   .or(type(/^(1|2|3|4)$/))
   .pipe((v) => (typeof v === 'number' ? v.toString() : v))
   .describe('a valid NHL playoff round (1-4)');

export const EventId = numeric(
   (v) => Number.isInteger(v) && v > 0,
).describe('a positive integer representing an NHL event ID');

export const GameTypeCode = type('1|2|3|4|19').describe(
   'a valid NHL game type code (1=PRE, 2=REG, 3=POST, 4=ASG, 19=INTL)',
);

const parseGameIdParts = type({
   year: numeric(isSeasonStartYear),
   gameType: GameType,
   gameNumber: GameNumber,
});

export const GameId = numeric((v) => {
   if (!Number.isInteger(v) || v < 0) return false;
   const year = Math.trunc(v / 1e6); // remove last 6 digits
   const gameType = Math.trunc(v / 1e4) % 1e2; // remove last 4 digits, then get last 2 digits
   const gameNumber = v % 1e4; // get last 4 digits
   return !isParseError(parseGameIdParts({ year, gameType, gameNumber }));
}).describe('a positive integer representing an NHL game ID');

export const SeriesLetter = type
   .enumerated(...Object.values(NHL.SeriesLetterEnum))
   .describe('a valid NHL playoff series letter (A-O)');

export const CountryCode = type(/^[a-zA-Z]{2}$/)
   .pipe((v) => v.toLowerCase())
   .describe('a valid ISO 3166-1 alpha-2 country code, e.g. US, CA, RU');

// The API only matches Canadian codes written as `A1A 1A1`.
export const PostalCode = type(/^[a-zA-Z]\d[a-zA-Z][ -]?\d[a-zA-Z]\d$/)
   .or(type(/^\d{5}$/))
   .pipe((v) =>
      v.length === 5 ? v : `${v.slice(0, 3)} ${v.slice(-3)}`.toUpperCase(),
   )
   .describe(
      'a valid postal code, either US ZIP code (5 digit) or Canadian postal code (A1A 1A1, A1A1A1 or A1A-1A1)',
   );

export const PlayerId = numeric((v) =>
   isIntegerBetween(v, NHL.PLAYER_ID_RANGE.MIN, NHL.PLAYER_ID_RANGE.MAX),
)
   .pipe((v) => v.toString())
   .describe('a valid NHL player ID');

export const SaveLocationCategory = type
   .enumerated(
      ...(Object.keys(
         EDGE.SaveLocationCategoryEnum,
      ) as (keyof typeof EDGE.SaveLocationCategoryEnum)[]),
   )
   .pipe((v) => EDGE.SaveLocationCategoryEnum[v]);

export const ShotLocationSort = type
   .enumerated(
      ...(Object.keys(
         EDGE.ShotLocationSortEnum,
      ) as (keyof typeof EDGE.ShotLocationSortEnum)[]),
   )
   .pipe((v) => EDGE.ShotLocationSortEnum[v]);

export const SaveLocationSort = type
   .enumerated(
      ...(Object.keys(
         EDGE.SaveLocationSortEnum,
      ) as (keyof typeof EDGE.SaveLocationSortEnum)[]),
   )
   .pipe((v) => EDGE.SaveLocationSortEnum[v]);

export const SavePercentage5v5Sort = type
   .enumerated(
      ...(Object.keys(
         EDGE.SavePercentage5v5SortEnum,
      ) as (keyof typeof EDGE.SavePercentage5v5SortEnum)[]),
   )
   .pipe((v) => EDGE.SavePercentage5v5SortEnum[v]);

export const SavePercentageSort = type
   .enumerated(
      ...(Object.keys(
         EDGE.SavePercentageSortEnum,
      ) as (keyof typeof EDGE.SavePercentageSortEnum)[]),
   )
   .pipe((v) => EDGE.SavePercentageSortEnum[v]);

export const PositionFilter = type
   .enumerated(
      ...(Object.keys(
         EDGE.PositionFilterEnum,
      ) as (keyof typeof EDGE.PositionFilterEnum)[]),
   )
   .pipe((v) => EDGE.PositionFilterEnum[v]);

export const SkatersStrength = type
   .enumerated(
      ...(Object.keys(
         EDGE.SkatersStrengthEnum,
      ) as (keyof typeof EDGE.SkatersStrengthEnum)[]),
   )
   .pipe((v) => EDGE.SkatersStrengthEnum[v]);

export const ShotSpeedSort = type
   .enumerated(
      ...(Object.keys(
         EDGE.ShotSpeedSortEnum,
      ) as (keyof typeof EDGE.ShotSpeedSortEnum)[]),
   )
   .pipe((v) => EDGE.ShotSpeedSortEnum[v]);

export const SkatingSpeedSort = type
   .enumerated(
      ...(Object.keys(
         EDGE.SkatingSpeedSortEnum,
      ) as (keyof typeof EDGE.SkatingSpeedSortEnum)[]),
   )
   .pipe((v) => EDGE.SkatingSpeedSortEnum[v]);

export const SkatingDistanceSort = type
   .enumerated(
      ...(Object.keys(
         EDGE.SkatingDistanceSortEnum,
      ) as (keyof typeof EDGE.SkatingDistanceSortEnum)[]),
   )
   .pipe((v) => EDGE.SkatingDistanceSortEnum[v]);

export const ShotLocationCategory = type
   .enumerated(
      ...(Object.keys(
         EDGE.ShotLocationCategoryEnum,
      ) as (keyof typeof EDGE.ShotLocationCategoryEnum)[]),
   )
   .pipe((v) => EDGE.ShotLocationCategoryEnum[v]);

export const ZoneTimeSort = type
   .enumerated(
      ...(Object.keys(
         EDGE.ZoneTimeSortEnum,
      ) as (keyof typeof EDGE.ZoneTimeSortEnum)[]),
   )
   .pipe((v) => EDGE.ZoneTimeSortEnum[v]);

/**
 * Accepts `undefined` for an optional filter and resolves it to the
 * filter's value for `fallback`. Unlike `.default()`, this also covers
 * parameters that are passed explicitly as `undefined`.
 */
export function withDefault<i extends string, o extends string>(
   schema: Type<(In: i) => Out<o>>,
   fallback: NoInfer<i>,
): [Type<(In: i | undefined) => Out<o>>, '=', i] {
   const resolved = schema.assert(fallback);
   const optional = schema
      .or('undefined')
      .pipe((v) => v ?? resolved) as unknown as Type<
      (In: i | undefined) => Out<o>
   >;
   return [optional, '=', fallback];
}

/** utility types */

export const BaseParams = type({
   season: Season.or('undefined').pipe((v) => v ?? NHL.CURRENT.SEASON),
   gameType: GameType.or('undefined').pipe(
      (v) => v ?? NHL.GameTypeEnum.REG,
   ),
});

export const PlayerParams = BaseParams.merge({
   playerId: PlayerId,
   season: Season,
});

export const TeamParams = BaseParams.merge({
   teamId: TeamId,
});

export const top10Params = BaseParams.merge({
   position: withDefault(PositionFilter, 'ALL'),
   strength: withDefault(SkatersStrength, 'ALL'),
});

// The draft is in late June, so the latest one held is in the year the current
// season started. The API has no picks for a later draft.
export const DraftParams = type({
   year: Year.or('undefined').pipe(
      (v) => v ?? Number(getCurrentSeason().slice(0, 4)),
   ),
   round: DraftRound.or('undefined').optional(),
});

export const GameIdAndEventId = type({
   gameId: GameId,
   eventId: EventId,
});

export const GameIdAndTeam = type({
   gameId: GameId,
   team: TeamAbbrev,
});

export const TeamAndSeasonParams = type({
   team: TeamAbbrev,
   season: Season.or('undefined').pipe((v) => v ?? NHL.CURRENT.SEASON),
});

export const SeriesAndSeasonParams = type({
   seriesLetter: SeriesLetter,
   season: Season.or('undefined').pipe((v) => v ?? NHL.CURRENT.SEASON),
});

export const SeriesParams = type({
   seriesLetter: SeriesLetter,
   year: Year.or('undefined').pipe((v) => v ?? Number(getCurrentNHLYear())),
});

export const ScheduleParams = type({
   team: TeamAbbrev,
   date: NHLDate.or('undefined').pipe((v) => v ?? getCurrentNHLDate()),
});

/**
 * The month is required, so the caller fills in the default. For an optional
 * one, arktype describes a value of the wrong type, such as a `Date`, as "must
 * be a string or undefined", without the format.
 */
export const ScheduleMonthParams = type({
   team: TeamAbbrev,
   month: NHLMonth,
});

export const StatsLeadersLimit = type('number.integer').describe(
   'an integer (-1 returns every player)',
);

export const SkaterLeaderCategory = type
   .enumerated(
      'goals',
      'assists',
      'points',
      'plusMinus',
      'goalsPp',
      'goalsSh',
      'penaltyMins',
      'faceoffLeaders',
      'toi',
   )
   .describe('a skater leaders category');

export const GoalieLeaderCategory = type
   .enumerated('wins', 'shutouts', 'savePctg', 'goalsAgainstAverage')
   .describe('a goalie leaders category');

export const BulkMetaParams = type({
   players: PlayerId.array()
      .or('undefined')
      .pipe((v) => v ?? []),
   teams: TeamAbbrev.array()
      .or('undefined')
      .pipe((v) => v ?? []),
}).narrow(
   (v, ctx) =>
      v.players.length + v.teams.length > 0 ||
      ctx.mustBe('at least one player id or team abbreviation'),
);

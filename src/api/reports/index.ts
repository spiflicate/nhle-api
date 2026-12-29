/**
 * ======================================================================
 * Official HTML game reports ("RTSS reports") on www.nhl.com
 * Base URL: https://www.nhl.com/scores/htmlreports
 * ======================================================================
 * The reports carry data the JSON APIs don't, such as the time a game
 * actually started. A report that hasn't been published yet returns 404.
 */

import { createNHLClient } from '#/client/index.ts';
import type { APIResult } from '#/client/types.ts';
import { ParseError, ValidationError } from '#/errors/index.ts';
import type { GameId } from '#/types/index.ts';
import { GameId as GameIdAT, isParseError } from '#/utils/schemas.ts';
import {
   boxscore,
   playByPlay as gamecenterPlayByPlay,
} from '../gamecenter/game.ts';
import {
   type EventSummaryReport,
   parseEventSummary,
} from './event-summary.ts';
import {
   type FaceoffComparisonReport,
   parseFaceoffComparison,
} from './faceoff-comparison.ts';
import {
   type FaceoffSummaryReport,
   parseFaceoffSummary,
} from './faceoff-summary.ts';
import { type GameTimes, parseGameTimes } from './parse.ts';
import { type PlayByPlayReport, parsePlayByPlay } from './play-by-play.ts';
import {
   type PlayingRosterReport,
   parsePlayingRoster,
} from './playing-roster.ts';
import {
   parseShifts,
   type ShiftChart,
   type ShiftRoster,
} from './shifts.ts';
import {
   parseShotSummary,
   type ShotSummaryReport,
} from './shot-summary.ts';
import { type GameSummary, parseGameSummary } from './summary.ts';

export type {
   ByStrength,
   EventSummaryFaceoffs,
   EventSummaryPlayer,
   EventSummaryReport,
   EventSummaryShots,
   EventSummaryStats,
   EventSummaryTeam,
   EventSummaryToi,
} from './event-summary.ts';
export type {
   FaceoffComparisonPlayer,
   FaceoffComparisonReport,
   FaceoffComparisonTeam,
   FaceoffPairing,
   FaceoffPlayerLine,
} from './faceoff-comparison.ts';
export type {
   FaceoffByState,
   FaceoffPeriodRow,
   FaceoffStrengthLabel,
   FaceoffStrengthRow,
   FaceoffSummaryPlayer,
   FaceoffSummaryReport,
   FaceoffSummaryTeam,
} from './faceoff-summary.ts';
export type { FaceoffRecord, FaceoffZones } from './faceoffs.ts';
export type { GameTimes, ReportTime } from './parse.ts';
export type {
   PlayByPlayReport,
   ReportEvent,
   ReportEventType,
   ReportOnIcePlayer,
   ReportStrength,
   ReportTeam,
} from './play-by-play.ts';
export type {
   PlayingRosterReport,
   RosterCaptaincy,
   RosterOfficial,
   RosterPlayer,
   RosterScratch,
   RosterTeam,
} from './playing-roster.ts';
export type { ReportShift, ShiftChart, ShiftRoster } from './shifts.ts';
export type {
   PlayerShotPeriod,
   ShotCount,
   ShotSituation,
   ShotSummaryPlayer,
   ShotSummaryReport,
   ShotSummaryTeam,
   ShotsByStrength,
   TeamShotCounts,
   TeamShotPeriod,
} from './shot-summary.ts';
export type {
   GameSummary,
   SummaryGoal,
   SummaryGoalie,
   SummaryPenalty,
   SummaryPeriod,
   SummaryStar,
   SummaryStrength,
   SummaryTeam,
} from './summary.ts';

/** Return the report HTML instead of parsing it. */
export interface ReportOptions {
   raw?: boolean;
}

/** Both time-on-ice reports, unchanged from the HTML client. */
export interface RawShiftReports {
   home: string;
   away: string;
}

export interface ShiftsOptions extends ReportOptions {
   /** Game-specific PBP roster; avoids a play-by-play request. Ignored in raw mode. */
   playByPlay?: ShiftRoster;
}

export interface PlayByPlayOptions extends ReportOptions {
   /** Game-specific PBP roster; avoids a JSON play-by-play request. Ignored in raw mode. */
   playByPlay?: ShiftRoster;
}

export interface EventSummaryOptions extends ReportOptions {
   /** Game-specific PBP roster; avoids a JSON play-by-play request. Ignored in raw mode. */
   playByPlay?: ShiftRoster;
}

export interface FaceoffSummaryOptions extends ReportOptions {
   /** Game-specific PBP roster; avoids a JSON play-by-play request. Ignored in raw mode. */
   playByPlay?: ShiftRoster;
}

export interface FaceoffComparisonOptions extends ReportOptions {
   /** Game-specific PBP roster; avoids a JSON play-by-play request. Ignored in raw mode. */
   playByPlay?: ShiftRoster;
}

export interface PlayingRosterOptions extends ReportOptions {
   /** Game-specific PBP roster; avoids a JSON play-by-play request. Ignored in raw mode. */
   playByPlay?: ShiftRoster;
}

export interface ShotSummaryOptions extends ReportOptions {
   /** Game-specific PBP roster; avoids a JSON play-by-play request. Ignored in raw mode. */
   playByPlay?: ShiftRoster;
}

/** Options for {@link gameTimes} */
export interface GameTimesOptions {
   /**
    * The scheduled start in UTC, e.g. the game's `startTimeUTC` from a
    * schedule you already have. Saves the boxscore request `gameTimes`
    * makes to look it up.
    */
   scheduledStart?: string | Date;
}

/** Raw mode ignores `scheduledStart` and makes no boxscore request. */
export interface GameSummaryOptions
   extends GameTimesOptions,
      ReportOptions {}

const BASE_URL = 'https://www.nhl.com/scores/htmlreports';

const reportsClient = createNHLClient({
   baseUrl: BASE_URL,
   headers: { Accept: 'text/html' },
});

/**
 * Report codes:
 * - `GS` Game Summary
 * - `ES` Event Summary
 * - `PL` Play-by-Play
 * - `FS` Faceoff Summary
 * - `FC` Faceoff Comparison
 * - `RO` Playing Roster
 * - `SS` Shot Summary
 * - `TV` / `TH` Time on Ice, away / home
 */
export const REPORT_CODES = [
   'GS',
   'ES',
   'PL',
   'FS',
   'FC',
   'RO',
   'SS',
   'TV',
   'TH',
] as const;
export type ReportCode = (typeof REPORT_CODES)[number];

/** `{season}/{code}{gameNumber}.HTM`, relative to the base URL */
function reportPath(gameId: number, code: ReportCode): string {
   const year = Math.trunc(gameId / 1e6);
   const gameNumber = String(gameId % 1e6).padStart(6, '0');
   return `${year}${year + 1}/${code}${gameNumber}.HTM`;
}

/**
 * Build the URL of a game's report
 *
 * @param gameId - 10-digit game id
 * @param code - Report code, e.g. 'GS' for the Game Summary
 * @returns The report URL
 * @throws {ValidationError} When the game id isn't valid
 *
 * @example
 * reports.url(2026020180, 'GS');
 * // 'https://www.nhl.com/scores/htmlreports/20262027/GS020180.HTM'
 */
export function url(gameId: GameId, code: ReportCode): string {
   const parsed = GameIdAT(gameId);
   if (isParseError(parsed)) throw new ValidationError(parsed.summary);
   return `${BASE_URL}/${reportPath(parsed, code)}`;
}

/**
 * Get when a game actually started and ended, from its Game Summary
 * report. The JSON APIs only have the scheduled start time.
 *
 * Times are printed in the venue's local zone and converted to UTC. A
 * zone abbreviation other than the North American zones (including
 * PCT and ABT), GMT/BST, CET/CEST and EET/EEST gives a ParseError rather
 * than a guessed UTC time.
 *
 * The report prints times without am/pm, so the start is read as the am
 * or pm time that falls between 1 hour before and 6 hours after the
 * scheduled start; when neither does, the result is a ParseError. The
 * scheduled start comes from `options.scheduledStart`, or else from the
 * game's boxscore (one more request).
 *
 * @param gameId - 10-digit game id
 * @param options - Optional scheduled start
 * @returns Promise resolving to the local date and the start and end
 * times (`start` is null until the puck drops, `end` until the game
 * ends); a game whose report isn't published yet, which happens one to
 * two hours before the scheduled start, gives a NotFoundError result,
 * and a header that can't be read or converted a ParseError.
 * For the full report (parsed or raw HTML), use {@link gameSummary}.
 *
 * @example
 * const result = await reports.gameTimes(2026020180);
 * if (result.success) console.log(result.data.start?.utc);
 * // '2026-10-25T19:16:00Z'
 *
 * // With the scheduled start from a schedule you already fetched
 * await reports.gameTimes(game.id, { scheduledStart: game.startTimeUTC });
 */
export async function gameTimes(
   gameId: GameId,
   options: GameTimesOptions = {},
): Promise<APIResult<GameTimes>> {
   const result = await summaryReport(gameId, options);
   if (!result.success) return result;
   const times = parseGameTimes(
      result.data.html,
      result.data.scheduledStart,
   );
   return withSummaryEndpoint(gameId, times);
}

/**
 * Read the full Game Summary (GS): teams/score, times, attendance/venue,
 * goals, penalties, period/strength totals, goalies, officials and stars.
 * Names and sweater numbers are as printed, without synthetic player IDs.
 * Figures the sheet prints that contradict each other (goals listed vs the
 * score, period rows vs the TOT row, goalie lines vs the other team's goals
 * and shots or the strength times) are returned as printed and listed in
 * `warnings`. `raw: true` returns GS HTML without parsing or a boxscore
 * lookup. {@link gameTimes} reads only the header and has no `warnings`.
 */
export function gameSummary(
   gameId: GameId,
   options: GameSummaryOptions & { raw: true },
): Promise<APIResult<string>>;
export function gameSummary(
   gameId: GameId,
   options?: GameSummaryOptions & { raw?: false },
): Promise<APIResult<GameSummary>>;
export function gameSummary(
   gameId: GameId,
   options: GameSummaryOptions,
): Promise<APIResult<GameSummary | string>>;
export async function gameSummary(
   gameId: GameId,
   options: GameSummaryOptions = {},
): Promise<APIResult<GameSummary | string>> {
   const parsed = GameIdAT(gameId);
   if (isParseError(parsed))
      return { success: false, error: new ValidationError(parsed.summary) };
   if (options.raw !== undefined && typeof options.raw !== 'boolean') {
      return {
         success: false,
         error: new ValidationError('raw must be a boolean'),
      };
   }
   if (options.raw) return reportsClient.getText(reportPath(parsed, 'GS'));
   const result = await summaryReport(parsed, options);
   if (!result.success) return result;
   return withSummaryEndpoint(
      parsed,
      parseGameSummary(
         parsed,
         result.data.html,
         result.data.scheduledStart,
      ),
   );
}

function withSummaryEndpoint<T>(
   gameId: GameId,
   result: APIResult<T>,
): APIResult<T> {
   if (result.success) return result;
   return {
      success: false,
      error: new ParseError(result.error.message, {
         endpoint: url(gameId, 'GS'),
      }),
   };
}

/** Shared acquisition; gameTimes deliberately needs only the header to parse. */
async function summaryReport(
   gameId: GameId,
   options: GameTimesOptions,
): Promise<APIResult<{ html: string; scheduledStart: Date }>> {
   const parsed = GameIdAT(gameId);
   if (isParseError(parsed)) {
      return {
         success: false,
         error: new ValidationError(parsed.summary),
      };
   }

   let scheduledStart = options.scheduledStart;
   if (
      scheduledStart !== undefined &&
      Number.isNaN(new Date(scheduledStart).getTime())
   ) {
      return {
         success: false,
         error: new ValidationError(
            `scheduledStart must be a valid date (was ${String(scheduledStart)})`,
         ),
      };
   }

   const path = reportPath(parsed, 'GS');
   const [result, game] = await Promise.all([
      reportsClient.getText(path),
      scheduledStart === undefined ? boxscore(parsed) : undefined,
   ]);
   if (!result.success) return result;
   if (game) {
      if (!game.success) return game;
      scheduledStart = game.data.startTimeUTC;
   }

   return {
      success: true,
      data: {
         html: result.data,
         scheduledStart: new Date(scheduledStart ?? NaN),
      },
   };
}

/**
 * Read shifts from the home/away time-on-ice reports. No JSON shift fallback.
 * Parsed mode also fetches PBP to join team/sweater numbers to NHL player IDs,
 * unless `playByPlay` is supplied. Raw mode fetches only TH and TV, returning
 * `{ home, away }` HTML. Missing reports return the client's error; unreadable
 * rows or ambiguous/unmapped sweaters return a ParseError, not partial data.
 * A shift whose clocks contradict each other (it ends before it starts or
 * after its period, or its duration isn't end minus start) is returned as
 * printed and listed in `warnings`. A regular-season overtime is 5 minutes,
 * a playoff one 20. Rows are preserved in report order (home then away),
 * including duplicates.
 */
export function shifts(
   gameId: GameId,
   options: ShiftsOptions & { raw: true },
): Promise<APIResult<RawShiftReports>>;
export function shifts(
   gameId: GameId,
   options?: ShiftsOptions & { raw?: false },
): Promise<APIResult<ShiftChart>>;
export function shifts(
   gameId: GameId,
   options: ShiftsOptions,
): Promise<APIResult<ShiftChart | RawShiftReports>>;
export async function shifts(
   gameId: GameId,
   options: ShiftsOptions = {},
): Promise<APIResult<ShiftChart | RawShiftReports>> {
   const parsed = GameIdAT(gameId);
   if (isParseError(parsed)) {
      return { success: false, error: new ValidationError(parsed.summary) };
   }
   if (options.raw !== undefined && typeof options.raw !== 'boolean') {
      return {
         success: false,
         error: new ValidationError('raw must be a boolean'),
      };
   }
   if (
      !options.raw &&
      options.playByPlay &&
      options.playByPlay.id !== parsed
   ) {
      return {
         success: false,
         error: new ValidationError(
            'playByPlay must belong to the requested game',
         ),
      };
   }
   const [home, away] = await Promise.all([
      reportsClient.getText(reportPath(parsed, 'TH')),
      reportsClient.getText(reportPath(parsed, 'TV')),
   ]);
   if (!home.success) return home;
   if (!away.success) return away;
   if (options.raw)
      return { success: true, data: { home: home.data, away: away.data } };

   const roster = options.playByPlay
      ? { success: true as const, data: options.playByPlay }
      : await gamecenterPlayByPlay(parsed);
   if (!roster.success) return roster;
   return parseShifts(parsed, home.data, away.data, roster.data);
}

/**
 * Read the HTML play-by-play report (PL): every event with the players on
 * the ice for both teams, which the JSON play-by-play doesn't carry.
 *
 * Parsed mode also fetches the JSON play-by-play to join team and sweater
 * numbers to NHL player IDs, unless `playByPlay` is supplied. `raw: true`
 * returns the report HTML (about 1 MB) without that request.
 *
 * Supported from 2007-08 on; older reports use other markup and give a
 * ParseError. A report that isn't published yet gives the client's error
 * (NotFoundError). An unreadable row or an unmapped or ambiguous sweater
 * number gives a ParseError, never partial data. An unreadable clock is
 * returned as `null` and listed in `warnings`.
 *
 * @example
 * const result = await reports.playByPlay(2026020494);
 * if (result.success) {
 *    const goal = result.data.events.find((e) => e.type === 'GOAL');
 *    console.log(goal?.onIce.home.map((p) => p.playerId));
 * }
 */
export function playByPlay(
   gameId: GameId,
   options: PlayByPlayOptions & { raw: true },
): Promise<APIResult<string>>;
export function playByPlay(
   gameId: GameId,
   options?: PlayByPlayOptions & { raw?: false },
): Promise<APIResult<PlayByPlayReport>>;
export function playByPlay(
   gameId: GameId,
   options: PlayByPlayOptions,
): Promise<APIResult<PlayByPlayReport | string>>;
export async function playByPlay(
   gameId: GameId,
   options: PlayByPlayOptions = {},
): Promise<APIResult<PlayByPlayReport | string>> {
   const parsed = GameIdAT(gameId);
   if (isParseError(parsed)) {
      return { success: false, error: new ValidationError(parsed.summary) };
   }
   if (options.raw !== undefined && typeof options.raw !== 'boolean') {
      return {
         success: false,
         error: new ValidationError('raw must be a boolean'),
      };
   }
   if (
      !options.raw &&
      options.playByPlay &&
      options.playByPlay.id !== parsed
   ) {
      return {
         success: false,
         error: new ValidationError(
            'playByPlay must belong to the requested game',
         ),
      };
   }
   const report = await reportsClient.getText(reportPath(parsed, 'PL'));
   if (!report.success || options.raw) return report;

   const roster = options.playByPlay
      ? { success: true as const, data: options.playByPlay }
      : await gamecenterPlayByPlay(parsed);
   if (!roster.success) return roster;
   const result = parsePlayByPlay(parsed, report.data, roster.data);
   if (result.success) return result;
   return {
      success: false,
      error: new ParseError(result.error.message, {
         endpoint: url(parsed, 'PL'),
      }),
   };
}

/**
 * Read the HTML Event Summary (ES): the per-player box score for both
 * teams (goals, assists, +/-, penalties, time on ice, shots, attempts
 * blocked, missed shots, hits, giveaways, takeaways, blocked shots and
 * faceoffs), with team totals and shot and faceoff summaries by strength.
 *
 * Parsed mode also fetches the JSON play-by-play to join team and sweater
 * numbers to NHL player IDs, unless `playByPlay` is supplied. `raw: true`
 * returns the report HTML without that request.
 *
 * Supported from 2008-09 on; older reports use other markup and give a
 * ParseError. A report that isn't published yet gives the client's error
 * (NotFoundError). An unreadable row or an unmapped or ambiguous sweater
 * number gives a ParseError. Figures the report prints that contradict each
 * other (a total that isn't the sum of its rows) are returned as printed and
 * listed in `warnings`.
 *
 * @example
 * const result = await reports.eventSummary(2026020494);
 * if (result.success) {
 *    const mcdavid = result.data.awayTeam.players.find(
 *       (p) => p.sweaterNumber === 97,
 *    );
 *    console.log(mcdavid?.playerId, mcdavid?.toi?.total);
 * }
 */
export function eventSummary(
   gameId: GameId,
   options: EventSummaryOptions & { raw: true },
): Promise<APIResult<string>>;
export function eventSummary(
   gameId: GameId,
   options?: EventSummaryOptions & { raw?: false },
): Promise<APIResult<EventSummaryReport>>;
export function eventSummary(
   gameId: GameId,
   options: EventSummaryOptions,
): Promise<APIResult<EventSummaryReport | string>>;
export async function eventSummary(
   gameId: GameId,
   options: EventSummaryOptions = {},
): Promise<APIResult<EventSummaryReport | string>> {
   const parsed = GameIdAT(gameId);
   if (isParseError(parsed)) {
      return { success: false, error: new ValidationError(parsed.summary) };
   }
   if (options.raw !== undefined && typeof options.raw !== 'boolean') {
      return {
         success: false,
         error: new ValidationError('raw must be a boolean'),
      };
   }
   if (
      !options.raw &&
      options.playByPlay &&
      options.playByPlay.id !== parsed
   ) {
      return {
         success: false,
         error: new ValidationError(
            'playByPlay must belong to the requested game',
         ),
      };
   }
   const report = await reportsClient.getText(reportPath(parsed, 'ES'));
   if (!report.success || options.raw) return report;

   const roster = options.playByPlay
      ? { success: true as const, data: options.playByPlay }
      : await gamecenterPlayByPlay(parsed);
   if (!roster.success) return roster;
   const result = parseEventSummary(parsed, report.data, roster.data);
   if (result.success) return result;
   return {
      success: false,
      error: new ParseError(result.error.message, {
         endpoint: url(parsed, 'ES'),
      }),
   };
}

/**
 * Read the HTML faceoff summary report (FS): faceoffs won and lost by team
 * and by player, split by period, strength and zone. Counts are returned as
 * won, lost and total; percentages can be derived.
 *
 * Parsed mode also fetches the JSON play-by-play to join sweater numbers to
 * NHL player IDs, unless `playByPlay` is supplied. `raw: true` returns the
 * report HTML without that request.
 *
 * Supported from 2007-08 on; older reports use other markup and give a
 * ParseError. A report that isn't published yet gives the client's error
 * (NotFoundError). An unreadable figure or an unmapped or ambiguous sweater
 * number gives a ParseError. Figures the report prints that contradict each
 * other (a total that isn't the sum of its rows) are returned as printed and
 * listed in `warnings`.
 *
 * @example
 * const result = await reports.faceoffSummary(2026020494);
 * if (result.success) {
 *    const { awayTeam } = result.data;
 *    console.log(awayTeam.name, awayTeam.totals.total.won);
 * }
 */
export function faceoffSummary(
   gameId: GameId,
   options: FaceoffSummaryOptions & { raw: true },
): Promise<APIResult<string>>;
export function faceoffSummary(
   gameId: GameId,
   options?: FaceoffSummaryOptions & { raw?: false },
): Promise<APIResult<FaceoffSummaryReport>>;
export function faceoffSummary(
   gameId: GameId,
   options: FaceoffSummaryOptions,
): Promise<APIResult<FaceoffSummaryReport | string>>;
export async function faceoffSummary(
   gameId: GameId,
   options: FaceoffSummaryOptions = {},
): Promise<APIResult<FaceoffSummaryReport | string>> {
   const parsed = GameIdAT(gameId);
   if (isParseError(parsed)) {
      return { success: false, error: new ValidationError(parsed.summary) };
   }
   if (options.raw !== undefined && typeof options.raw !== 'boolean') {
      return {
         success: false,
         error: new ValidationError('raw must be a boolean'),
      };
   }
   if (
      !options.raw &&
      options.playByPlay &&
      options.playByPlay.id !== parsed
   ) {
      return {
         success: false,
         error: new ValidationError(
            'playByPlay must belong to the requested game',
         ),
      };
   }
   const report = await reportsClient.getText(reportPath(parsed, 'FS'));
   if (!report.success || options.raw) return report;

   const roster = options.playByPlay
      ? { success: true as const, data: options.playByPlay }
      : await gamecenterPlayByPlay(parsed);
   if (!roster.success) return roster;
   const result = parseFaceoffSummary(parsed, report.data, roster.data);
   if (result.success) return result;
   return {
      success: false,
      error: new ParseError(result.error.message, {
         endpoint: url(parsed, 'FS'),
      }),
   };
}

/**
 * Read the HTML faceoff comparison report (FC): how each player who took
 * faceoffs did against each opposing player, by zone, as counts of won,
 * lost and total faceoffs.
 *
 * Parsed mode also fetches the JSON play-by-play to join team and sweater
 * numbers to NHL player IDs, unless `playByPlay` is supplied. `raw: true`
 * returns the report HTML without that request.
 *
 * Supported from 2007-08 on; older reports use other markup and give a
 * ParseError. A report that isn't published yet gives the client's error
 * (NotFoundError). An unreadable row or an unmapped or ambiguous sweater
 * number gives a ParseError. Figures the report prints that contradict each
 * other (a total that isn't the sum of its rows) are returned as printed and
 * listed in `warnings`.
 *
 * @example
 * const result = await reports.faceoffComparison(2026020494);
 * if (result.success) {
 *    const { awayTeam } = result.data;
 *    console.log(awayTeam.pairings[0]?.zones.total);
 * }
 */
export function faceoffComparison(
   gameId: GameId,
   options: FaceoffComparisonOptions & { raw: true },
): Promise<APIResult<string>>;
export function faceoffComparison(
   gameId: GameId,
   options?: FaceoffComparisonOptions & { raw?: false },
): Promise<APIResult<FaceoffComparisonReport>>;
export function faceoffComparison(
   gameId: GameId,
   options: FaceoffComparisonOptions,
): Promise<APIResult<FaceoffComparisonReport | string>>;
export async function faceoffComparison(
   gameId: GameId,
   options: FaceoffComparisonOptions = {},
): Promise<APIResult<FaceoffComparisonReport | string>> {
   const parsed = GameIdAT(gameId);
   if (isParseError(parsed)) {
      return { success: false, error: new ValidationError(parsed.summary) };
   }
   if (options.raw !== undefined && typeof options.raw !== 'boolean') {
      return {
         success: false,
         error: new ValidationError('raw must be a boolean'),
      };
   }
   if (
      !options.raw &&
      options.playByPlay &&
      options.playByPlay.id !== parsed
   ) {
      return {
         success: false,
         error: new ValidationError(
            'playByPlay must belong to the requested game',
         ),
      };
   }
   const report = await reportsClient.getText(reportPath(parsed, 'FC'));
   if (!report.success || options.raw) return report;

   const roster = options.playByPlay
      ? { success: true as const, data: options.playByPlay }
      : await gamecenterPlayByPlay(parsed);
   if (!roster.success) return roster;
   const result = parseFaceoffComparison(parsed, report.data, roster.data);
   if (result.success) return result;
   return {
      success: false,
      error: new ParseError(result.error.message, {
         endpoint: url(parsed, 'FC'),
      }),
   };
}

/**
 * Read the HTML playing roster report (RO): each team's dressed players
 * with the starting lineup and captain/alternate markers, the scratches,
 * head coaches and officials.
 *
 * The JSON feeds have the dressed players (play-by-play `rosterSpots`) and
 * the scratches, coaches and officials (right-rail `gameInfo`); the report
 * adds the starting lineup, the captain markers and the scratches' sweater
 * numbers and positions.
 *
 * Parsed mode also fetches the JSON play-by-play to join team and sweater
 * numbers to NHL player IDs for the dressed players, unless `playByPlay` is
 * supplied. Scratches have no ID: they aren't in that roster. `raw: true`
 * returns the report HTML without that request.
 *
 * Supported from 2007-08 on; the 2006-07 report uses other markup and gives
 * a ParseError. A report that isn't published yet gives the client's error
 * (NotFoundError). An unreadable row or an unmapped or ambiguous sweater
 * number gives a ParseError, never partial data.
 *
 * @example
 * const result = await reports.playingRoster(2026020494);
 * if (result.success) {
 *    const starters = result.data.homeTeam.players.filter((p) => p.starter);
 *    console.log(starters.map((p) => p.name));
 * }
 */
export function playingRoster(
   gameId: GameId,
   options: PlayingRosterOptions & { raw: true },
): Promise<APIResult<string>>;
export function playingRoster(
   gameId: GameId,
   options?: PlayingRosterOptions & { raw?: false },
): Promise<APIResult<PlayingRosterReport>>;
export function playingRoster(
   gameId: GameId,
   options: PlayingRosterOptions,
): Promise<APIResult<PlayingRosterReport | string>>;
export async function playingRoster(
   gameId: GameId,
   options: PlayingRosterOptions = {},
): Promise<APIResult<PlayingRosterReport | string>> {
   const parsed = GameIdAT(gameId);
   if (isParseError(parsed)) {
      return { success: false, error: new ValidationError(parsed.summary) };
   }
   if (options.raw !== undefined && typeof options.raw !== 'boolean') {
      return {
         success: false,
         error: new ValidationError('raw must be a boolean'),
      };
   }
   if (
      !options.raw &&
      options.playByPlay &&
      options.playByPlay.id !== parsed
   ) {
      return {
         success: false,
         error: new ValidationError(
            'playByPlay must belong to the requested game',
         ),
      };
   }
   const report = await reportsClient.getText(reportPath(parsed, 'RO'));
   if (!report.success || options.raw) return report;

   const roster = options.playByPlay
      ? { success: true as const, data: options.playByPlay }
      : await gamecenterPlayByPlay(parsed);
   if (!roster.success) return roster;
   const result = parsePlayingRoster(parsed, report.data, roster.data);
   if (result.success) return result;
   return {
      success: false,
      error: new ParseError(result.error.message, {
         endpoint: url(parsed, 'RO'),
      }),
   };
}

/**
 * Read the HTML shot summary report (SS): goals and shots on goal for each
 * team and player, per period and by strength (EV, PP, SH, and the nine
 * skater situations such as 5v4 for the teams).
 *
 * Parsed mode also fetches the JSON play-by-play to join sweater numbers to
 * NHL player IDs, unless `playByPlay` is supplied. `raw: true` returns the
 * report HTML without that request.
 *
 * Shootout attempts aren't counted, and the report has no goalie lines (use
 * the opposing team's shots). Extra-attacker shots with the goalie pulled
 * count as 5v5 and penalty shots as even strength. Supported from 2007-08
 * on; older reports give a ParseError. A report that isn't published yet
 * gives the client's error (NotFoundError). An unreadable row or an
 * unmapped or ambiguous sweater number gives a ParseError. Figures the
 * report prints that contradict each other (a total that isn't the sum of
 * its rows, or a cell with more goals than shots) are returned as printed
 * and listed in `warnings`. In reports mostly of 2019-20 to 2022-23 (rarely
 * later) a player's per-strength totals can include a shot the period rows
 * print in a strength cell but not in their total, so they can exceed
 * `total.total`; `warnings` names those rows.
 *
 * @example
 * const result = await reports.shotSummary(2026020494);
 * if (result.success) {
 *    const { shots, goals } = result.data.homeTeam.total.total;
 *    console.log(`${goals} goals on ${shots} shots`);
 * }
 */
export function shotSummary(
   gameId: GameId,
   options: ShotSummaryOptions & { raw: true },
): Promise<APIResult<string>>;
export function shotSummary(
   gameId: GameId,
   options?: ShotSummaryOptions & { raw?: false },
): Promise<APIResult<ShotSummaryReport>>;
export function shotSummary(
   gameId: GameId,
   options: ShotSummaryOptions,
): Promise<APIResult<ShotSummaryReport | string>>;
export async function shotSummary(
   gameId: GameId,
   options: ShotSummaryOptions = {},
): Promise<APIResult<ShotSummaryReport | string>> {
   const parsed = GameIdAT(gameId);
   if (isParseError(parsed)) {
      return { success: false, error: new ValidationError(parsed.summary) };
   }
   if (options.raw !== undefined && typeof options.raw !== 'boolean') {
      return {
         success: false,
         error: new ValidationError('raw must be a boolean'),
      };
   }
   if (
      !options.raw &&
      options.playByPlay &&
      options.playByPlay.id !== parsed
   ) {
      return {
         success: false,
         error: new ValidationError(
            'playByPlay must belong to the requested game',
         ),
      };
   }
   const report = await reportsClient.getText(reportPath(parsed, 'SS'));
   if (!report.success || options.raw) return report;

   const roster = options.playByPlay
      ? { success: true as const, data: options.playByPlay }
      : await gamecenterPlayByPlay(parsed);
   if (!roster.success) return roster;
   const result = parseShotSummary(parsed, report.data, roster.data);
   if (result.success) return result;
   return {
      success: false,
      error: new ParseError(result.error.message, {
         endpoint: url(parsed, 'SS'),
      }),
   };
}

/**
 * Response and parameter types for the NHL Stats API
 * (https://api.nhle.com/stats/rest)
 *
 * Every list endpoint answers `{ data: T[], total }`. Report rows (skater,
 * goalie and team reports) vary with the report and with `isAggregate` /
 * `isGame`, so their types list the `summary` fields and keep an index
 * signature for the rest.
 *
 * With `isAggregate=true`, report rows drop per-instance fields (seasonId,
 * teamId, gameId) and team reports add franchise fields; see
 * TeamStatsWithFranchise.
 */

import type { APIResult } from '#/client/types.ts';

/** List response returned by every Stats API list endpoint */
export interface PaginatedData<T> {
   data: T[];
   /**
    * Number of rows matching the query, before `limit`. Report endpoints
    * stop at 10000: a `total` of exactly 10000 may mean more rows match,
    * and rows past the 10000th can't be read (docs/STATS_API_QUIRKS.md)
    */
   total: number;
}

export type APIResultPaginated<T> = APIResult<PaginatedData<T>>;

/**
 * Skater report names listed by `/config` (`playerReportData`).
 * Any other string is accepted for reports added later.
 */
export type SkaterReport =
   | 'bios'
   | 'faceoffpercentages'
   | 'faceoffwins'
   | 'goalsForAgainst'
   | 'penalties'
   | 'penaltyShots'
   | 'penaltykill'
   | 'percentages'
   | 'powerplay'
   | 'puckPossessions'
   | 'realtime'
   | 'scoringRates'
   | 'scoringpergame'
   | 'shootout'
   | 'shottype'
   | 'summary'
   | 'summaryshooting'
   | 'timeonice'
   | (string & {});

/** Goalie report names listed by `/config` (`goalieReportData`) */
export type GoalieReport =
   | 'advanced'
   | 'bios'
   | 'daysrest'
   | 'penaltyShots'
   | 'savesByStrength'
   | 'shootout'
   | 'startedVsRelieved'
   | 'summary'
   | (string & {});

/** Team report names listed by `/config` (`teamReportData`) */
export type TeamReport =
   | 'daysbetweengames'
   | 'faceoffpercentages'
   | 'faceoffwins'
   | 'goalgames'
   | 'goalsagainstbystrength'
   | 'goalsagainstbystrengthgoaliepull'
   | 'goalsbyperiod'
   | 'goalsforbystrength'
   | 'goalsforbystrengthgoaliepull'
   | 'leadingtrailing'
   | 'outshootoutshotby'
   | 'penalties'
   | 'penaltykill'
   | 'penaltykilltime'
   | 'percentages'
   | 'powerplay'
   | 'powerplaytime'
   | 'realtime'
   | 'savePercentage'
   | 'scoretrailfirst'
   | 'shootout'
   | 'shottype'
   | 'summary'
   | 'summaryshooting'
   | (string & {});

/** A player as listed by `/players` and nested in leader rows */
export interface PlayerInfo {
   id: number;
   currentTeamId: number | null;
   firstName: string;
   fullName: string;
   lastName: string;
   positionCode: string;
   sweaterNumber: number | null;
}

/** A team logo, included with `include=logos` */
export interface TeamLogo {
   id: number;
   background: string;
   endSeason: number;
   secureUrl: string;
   startSeason: number;
   teamId: number;
   url: string;
}

/** A team as listed by `/team` and `/team/id/{id}` */
export interface Team {
   id: number;
   franchiseId: number | null;
   fullName: string;
   leagueId: number;
   rawTricode: string;
   triCode: string;
   /** Present with `include=logos`, and on leader rows */
   logos?: TeamLogo[];
}

/** Row of a skater report (fields of the `summary` report) */
export interface SkaterStats {
   playerId: number;
   skaterFullName?: string;
   lastName?: string;
   seasonId?: number;
   teamAbbrevs?: string;
   positionCode?: string;
   /** null for some players */
   shootsCatches?: string | null;
   gamesPlayed?: number;
   goals?: number;
   assists?: number;
   points?: number;
   plusMinus?: number;
   pointsPerGame?: number;
   penaltyMinutes?: number;
   evGoals?: number;
   evPoints?: number;
   ppGoals?: number;
   ppPoints?: number;
   shGoals?: number;
   shPoints?: number;
   otGoals?: number;
   gameWinningGoals?: number;
   shots?: number;
   shootingPct?: number | null;
   faceoffWinPct?: number | null;
   /**
    * Seconds. null before time on ice was tracked (1997-98), and in a
    * total across seasons (`isAggregate`) that includes such a season
    */
   timeOnIcePerGame?: number | null;
   [key: string]: unknown;
}

/** Row of a goalie report (fields of the `summary` report) */
export interface GoalieStats {
   playerId: number;
   goalieFullName?: string;
   lastName?: string;
   seasonId?: number;
   teamAbbrevs?: string;
   shootsCatches?: string;
   gamesPlayed?: number;
   gamesStarted?: number;
   wins?: number;
   losses?: number;
   otLosses?: number | null;
   ties?: number | null;
   shutouts?: number;
   goalsAgainst?: number;
   goalsAgainstAverage?: number;
   saves?: number;
   shotsAgainst?: number;
   savePct?: number | null;
   timeOnIce?: number;
   goals?: number;
   assists?: number;
   points?: number;
   penaltyMinutes?: number;
   [key: string]: unknown;
}

/** Row of a team report (fields of the `summary` report) */
export interface TeamStats {
   teamId?: number;
   teamFullName?: string;
   seasonId?: number;
   gamesPlayed?: number;
   wins?: number;
   losses?: number;
   otLosses?: number | null;
   ties?: number | null;
   points?: number;
   pointPct?: number;
   regulationAndOtWins?: number;
   winsInRegulation?: number;
   winsInShootout?: number;
   goalsFor?: number;
   goalsAgainst?: number;
   goalsForPerGame?: number;
   goalsAgainstPerGame?: number;
   shotsForPerGame?: number;
   shotsAgainstPerGame?: number;
   powerPlayPct?: number | null;
   powerPlayNetPct?: number | null;
   penaltyKillPct?: number | null;
   penaltyKillNetPct?: number | null;
   faceoffWinPct?: number | null;
   teamShutouts?: number;
   [key: string]: unknown;
}

/**
 * Row of a team report requested with `isAggregate=true`: per-team and
 * per-season fields are dropped and franchise fields added.
 */
export interface TeamStatsWithFranchise extends TeamStats {
   franchiseId: number;
   franchiseName: string;
}

/** Skater leader row; the stat field is named after the category */
export interface SkaterLeader {
   player: PlayerInfo;
   team: Team;
   goals?: number;
   assists?: number;
   points?: number;
}

/** Goalie leader row; the stat field is named after the category */
export interface GoalieLeader {
   player: PlayerInfo;
   team: Team;
   gaa?: number | null;
   savePctg?: number | null;
   shutouts?: number;
}

/** Shared fields of a milestone row */
interface Milestone {
   id: number;
   playerId: number;
   firstName: string;
   lastName: string;
   playerFullName: string;
   currentTeamId: number;
   teamAbbrev: string;
   teamCommonName: string;
   teamFullName: string;
   teamPlaceName: string;
   gameTypeId: number;
   gamesPlayed: number;
   /** The stat being approached, e.g. "Goals" or "Shutouts" */
   milestone: string;
   milestoneAmount: number;
}

/** A skater approaching a career milestone */
export interface SkaterMilestone extends Milestone {
   goals: number;
   assists: number;
   points: number;
}

/** A goalie approaching a career milestone */
export interface GoalieMilestone extends Milestone {
   wins: number;
   so: number;
   toiMinutes: number;
}

/** A franchise from `/franchise` */
export interface Franchise {
   id: number;
   fullName: string;
   teamCommonName: string;
   teamPlaceName: string;
}

/** A season from `/season` */
export interface Season {
   /** Season id, e.g. 20242025 */
   id: number;
   formattedSeasonId: string;
   seasonOrdinal: number;
   startDate: string;
   endDate: string;
   preseasonStartdate: string | null;
   regularSeasonEndDate: string;
   numberOfGames: number;
   totalRegularSeasonGames: number;
   totalPlayoffGames: number;
   allStarGameInUse: number;
   conferencesInUse: number;
   divisionsInUse: number;
   entryDraftInUse: number;
   nhlStanleyCupOwner: number;
   olympicsParticipation: number;
   pointForOTLossInUse: number;
   rowInUse: number;
   supplementalDraftInUse: number;
   tiesInUse: number;
   wildcardInUse: number;
   minimumPlayoffMinutesForGoalieStatsLeaders: number;
   minimumRegularGamesForGoalieStatsLeaders: number;
}

/** The season and game type the stats site currently shows, from `/componentSeason` */
export interface ActiveSeason {
   /** The site component, e.g. `'stats'` (same as `component`) */
   id: string;
   /** The site component, e.g. `'stats'` */
   component: string;
   /** 2 = regular season, 3 = playoffs */
   gameTypeId: number;
   /** Season id, e.g. 20262027 */
   seasonId: number;
}

/** A game from `/game` */
export interface Game {
   /** Game id, e.g. 2024020001 */
   id: number;
   season: number;
   /** 1 = preseason, 2 = regular season, 3 = playoffs */
   gameType: number;
   gameNumber: number;
   gameDate: string;
   easternStartTime: string;
   gameScheduleStateId: number;
   gameStateId: number;
   period: number | null;
   homeTeamId: number;
   homeScore: number | null;
   visitingTeamId: number;
   visitingScore: number | null;
}

/** A draft year from `/draft` */
export interface Draft {
   id: number;
   draftYear: number;
   rounds: number;
}

/**
 * Report configuration from `/config`: the columns, filters and sort keys
 * of every skater, goalie and team report.
 */
export interface Config {
   playerReportData: Record<string, unknown>;
   goalieReportData: Record<string, unknown>;
   teamReportData: Record<string, unknown>;
   [key: string]: unknown;
}

/** A country from `/country` */
export interface Country {
   /** Three-letter code, same as country3Code */
   id: string;
   country3Code: string;
   countryCode: string;
   countryName: string;
   nationalityName: string;
   iocCode: string | null;
   hasPlayerStats: number;
   isActive: number;
   imageUrl: string | null;
   thumbnailUrl: string | null;
   olympicUrl: string | null;
}

/** One shift (or goal event) from `/shiftcharts` */
export interface ShiftChart {
   id: number;
   gameId: number;
   playerId: number;
   firstName: string;
   lastName: string;
   teamId: number;
   teamAbbrev: string;
   teamName: string;
   hexValue: string;
   period: number;
   shiftNumber: number;
   startTime: string;
   endTime: string;
   duration: string | null;
   /** 517 = shift, 505 = goal */
   typeCode: number;
   detailCode: number;
   eventNumber: number | null;
   eventDescription: string | null;
   eventDetails: string | null;
}

/** A stat definition from `/glossary` */
export interface GlossaryEntry {
   id: number;
   abbreviation: string;
   fullName: string;
   definition: string;
   firstSeasonForStat: number | null;
   languageCode: string;
   lastUpdated: string;
}

/**
 * Query parameters for Stats API list endpoints
 *
 * Report endpoints (`getStats*`) accept only `cayenneExp`, `factCayenneExp`,
 * `sort`, `isAggregate`, `isGame`, `start` and `limit`; the report functions
 * rewrite these into the exact form the endpoints require (see
 * `src/api/edge-stats/query.ts`). Other parameters are sent as given and
 * rejected by report endpoints with `Unsupported request (PARAM)`.
 */
export interface StatsQueryParams extends Record<string, unknown> {
   /**
    * Cayenne expression for filtering. Report endpoints require a season
    * (`seasonId=20242025`, or a `seasonId<=`/`seasonId>=` range) or a
    * `gameDate` range, and only accept conditions joined with `and`; the
    * report functions put them in the order the endpoints require.
    * Report endpoints reject `playerId`, `gameId` and `teamId` filters;
    * filter teams by `franchiseId`.
    */
   cayenneExp?: string;

   /**
    * Sort field, or a JSON array of `{property, direction}`. On reports the
    * row id (`playerId`, `teamId`, or `franchiseId` when aggregating team
    * reports) is added as the last key, and is the only key when none is
    * given.
    */
   sort?: string;

   /**
    * Sort direction for a plain `sort` field: 'asc' (default) or 'desc'.
    * On reports it is folded into the JSON `sort` and never sent, because
    * the endpoints reject a `dir` parameter. Without a `sort` field there
    * is nothing to apply it to, so it is silently ignored (rows come back
    * ordered by the row id, ascending). It is also ignored when `sort` is a
    * JSON array, whose items carry their own `direction`.
    */
   dir?: 'asc' | 'desc';

   /**
    * Number of results to return. Reports accept 1-100 (default 100) and
    * reject -1; page with `start` to read more rows.
    */
   limit?: number;

   /**
    * Starting index; on reports a multiple of `limit` (default 0), below
    * 10000
    */
   start?: number;

   /** Include related data, e.g. 'logos' on teams (not on reports) */
   include?: string;

   /** Exclude certain fields (not on reports) */
   exclude?: string;

   /**
    * Stat thresholds on the report's rows (e.g. `gamesPlayed>20`). Reports
    * rewrite `>`, `<` and fractional bounds on whole-number columns into
    * the `>=`/`<=` bounds the endpoints accept, by each column's type.
    * `=` with a fractional value on a whole-number column is rejected with
    * a `ValidationError` before any request, since the endpoints would
    * truncate it and return the wrong rows
    */
   factCayenneExp?: string;

   /** Aggregate rows across seasons and teams (default false) */
   isAggregate?: boolean;

   /** Return one row per game (default false) */
   isGame?: boolean;
}

/** Convenience filters for the `getStatsWithFilters` functions */
export interface StatsFilters {
   /** Season id, e.g. 20242025; sent as a one-season range */
   seasonId?: string | number;
   gameTypeId?: number;
   /** Team filter for reports (`teamId` is rejected) */
   franchiseId?: number;
   /** @deprecated Report endpoints reject `playerId` filters since December 2026 */
   playerId?: number;
   /** @deprecated Report endpoints reject `teamId` filters since December 2026; use `franchiseId` */
   teamId?: number;
   /** Any other field, matched with equality */
   [key: string]: string | number | undefined;
}

/** Sorting for the `getStatsWithFilters` functions */
export interface StatsSorting {
   sortBy?: string;
   direction?: 'asc' | 'desc';
}

/** Pagination for the `getStatsWithFilters` functions */
export interface StatsPagination {
   limit?: number;
   start?: number;
}

/** Load a sampled game's cached JSON feeds and parse its cached reports. */

import {
   type EventSummaryReport,
   parseEventSummary,
} from '../../../src/api/reports/event-summary.ts';
import {
   type FaceoffComparisonReport,
   parseFaceoffComparison,
} from '../../../src/api/reports/faceoff-comparison.ts';
import {
   type FaceoffSummaryReport,
   parseFaceoffSummary,
} from '../../../src/api/reports/faceoff-summary.ts';
import {
   type PlayByPlayReport,
   parsePlayByPlay,
} from '../../../src/api/reports/play-by-play.ts';
import {
   type PlayingRosterReport,
   parsePlayingRoster,
} from '../../../src/api/reports/playing-roster.ts';
import {
   parseShotSummary,
   type ShotSummaryReport,
} from '../../../src/api/reports/shot-summary.ts';
import {
   type GameSummary,
   parseGameSummary,
} from '../../../src/api/reports/summary.ts';
import type { APIResult } from '../../../src/client/types.ts';
import { readCached } from './cache.ts';

export interface Localized {
   default?: string;
}

export interface JsonPlay {
   eventId: number;
   periodDescriptor: { number: number; periodType: string };
   timeInPeriod: string;
   situationCode?: string;
   typeDescKey: string;
   details?: {
      eventOwnerTeamId?: number;
      winningPlayerId?: number;
      losingPlayerId?: number;
      zoneCode?: string;
      shootingPlayerId?: number;
      scoringPlayerId?: number;
      duration?: number;
   };
}

export interface JsonRosterSpot {
   teamId: number;
   playerId: number;
   firstName: Localized;
   lastName: Localized;
   sweaterNumber: number;
   positionCode: string;
}

export interface JsonPbp {
   id: number;
   season: number;
   gameType: number;
   homeTeam: { id: number; abbrev: string; score?: number };
   awayTeam: { id: number; abbrev: string; score?: number };
   periodDescriptor?: { number: number; periodType: string };
   gameOutcome?: { lastPeriodType?: string };
   plays: JsonPlay[];
   rosterSpots: JsonRosterSpot[];
}

export interface JsonOfficial {
   default?: string;
}
export interface JsonRailOfficial {
   fullName?: Localized;
   sweaterNumber?: number;
}
export interface JsonRailTeam {
   headCoach?: Localized;
   scratches?: { id: number }[];
}
export interface JsonRail {
   gameInfo?: {
      referees?: JsonRailOfficial[];
      linesmen?: JsonRailOfficial[];
      awayTeam?: JsonRailTeam;
      homeTeam?: JsonRailTeam;
   };
}

export interface JsonBoxscoreGoalie {
   playerId: number;
   pim?: number;
   toi?: string;
}
export interface JsonBoxscore {
   awayTeam: { id: number; score?: number };
   homeTeam: { id: number; score?: number };
   periodDescriptor?: { number: number; periodType: string };
   gameOutcome?: { lastPeriodType?: string };
   playerByGameStats?: {
      awayTeam: { goalies: JsonBoxscoreGoalie[] };
      homeTeam: { goalies: JsonBoxscoreGoalie[] };
   };
}

export interface JsonLanding {
   startTimeUTC?: string;
}

export interface Parsed<T> {
   /** Null when the report isn't published. */
   present: boolean;
   result: APIResult<T> | null;
}

export interface Game {
   id: number;
   season: number;
   kind: 'regular' | 'playoff';
   pbp: JsonPbp;
   rail: JsonRail | null;
   boxscore: JsonBoxscore | null;
   landing: JsonLanding | null;
   pl: Parsed<PlayByPlayReport>;
   es: Parsed<EventSummaryReport>;
   fs: Parsed<FaceoffSummaryReport>;
   fc: Parsed<FaceoffComparisonReport>;
   ro: Parsed<PlayingRosterReport>;
   ss: Parsed<ShotSummaryReport>;
   gs: Parsed<GameSummary>;
}

function json<T>(id: number, kind: string): T | null {
   const text = readCached(`${id}-${kind}.json`);
   return text === null ? null : (JSON.parse(text) as T);
}

function parsed<T>(
   id: number,
   code: string,
   parse: (html: string) => APIResult<T>,
): Parsed<T> {
   const html = readCached(`${id}-${code}.htm`);
   if (html === null) return { present: false, result: null };
   return { present: true, result: parse(html) };
}

export function loadGame(
   id: number,
   kind: 'regular' | 'playoff',
): Game | null {
   const pbp = json<JsonPbp>(id, 'play-by-play');
   if (!pbp) return null;
   const landing = json<JsonLanding>(id, 'landing');
   const start = new Date(landing?.startTimeUTC ?? NaN);
   return {
      id,
      season: Math.trunc(id / 1e6),
      kind,
      pbp,
      rail: json<JsonRail>(id, 'right-rail'),
      boxscore: json<JsonBoxscore>(id, 'boxscore'),
      landing,
      pl: parsed(id, 'PL', (h) => parsePlayByPlay(id, h, pbp)),
      es: parsed(id, 'ES', (h) => parseEventSummary(id, h, pbp)),
      fs: parsed(id, 'FS', (h) => parseFaceoffSummary(id, h, pbp)),
      fc: parsed(id, 'FC', (h) => parseFaceoffComparison(id, h, pbp)),
      ro: parsed(id, 'RO', (h) => parsePlayingRoster(id, h, pbp)),
      ss: parsed(id, 'SS', (h) => parseShotSummary(id, h, pbp)),
      gs: parsed(id, 'GS', (h) => parseGameSummary(id, h, start)),
   };
}

/** The report's data when it parsed. */
export function ok<T>(parsedReport: Parsed<T>): T | null {
   const result = parsedReport.result;
   return result?.success ? result.data : null;
}

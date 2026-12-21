import type {
   GameClock,
   GameScheduleState,
   GameSituation,
   GameState,
   LocalizedText,
   PeriodDescriptor,
   TeamBase,
   TvBroadcast,
   UTCOffset,
} from './common.ts';

export interface Scoreboard {
   focusedDate: string;
   focusedDateCount: number;
   gamesByDate: GamesByDate[];
}

interface GamesByDate {
   date: string;
   games: Game[];
}

interface Game {
   id: number;
   season: number;
   gameType: number;
   gameDate: string;
   gameCenterLink: string;
   venue: LocalizedText;
   startTimeUTC: string;
   easternUTCOffset: UTCOffset;
   venueUTCOffset: UTCOffset;
   tvBroadcasts: TvBroadcast[];
   gameState: GameState;
   gameScheduleState: GameScheduleState;
   awayTeam: Team;
   homeTeam: Team;
   ticketsLink: string;
   ticketsLinkFr: string;
   period?: number;
   periodDescriptor?: PeriodDescriptor;
   clock?: GameClock;
   situation?: GameSituation;
   threeMinRecap?: string;
   threeMinRecapFr?: string;
}

interface Team extends TeamBase {
   name: LocalizedText;
   commonName: LocalizedText;
   placeNameWithPreposition: LocalizedText;
   score?: number;
   sog?: number;
   logo: string;
   record?: string;
}

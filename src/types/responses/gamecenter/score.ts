import type { TeamAbbrev } from '../../types.ts';
import type {
   GameClock,
   GameOutcome,
   GameScheduleState,
   GameSituation,
   GameState,
   GoalModifier,
   HexColorCode,
   LocalizedText,
   PeriodDescriptor,
   PositionCode,
   SeriesStatus,
   SpecialEvent,
   Strength,
   TeamBase,
   TvBroadcast,
   UTCOffset,
} from './common.ts';

export interface Score {
   prevDate: string;
   currentDate: string;
   nextDate: string;
   gameWeek: GameWeek[];
   oddsPartners: OddsPartner[];
   games: Game[];
   /** A named event on the day, e.g. the 4 Nations Face-Off */
   specialEvent?: DaySpecialEvent;
}

/** Like a game's `specialEvent`, but with localized light and dark logos */
interface DaySpecialEvent {
   parentId: number;
   name: LocalizedText;
   /** Missing for some events */
   logo?: {
      light: LocalizedText;
      dark: LocalizedText;
   };
}

interface GameWeek {
   date: string;
   dayAbbrev: string;
   numberOfGames: number;
}

interface Game {
   id: number;
   season: number;
   gameType: number;
   gameDate: string;
   venue: LocalizedText;
   startTimeUTC: string;
   easternUTCOffset: UTCOffset;
   venueUTCOffset: UTCOffset;
   tvBroadcasts: TvBroadcast[];
   gameState: GameState;
   gameScheduleState: GameScheduleState;
   awayTeam: Team;
   homeTeam: Team;
   gameCenterLink: string;
   neutralSite: boolean;
   venueTimezone: string;
   /** Only before the game starts */
   ticketsLink?: string;
   /** Only before the game starts */
   ticketsLinkFr?: string;
   /** Only before the game starts */
   teamLeaders?: TeamLeader[];
   /** The current or final period, once the game has started */
   period?: number;
   /** Once the game has started */
   periodDescriptor?: PeriodDescriptor;
   /** Once the game has started */
   clock?: GameClock;
   /** Set during power plays while the game is live */
   situation?: GameSituation;
   /** Every goal so far, once the game has started */
   goals?: Goal[];
   /** Once the game is over */
   gameOutcome?: ScoreGameOutcome;
   threeMinRecap?: string;
   threeMinRecapFr?: string;
   condensedGame?: string;
   condensedGameFr?: string;
   /** Playoff games only */
   seriesStatus?: SeriesStatus;
   /** Playoff games only */
   seriesUrl?: string;
   specialEvent?: SpecialEvent;
}

interface ScoreGameOutcome extends GameOutcome {
   /** Whether the game ended tied. Only sent for seasons that had ties */
   tie?: boolean;
}

interface Goal {
   period: number;
   periodDescriptor: PeriodDescriptor;
   timeInPeriod: string;
   playerId: number;
   name: LocalizedText;
   firstName: LocalizedText;
   lastName: LocalizedText;
   goalModifier: GoalModifier;
   assists: Assist[];
   mugshot: string;
   teamAbbrev: TeamAbbrev;
   /** Missing on the goal that decides a shootout */
   goalsToDate?: number;
   /** The scorer's goal number in this game; only on some goals */
   goalInGame?: number;
   awayScore: number;
   homeScore: number;
   strength: Strength;
   highlightClipSharingUrl?: string;
   highlightClipSharingUrlFr?: string;
   highlightClip?: number;
   highlightClipFr?: number;
   discreteClip?: number;
   discreteClipFr?: number;
}

interface Assist {
   playerId: number;
   name: LocalizedText;
   assistsToDate: number;
}

interface Team extends TeamBase {
   name: LocalizedText;
   /** Only before the game starts */
   record?: string;
   logo: string;
   /** Once the game has started */
   score?: number;
   /** Once the game has started; missing for some early seasons */
   sog?: number;
   odds?: Odd[];
}

interface Odd {
   providerId: number;
   value: string;
}

interface TeamLeader {
   id: number;
   firstName: LocalizedText;
   lastName: LocalizedText;
   headshot: string;
   teamAbbrev: TeamAbbrev;
   sweaterNumber: number;
   position: PositionCode;
   category: LeaderCategory;
   value: number;
}

type LeaderCategory = 'goals' | 'assists' | 'wins';

interface OddsPartner {
   partnerId: number;
   country: string;
   name: string;
   imageUrl: string;
   siteUrl: string;
   bgColor: HexColorCode;
   textColor: HexColorCode;
   accentColor: HexColorCode;
}

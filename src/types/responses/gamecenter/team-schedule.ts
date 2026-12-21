import type {
   CountryCode,
   GameOutcome,
   GameScheduleState,
   GameState,
   LocalizedText,
   NamedTeam,
   PeriodDescriptor,
   SeriesStatus,
   SpecialEvent,
   TvBroadcast,
} from './common.ts';

export interface TeamScheduleSeason {
   /** The NHL season before, whether or not the team played in it */
   previousSeason?: number;
   currentSeason?: number;
   /** The NHL season after; missing for the latest one */
   nextSeason?: number;
   howToWatch?: HowToWatch;
   /** The French-language page, for teams that have one */
   howToWatchFr?: HowToWatch;
   clubTimezone: string;
   clubUTCOffset: string;
   games: Game[];
}

export interface TeamScheduleMonth {
   currentMonth: string;
   nextMonth?: string;
   calendarUrl?: string;
   /** The French-language calendar, for teams that have one */
   calendarUrlFr?: string;
   howToWatch?: HowToWatch;
   /** The French-language page, for teams that have one */
   howToWatchFr?: HowToWatch;
   clubTimezone: string;
   clubUTCOffset: string;
   games: Game[];
   previousMonth?: string;
}

export interface TeamScheduleWeek {
   nextStartDate?: string;
   calendarUrl?: string;
   /** The French-language calendar, for teams that have one */
   calendarUrlFr?: string;
   howToWatch?: HowToWatch;
   /** The French-language page, for teams that have one */
   howToWatchFr?: HowToWatch;
   clubTimezone: string;
   clubUTCOffset: string;
   games: Game[];
   previousStartDate?: string;
}

/** Where to find the team's broadcasts; only some teams have one */
interface HowToWatch {
   url: string;
   /** Link text, e.g. `Where to Watch` */
   text: string;
}

interface Game {
   id: number;
   season: number;
   gameType: number;
   gameDate: string;
   venue: LocalizedText;
   neutralSite: boolean;
   startTimeUTC: string;
   easternUTCOffset: string;
   venueUTCOffset: string;
   venueTimezone: string;
   gameState: GameState;
   gameScheduleState: GameScheduleState;
   tvBroadcasts: TvBroadcast[];
   awayTeam: Team;
   homeTeam: Team;
   periodDescriptor: PeriodDescriptor;
   gameOutcome?: GameOutcome;
   winningGoalie?: WinningGoal;
   gameCenterLink?: string;
   seriesStatus?: SeriesStatus;
   seriesUrl?: string;
   winningGoalScorer?: WinningGoal;
   specialEvent?: SpecialEvent;
   threeMinRecap?: string;
   condensedGame?: string;
   threeMinRecapFr?: string;
   condensedGameFr?: string;
   ticketsLink?: string;
   ticketsLinkFr?: string;
   alternateBroadcasts?: AlternateBroadcast[];
}

interface Team extends NamedTeam {
   logo?: string;
   darkLogo?: string;
   homeSplitSquad?: boolean;
   awaySplitSquad?: boolean;
   score?: number;
   radioLink?: string;
   airlineLink?: string;
   airlineDesc?: string;
   hotelLink?: string;
   hotelDesc?: string;
   promoLink?: string;
   promoDesc?: string;
}

interface WinningGoal {
   playerId: number;
   firstInitial: LocalizedText;
   lastName: LocalizedText;
}

interface AlternateBroadcast {
   country: CountryCode;
   descriptions: LocalizedText[];
}

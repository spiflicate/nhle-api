import type {
   DayAbbrev,
   GameOutcome,
   GameScheduleState,
   GameState,
   HexColorCode,
   LocalizedText,
   NamedTeam,
   PeriodDescriptor,
   TvBroadcast,
   UTCOffset,
} from './common.ts';

export interface LeagueSchedule {
   nextStartDate: string;
   previousStartDate: string;
   gameWeek: GameWeek[];
   oddsPartners: OddsPartner[];
   preSeasonStartDate: string;
   regularSeasonStartDate: string;
   regularSeasonEndDate: string;
   playoffEndDate: string;
   numberOfGames: number;
}

interface GameWeek {
   date: string;
   dayAbbrev: DayAbbrev;
   numberOfGames: number;
   datePromo: unknown[];
   games: Game[];
}

interface Game {
   id: number;
   season: number;
   gameType: number;
   venue: LocalizedText;
   neutralSite: boolean;
   startTimeUTC: string;
   easternUTCOffset: UTCOffset;
   venueUTCOffset: UTCOffset;
   venueTimezone: string;
   gameState: GameState;
   gameScheduleState: GameScheduleState;
   tvBroadcasts: TvBroadcast[];
   awayTeam: AwayTeam;
   homeTeam: HomeTeam;
   periodDescriptor: PeriodDescriptor;
   ticketsLink?: string;
   ticketsLinkFr?: string;
   gameCenterLink: string;
   gameOutcome?: GameOutcome;
   winningGoalie?: WinningGoalie;
   winningGoalScorer?: WinningGoalScorer;
   threeMinRecap?: string;
   threeMinRecapFr?: string;
   condensedGame?: string;
   condensedGameFr?: string;
}

interface Team extends NamedTeam {
   logo: string;
   darkLogo: string;
   radioLink?: string;
   odds?: Odd[];
   score?: number;
}

interface AwayTeam extends Team {
   awaySplitSquad: boolean;
}

interface HomeTeam extends Team {
   homeSplitSquad: boolean;
}

interface Odd {
   providerId: number;
   value: string;
}

interface WinningGoalScorer {
   playerId: number;
   firstInitial: LocalizedText;
   lastName: LocalizedText;
}

interface WinningGoalie {
   playerId: number;
   firstInitial: LocalizedText;
   lastName: LocalizedText;
}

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

export interface ScheduleCalendar {
   endDate: string;
   nextStartDate: string;
   previousStartDate: string;
   startDate: string;
   teams: CalendarTeam[];
}

interface CalendarTeam extends NamedTeam {
   seasonId: number;
   name: LocalizedText;
   logo: string;
   darkLogo: string;
   french: boolean;
}

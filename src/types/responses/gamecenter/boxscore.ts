import type {
   GameClock,
   GameOutcome,
   GameScheduleState,
   GameSituation,
   GameState,
   LocalizedText,
   NamedTeam,
   PeriodDescriptor,
   PositionCode,
   TvBroadcast,
   UTCOffset,
} from './common.ts';

export interface GamecenterBoxscore {
   id: number;
   season: number;
   gameType: number;
   limitedScoring: boolean;
   gameDate: string;
   venue: LocalizedText;
   venueLocation: LocalizedText;
   startTimeUTC: string;
   easternUTCOffset: UTCOffset;
   venueUTCOffset: UTCOffset;
   tvBroadcasts: TvBroadcast[];
   gameState: GameState;
   gameScheduleState: GameScheduleState;
   periodDescriptor?: PeriodDescriptor;
   regPeriods: number;
   awayTeam: Team;
   homeTeam: Team;
   clock: GameClock;
   playerByGameStats?: PlayerByGameStats;
   summary?: Summary;
   gameOutcome?: GameOutcome;
   situation?: GameSituation;
}

interface Team extends NamedTeam {
   score?: number;
   sog?: number;
   logo: string;
   darkLogo: string;
   radioLink?: string;
   /** French-language radio stream, for teams that have one */
   radioLinkFr?: string;
}

interface PlayerByGameStats {
   awayTeam: PlayerByGameStatsTeam;
   homeTeam: PlayerByGameStatsTeam;
}

interface PlayerByGameStatsTeam {
   forwards: Forward[];
   defense: Defense[];
   goalies: Goalie[];
}
interface BasePlayer {
   playerId: number;
   sweaterNumber: number;
   name: LocalizedText;
   position: PositionCode;
}

interface Skater extends BasePlayer {
   position: Exclude<PositionCode, 'G'>;
   goals: number;
   assists: number;
   points: number;
   plusMinus: number;
   pim: number;
   hits: number;
   powerPlayGoals: number;
   sog: number;
   faceoffWinningPctg: number;
   toi: string;
   blockedShots: number;
   shifts: number;
   giveaways: number;
   takeaways: number;
}

interface Forward extends Skater {
   position: Exclude<PositionCode, 'D' | 'G'>;
}

interface Defense extends Skater {
   position: 'D';
}

interface Goalie extends BasePlayer {
   position: 'G';
   evenStrengthShotsAgainst: string;
   powerPlayShotsAgainst: string;
   shorthandedShotsAgainst: string;
   saveShotsAgainst: string;
   savePctg?: number;
   evenStrengthGoalsAgainst: number;
   powerPlayGoalsAgainst: number;
   shorthandedGoalsAgainst: number;
   pim?: number;
   goalsAgainst: number;
   toi: string;
   starter?: boolean;
   decision?: Decision;
   shotsAgainst: number;
   saves: number;
}

type Decision = 'W' | 'L' | 'O';

type Summary = Record<string, unknown>;

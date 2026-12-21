/**
 * Common types used in Gamecenter API responses
 */
import type { SeriesLetter, TeamAbbrev } from '../../types.ts';

/**
 * The current state of the game, in the order a game moves through them:
 * `FUT`, `PRE`, `LIVE`, `CRIT`, `OVER`, `FINAL`, `OFF`.
 * See `NHL.GameStateEnum` for what each one means.
 */
export type GameState =
   | 'FUT'
   | 'PRE'
   | 'LIVE'
   | 'CRIT'
   | 'OVER'
   | 'FINAL'
   | 'OFF';

/** The current state of the game. */
export type GameScheduleState = 'OK' | 'TBD' | 'CNCL' | (string & {});

/** The type of period in the game. */
export type PeriodType = 'REG' | 'OT' | 'SO';

/** Abbreviated day of the week. (MON = Monday, TUE = Tuesday ...) */
export type DayAbbrev =
   | 'MON'
   | 'TUE'
   | 'WED'
   | 'THU'
   | 'FRI'
   | 'SAT'
   | 'SUN';

/** The type of penalty. (MIN = Minor, BEN = Bench, MAJ = Major ...) */
export type PenaltyTypeCode = 'MIN' | 'BEN' | 'MAJ' | (string & {});

/** The market for this broadcast. (H = Home, A = Away, N = National, S = Satellite Radio) */
export type Market = 'H' | 'A' | 'N' | 'S';

/** The country code for this broadcast. (CA = Canada, US = United States) */
export type CountryCode = 'CA' | 'US';

/** The position code for a player. (C = Center, L = Left Wing, R = Right Wing, D = Defenseman, G = Goalie) */
export type PositionCode = 'C' | 'L' | 'R' | 'D' | 'G';

/**
 * The position code for a draft prospect. The draft endpoints spell
 * wingers `LW`/`RW` and may list a generic forward (`F`) or two
 * positions (`C/LW`).
 */
export type DraftPositionCode =
   | 'C'
   | 'LW'
   | 'RW'
   | 'D'
   | 'G'
   | 'F'
   | 'C/LW'
   | 'C/RW'
   | 'LW/RW';

/** Player's shooting/catching handedness. (L = Left, R = Right) */
export type ShootsCatches = 'L' | 'R';

export type HexColorCode = `#${string}`;

export type UTCOffset = `+${number}:${number}` | `-${number}:${number}`;

export type GoalModifier =
   | 'none'
   | 'empty-net'
   | 'awarded-empty-net'
   | 'penalty-shot'
   | 'own-goal'
   | 'own-goal-empty-net';

export type DefendingSide = 'left' | 'right';

export type Strength = 'ev' | 'pp' | 'sh';

export type ZoneCode = 'N' | 'D' | 'O';

export type ShotType =
   | 'backhand'
   | 'bat'
   | 'between-legs'
   | 'deflected'
   | 'poke'
   | 'slap'
   | 'snap'
   | 'tip-in'
   | 'wrap-around'
   | 'wrist'
   | (string & {});

export type PenaltyDescKey =
   | 'tripping'
   | 'hooking'
   | 'interference'
   | 'high-sticking'
   | 'roughing'
   | 'unsportsmanlike-conduct'
   | 'slashing'
   | 'delaying-game-puck-over-glass'
   | 'holding'
   | 'holding-the-stick'
   | 'too-many-men-on-the-ice'
   | 'fighting'
   | 'minor'
   | 'cross-checking'
   | (string & {});

export type Reason =
   | 'blocked'
   | 'failed-bank-attempt'
   | 'wide-right'
   | 'goalie-stopped-after-sog'
   | 'offside'
   | 'teammate-blocked'
   | 'icing'
   | 'puck-in-netting'
   | 'wide-left'
   | 'high-and-wide-left'
   | 'puck-frozen'
   | 'above-crossbar'
   | 'tv-timeout'
   | 'hand-pass'
   | 'skater-puck-frozen'
   | 'high-stick'
   | 'high-and-wide-right'
   | 'hit-crossbar'
   | 'puck-in-benches'
   | 'hit-right-post'
   | 'short'
   | 'referee-or-linesman'
   | 'puck-in-crowd'
   | 'hit-left-post'
   | 'player-equipment'
   | 'net-dislodged-defensive-skater'
   | 'home-timeout'
   | 'chlg-hm-goal-interference'
   | 'video-review'
   | 'chlg-league-missed-stoppage'
   | 'visitor-timeout'
   | 'official-injury'
   | (string & {});

export type EventTypeDescKey =
   | 'period-start'
   | 'faceoff'
   | 'blocked-shot'
   | 'goal'
   | 'hit'
   | 'giveaway'
   | 'missed-shot'
   | 'shot-on-goal'
   | 'stoppage'
   | 'takeaway'
   | 'penalty'
   | 'period-end'
   | 'delayed-penalty'
   | 'game-end'
   | (string & {});

/** An object containing a default string an optional localized strings. */
export interface LocalizedText {
   /** Default */
   default: string;
   /** French */
   fr?: string;
   /** Czech */
   cs?: string;
   /** German */
   de?: string;
   /** Spanish */
   es?: string;
   /** Finnish */
   fi?: string;
   /** Slovak */
   sk?: string;
   /** Swedish */
   sv?: string;
}

export interface TvBroadcast {
   id: number;
   market: Market;
   countryCode: CountryCode;
   network: string;
   sequenceNumber: number;
   /** e.g. `en`, `fr`; on some broadcasts */
   languageCode?: string;
   parentId?: number;
   logoUrls?: ThemedLogos;
}

/** Light and dark versions of a logo. */
export interface ThemedLogos {
   light: string;
   dark: string;
}

/** A period of a game: the current or final one, or the one an event is in. */
export interface PeriodDescriptor {
   number: number;
   periodType: PeriodType;
   maxRegulationPeriods: number;
   /** Only present for some games that went to overtime. */
   otPeriods?: number;
}

/** How a finished game ended. */
export interface GameOutcome {
   lastPeriodType: PeriodType;
   /** Only present for some games that went to overtime. */
   otPeriods?: number;
}

/** The game clock. */
export interface GameClock {
   timeRemaining: string;
   secondsRemaining: number;
   running: boolean;
   inIntermission: boolean;
}

/** Skater strength while a game is live; set during power plays. */
export interface GameSituation {
   homeTeam: GameSituationTeam;
   awayTeam: GameSituationTeam;
   situationCode: string;
   /** Missing during an intermission, when a power play carries over */
   timeRemaining?: string;
   /** Missing during an intermission, when a power play carries over */
   secondsRemaining?: number;
}

/** One team's side of a `GameSituation`. */
export interface GameSituationTeam {
   abbrev: TeamAbbrev;
   /** e.g. `PP`, `EN` */
   situationDescriptions?: string[];
   strength: number;
}

/**
 * What team objects have in common. Each endpoint adds its own fields: which
 * names, logos and scores a team carries differs between them.
 */
export interface TeamBase {
   id: number;
   abbrev: TeamAbbrev;
}

/** A team with its full set of names. */
export interface NamedTeam extends TeamBase {
   commonName: LocalizedText;
   placeName: LocalizedText;
   placeNameWithPreposition: LocalizedText;
}

/** Where a playoff series stands, on one of its games. */
export interface SeriesStatus {
   round: number;
   seriesAbbrev: string;
   seriesTitle: string;
   seriesLetter: SeriesLetter;
   neededToWin: number;
   topSeedTeamAbbrev?: TeamAbbrev;
   topSeedWins: number;
   bottomSeedTeamAbbrev?: TeamAbbrev;
   bottomSeedWins: number;
   gameNumberOfSeries: number;
}

/** The named event a game is part of, e.g. the Heritage Classic. */
export interface SpecialEvent {
   parentId: number;
   name: LocalizedText;
   lightLogoUrl?: LocalizedText;
}

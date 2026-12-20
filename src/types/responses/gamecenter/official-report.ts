import type {
   GameState,
   LocalizedText,
   PeriodType,
   PositionCode,
   UTCOffset,
} from './common.js';

/**
 * One team's time-on-ice report (`official-report/{gameId}/{team}/toi-shift`):
 * the JSON form of the TH/TV HTML report, with NHL player IDs. Games before
 * 2009-10 answer with an empty `players` list.
 */
export interface OfficialReportTOIShift {
   reportHeader: OfficialReportHeader;
   /** The team the report is for */
   teamId: number;
   /** Every player who dressed for the team, goalies included */
   players: TimeOnIcePlayer[];
}

export interface OfficialReportHeader {
   gameId: number;
   seasonId: number;
   gameTypeId: number;
   gameNumber: number;
   gameDate: string;
   venue: LocalizedText;
   periodDescriptor: ReportPeriodDescriptor;
   attendance: number;
   startTimeUTC: string;
   /** Missing for older games */
   puckDropTimeUTC?: string;
   /** Missing for older games */
   endTimeUTC?: string;
   generatedTimeUTC: string;
   easternUTCOffset: UTCOffset;
   venueUTCOffset: UTCOffset;
   venueTimezone: string;
   gameState: GameState;
   nhlLogo: ReportLogo;
   awayTeam: ReportTeam;
   homeTeam: ReportTeam;
   clock: ReportClock;
   /** Games played as a named event (a season opener abroad, say) */
   specialEvent?: { name: LocalizedText };
}

interface ReportTeam {
   id: number;
   commonName: LocalizedText;
   /** Localized, unlike other api-web team objects */
   abbrev: LocalizedText;
   placeName: LocalizedText;
   placeNameWithPreposition: LocalizedText;
   logo: ReportLogo;
   score: number;
   /** The team's record after the game, e.g. `19-15-1` */
   record: string;
   /** The team's game number in the season */
   gameNumber: number;
   /** The team's home or away game number in the season */
   splitGameNumber: number;
}

interface ReportLogo {
   light: string;
   dark: string;
}

interface ReportClock {
   timeRemaining: string;
   secondsRemaining: number;
   running: boolean;
   inIntermission: boolean;
}

interface ReportPeriodDescriptor {
   number: number;
   periodType: PeriodType;
   maxRegulationPeriods: number;
}

/** One player's part of a time-on-ice report */
export interface TimeOnIcePlayer {
   player: {
      id: number;
      sweaterNumber: number;
      /** Initial and last name, e.g. `B. Dillon` */
      name: LocalizedText;
      firstName: LocalizedText;
      lastName: LocalizedText;
      positionCode: PositionCode;
   };
   shifts: PlayerShift[];
   periodSummary: {
      byPeriod: PeriodTimeOnIce[];
      totals: TimeOnIceSummary;
   };
}

/** A clock reading, in seconds */
interface ShiftClock {
   timeInPeriod: number;
   timeRemaining: number;
}

/** One shift of one player */
export interface PlayerShift {
   shiftNumber: number;
   periodDescriptor: ReportPeriodDescriptor;
   start: ShiftClock;
   end: ShiftClock;
   /** Seconds */
   duration: number;
   /**
    * Events during the shift, as the HTML report marks them: `G` a goal,
    * `P` a penalty
    */
   events: ShiftEvent[];
}

/**
 * `G` a goal, `P` a penalty. Open, so a code the NHL adds still type-checks
 * while the known ones autocomplete.
 */
export type ShiftEvent = 'G' | 'P' | (string & {});

/** Shifts and time on ice, for a period or the whole game. Times are in seconds */
export interface TimeOnIceSummary {
   numberOfShifts: number;
   averageShift: number;
   timeOnIce: {
      evenStrength: number;
      powerPlay: number;
      shortHanded: number;
      total: number;
   };
}

/** A player's shifts and time on ice in one period */
export interface PeriodTimeOnIce extends TimeOnIceSummary {
   periodDescriptor: ReportPeriodDescriptor;
}

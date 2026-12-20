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
   players: TOIShiftPlayer[];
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

export interface TOIShiftPlayer {
   player: {
      id: number;
      sweaterNumber: number;
      /** Initial and last name, e.g. `B. Dillon` */
      name: LocalizedText;
      firstName: LocalizedText;
      lastName: LocalizedText;
      positionCode: PositionCode;
   };
   shifts: TOIShift[];
   periodSummary: {
      byPeriod: (TOIShiftSummary & {
         periodDescriptor: ReportPeriodDescriptor;
      })[];
      totals: TOIShiftSummary;
   };
}

/** A clock reading, in seconds */
interface ShiftClock {
   timeInPeriod: number;
   timeRemaining: number;
}

export interface TOIShift {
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
   events: TOIShiftEvent[];
}

export type TOIShiftEvent = 'G' | 'P' | (string & {});

/** Times are in seconds */
interface TOIShiftSummary {
   numberOfShifts: number;
   /** Seconds */
   averageShift: number;
   timeOnIce: {
      evenStrength: number;
      powerPlay: number;
      shortHanded: number;
      total: number;
   };
}

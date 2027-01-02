import type {
   GameClock,
   GameState,
   LocalizedText,
   PeriodDescriptor,
   PositionCode,
   ThemedLogos,
   UTCOffset,
} from './common.ts';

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
   periodDescriptor: PeriodDescriptor;
   attendance: number;
   startTimeUTC: string;
   /**
    * When the game started. Missing before 2019-20.
    *
    * **Wrong for venues outside the Eastern time zone** since 2020-21, and in
    * some 2019-20 games: the venue's local time was converted as if it were
    * Eastern. A game in Vancouver is three hours early, one in Europe about
    * six hours late. To correct it, add `easternUTCOffset` minus
    * `venueUTCOffset`, but not for 2019-20, when most games are right. The
    * first `period-start` event in `gc.game.wsc.playByPlay` has the right time
    * (its `utc` is UTC, but has no `Z`).
    */
   puckDropTimeUTC?: string;
   /**
    * When the game ended. Missing before 2019-20, and wrong in the same games
    * and by the same amount as `puckDropTimeUTC`.
    */
   endTimeUTC?: string;
   generatedTimeUTC: string;
   easternUTCOffset: UTCOffset;
   venueUTCOffset: UTCOffset;
   venueTimezone: string;
   gameState: GameState;
   nhlLogo: ThemedLogos;
   awayTeam: ReportTeam;
   homeTeam: ReportTeam;
   clock: GameClock;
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
   logo: ThemedLogos;
   score: number;
   /** The team's record after the game, e.g. `19-15-1` */
   record: string;
   /** The team's game number in the season */
   gameNumber: number;
   /** The team's home or away game number in the season */
   splitGameNumber: number;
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
   /**
    * Shifts and time on ice by period and for the game. **A goalie's
    * `timeOnIce` is doubled** from 2010-11 to the end of March 2019, and wrong
    * in a few 2009-10 games. For the right total, add up the `duration` of
    * their `shifts`.
    */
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
   periodDescriptor: PeriodDescriptor;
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
   periodDescriptor: PeriodDescriptor;
}

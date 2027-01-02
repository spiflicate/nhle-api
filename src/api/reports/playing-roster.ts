/**
 * The HTML playing roster report (RO): each team's dressed players with
 * sweater number, position, the starting lineup and captain/alternate
 * markers, plus the scratches, head coaches and officials.
 *
 * Read from 2007-08 on. The 2006-07 report uses other markup (no tables
 * this parser recognises) and gives a ParseError; no earlier report is
 * published. Dressed players are joined to NHL player IDs with the game's
 * JSON roster, as `reports.shifts` and `reports.playByPlay` do; an unmapped
 * or ambiguous number is a ParseError, never a guess.
 *
 * The JSON feeds already carry the scratches, coaches and officials
 * (right-rail `gameInfo`) and the dressed players (play-by-play
 * `rosterSpots`). What only this report has: the captain and alternate
 * markers, and sweater numbers and positions for the scratches (the
 * right-rail lists them by name and ID only). The starting lineup can be
 * worked out from the first shifts since 2009-10.
 */
import type { APIResult } from '#/client/types.ts';
import { ParseError } from '#/errors/index.ts';
import type { PositionCode } from '#/types/index.ts';
import {
   attribute,
   cells,
   descendants,
   nodeText,
   type ReportNode,
   readReport,
   rows,
} from './html.ts';
import {
   checkGameNumber,
   checkRoster,
   isPosition,
   playerIdFor,
   sweaterNumber,
} from './parser.ts';
import type { ShiftRoster } from './shifts.ts';
import {
   consistent,
   type ReportWarnings,
   runCheckedParser,
} from './warnings.ts';

/** `C` captain or `A` alternate captain, as printed after the name. */
export type RosterCaptaincy = 'C' | 'A';

/** A player who dressed for the game. */
export interface RosterPlayer {
   /** Mapped from the game's JSON roster by team and sweater number. */
   playerId: number;
   sweaterNumber: number;
   /** As printed in the report. */
   position: PositionCode;
   /**
    * As printed, in capitals, without the captain marker. Legal first names,
    * so it can differ from the JSON's (`MICHAEL RUPP`, JSON `Mike Rupp`).
    */
   name: string;
   /** In the starting lineup (printed in bold). */
   starter: boolean;
   /**
    * Captain or alternate captain, from the marker after the name; null for
    * everyone else.
    */
   captaincy: RosterCaptaincy | null;
}

/**
 * A healthy or injured scratch. The JSON feeds list scratches by ID and
 * name only, and scratches aren't in the JSON roster, so there is no
 * `playerId` here: matching by name would be a guess.
 */
export interface RosterScratch {
   sweaterNumber: number;
   position: PositionCode;
   /** As printed, in capitals. */
   name: string;
}

/**
 * A referee or linesperson. The JSON right-rail has the same people, but
 * not always all of them (playoff reports can print a third referee or
 * linesperson the JSON lacks), and its sweater numbers can differ.
 */
export interface RosterOfficial {
   sweaterNumber: number;
   /** As printed, e.g. `Morgan MacPhee`. */
   name: string;
}

export interface RosterTeam {
   id: number;
   /** As printed in the team heading, e.g. `EDMONTON OILERS`. */
   name: string;
   /** Dressed players in report order: skaters by number, then goalies. */
   players: RosterPlayer[];
   scratches: RosterScratch[];
   /**
    * As printed. Normally one name; a few reports print two (a head coach
    * and a co-coach). The JSON right-rail has a single `headCoach`.
    */
   headCoaches: string[];
}

/** `warnings` lists the players whose captain marker and style disagree. */
export interface PlayingRosterReport extends ReportWarnings {
   gameId: number;
   source: 'html';
   awayTeam: RosterTeam;
   homeTeam: RosterTeam;
   officials: {
      referees: RosterOfficial[];
      linespeople: RosterOfficial[];
      standbyReferees: RosterOfficial[];
      standbyLinespeople: RosterOfficial[];
   };
}

function isRosterTable(table: ReportNode): boolean {
   const header = rows(table)[0];
   return (
      header?.length === 3 &&
      header[0] === '#' &&
      header[1] === 'Pos' &&
      /^(?:Nom\/)?Name$/.test(header[2] ?? '')
   );
}

interface PrintedPlayer {
   sweaterNumber: number;
   position: PositionCode;
   name: string;
   starter: boolean;
   captaincy: RosterCaptaincy | null;
}

/** `bold` marks the starting lineup, `italic` the captain and alternates. */
function styles(row: ReportNode): { bold: boolean; italic: boolean } {
   const classes = new Set<string>();
   for (const cell of cells(row)) {
      const parts = (attribute(cell, 'class') ?? '')
         .split('+')
         .map((part) => part.trim())
         .filter(Boolean);
      for (const part of parts) {
         if (part !== 'bold' && part !== 'italic') {
            throw new ParseError(`Unknown roster style ${part}`);
         }
      }
      classes.add([...parts].sort().join(' '));
   }
   if (classes.size !== 1)
      throw new ParseError('Inconsistent roster row styles');
   const [only = ''] = classes;
   return { bold: only.includes('bold'), italic: only.includes('italic') };
}

function printedPlayers(table: ReportNode): PrintedPlayer[] {
   return table.children
      .filter(
         (child): child is ReportNode =>
            typeof child !== 'string' && child.tag === 'tr',
      )
      .slice(1)
      .map((row) => {
         const columns = cells(row).map(nodeText);
         if (columns.length !== 3) {
            throw new ParseError(
               `Roster row has ${columns.length} cells, expected 3`,
            );
         }
         const [number = '', position = '', printed = ''] = columns;
         if (!isPosition(position))
            throw new ParseError(`Invalid roster position ${position}`);
         const sweater = sweaterNumber(number, 'the roster');
         const match = /^(.+?)(?: \(([CA])\))?$/.exec(printed);
         const name = match?.[1];
         if (!name) {
            throw new ParseError(`Invalid roster name: ${printed}`);
         }
         const captaincy = (match?.[2] ?? null) as RosterCaptaincy | null;
         const { bold, italic } = styles(row);
         consistent(
            italic === (captaincy !== null),
            `Captain marker and style disagree for ${name}`,
         );
         return {
            sweaterNumber: sweater,
            position,
            name,
            starter: bold,
            captaincy,
         };
      });
}

function officials(text: string[]): RosterOfficial[] {
   return text.map((printed) => {
      const match = /^#(\d{1,2}) (\S.*)$/.exec(printed);
      if (!match) throw new ParseError(`Invalid official: ${printed}`);
      return { sweaterNumber: Number(match[1]), name: match[2] ?? '' };
   });
}

/** Headings are bilingual in some Canadian games, e.g. `Arbitre/Referee`. */
function heading(text: string): string {
   return text.replace(/:$/, '').replace(/^[^/]+\//, '');
}

function readOfficials(root: ReportNode): PlayingRosterReport['officials'] {
   const tables = descendants(root, 'table').filter(
      (table) =>
         heading(rows(table)[0]?.[0] ?? '') === 'Referee' ||
         heading(rows(table)[0]?.[1] ?? '') === 'Referee',
   );
   const [table, ...others] = tables;
   if (!table || others.length)
      throw new ParseError('Unsupported Playing Roster format (officials)');
   const officialRows = table.children
      .filter(
         (child): child is ReportNode =>
            typeof child !== 'string' && child.tag === 'tr',
      )
      .map(cells);
   const list = (cell: ReportNode | undefined): RosterOfficial[] => {
      if (!cell) throw new ParseError('Missing officials cell');
      return officials(
         descendants(cell, 'td').map(nodeText).filter(Boolean),
      );
   };
   const unsupported = new ParseError(
      'Unsupported Playing Roster format (officials)',
   );
   const [first, second, third, fourth] = officialRows;
   if (officialRows.length === 4 && first?.length === 2) {
      // Headings in one row, the names under them in the next
      if (
         heading(nodeText(first[0] as ReportNode)) !== 'Referee' ||
         !/^Lines(person|man)$/.test(
            heading(nodeText(first[1] as ReportNode)),
         ) ||
         third?.length !== 2 ||
         third.some((cell) => heading(nodeText(cell)) !== 'Standby')
      )
         throw unsupported;
      return {
         referees: list(second?.[0]),
         linespeople: list(second?.[1]),
         standbyReferees: list(fourth?.[0]),
         standbyLinespeople: list(fourth?.[1]),
      };
   }
   if (officialRows.length === 2 && first?.length === 4) {
      // Each heading beside its names (2007-08 to 2010-11)
      if (
         heading(nodeText(first[0] as ReportNode)) !== 'Referee' ||
         !/^Lines(person|man)$/.test(
            heading(nodeText(first[2] as ReportNode)),
         ) ||
         second?.length !== 4 ||
         heading(nodeText(second[0] as ReportNode)) !== 'Standby' ||
         heading(nodeText(second[2] as ReportNode)) !== 'Standby'
      )
         throw unsupported;
      return {
         referees: list(first[1]),
         linespeople: list(first[3]),
         standbyReferees: list(second[1]),
         standbyLinespeople: list(second[3]),
      };
   }
   throw unsupported;
}

function team(
   id: number,
   name: string,
   dressed: ReportNode,
   scratched: ReportNode | undefined,
   coach: ReportNode,
   roster: ShiftRoster,
): RosterTeam {
   const players = printedPlayers(dressed).map((player) => ({
      playerId: playerIdFor(roster, id, player.sweaterNumber),
      ...player,
   }));
   if (!players.length)
      throw new ParseError(`No dressed players for ${name}`);
   if (new Set(players.map((p) => p.playerId)).size !== players.length) {
      throw new ParseError(`Duplicate sweater number for ${name}`);
   }
   const coaches = descendants(coach, 'td').map(nodeText).filter(Boolean);
   if (!coaches.length || coaches.length > 2)
      throw new ParseError(`Expected one or two head coaches for ${name}`);
   return {
      id,
      name,
      players,
      scratches: (scratched ? printedPlayers(scratched) : []).map(
         ({ sweaterNumber, position, name: scratch }) => ({
            sweaterNumber,
            position,
            name: scratch,
         }),
      ),
      headCoaches: coaches,
   };
}

export function parsePlayingRoster(
   gameId: number,
   html: string,
   roster: ShiftRoster,
): APIResult<PlayingRosterReport> {
   return runCheckedParser('Playing Roster', () => {
      checkRoster(roster, gameId);
      const root = readReport(html, 'Playing Roster');
      if (!/<title>\s*Playing Roster\s*<\/title>/i.test(html))
         throw new ParseError('Unsupported Playing Roster format (title)');

      checkGameNumber(root, gameId, 'Playing Roster');

      const names = descendants(root, 'td')
         .filter((cell) =>
            /\bteamHeading\b/.test(attribute(cell, 'class') ?? ''),
         )
         .map(nodeText);
      const [awayName, homeName, ...extraNames] = names;
      if (!awayName || !homeName || extraNames.length)
         throw new ParseError('Unsupported Playing Roster format (teams)');

      const scratchRow = descendants(root, 'tr').find(
         (row) => attribute(row, 'id') === 'Scratches',
      );
      const coachRow = descendants(root, 'tr').find(
         (row) => attribute(row, 'id') === 'HeadCoaches',
      );
      if (!scratchRow || !coachRow)
         throw new ParseError(
            'Unsupported Playing Roster format (sections)',
         );
      // A team without scratches has a placeholder cell with no table
      const scratchCells = cells(scratchRow);
      const scratchTables = scratchCells.map((cell) => {
         const found = descendants(cell, 'table').filter(isRosterTable);
         if (found.length > 1 || (!found.length && nodeText(cell)))
            throw new ParseError('Unreadable scratches cell');
         return found[0];
      });
      const dressedTables = descendants(root, 'table').filter(
         (table) => isRosterTable(table) && !scratchTables.includes(table),
      );
      const coachCells = cells(coachRow);
      const [awayDressed, homeDressed] = dressedTables;
      const [awayScratched, homeScratched] = scratchTables;
      const [awayCoach, homeCoach] = coachCells;
      if (
         dressedTables.length !== 2 ||
         scratchTables.length !== 2 ||
         coachCells.length !== 2 ||
         !awayDressed ||
         !homeDressed ||
         !awayCoach ||
         !homeCoach
      ) {
         throw new ParseError('Unsupported Playing Roster format (tables)');
      }
      return {
         gameId,
         source: 'html' as const,
         awayTeam: team(
            roster.awayTeam.id,
            awayName,
            awayDressed,
            awayScratched,
            awayCoach,
            roster,
         ),
         homeTeam: team(
            roster.homeTeam.id,
            homeName,
            homeDressed,
            homeScratched,
            homeCoach,
            roster,
         ),
         officials: readOfficials(root),
      };
   });
}

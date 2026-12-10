/**
 * The HTML faceoff comparison report (FC): for each player who took a
 * faceoff, how he did against each opposing player, by zone.
 *
 * Read from 2007-08 on. The 2005-06 and 2006-07 reports use other markup
 * and give a ParseError. Sweater numbers are joined to NHL player IDs with the game's
 * JSON roster, as `reports.shifts` does; an unmapped or ambiguous number
 * is a ParseError, never a guess.
 *
 * The report prints each pairing from both players' side. Both are read
 * and checked against each other (a player's offensive-zone faceoff is
 * the opponent's defensive-zone one), and every player's pairings must
 * add up to the player's own line. A mismatch is listed in `warnings`,
 * with the figures as printed. Before 2009-10 the JSON play-by-play has no
 * faceoffs to cross-check against.
 */
import type { APIResult } from '#/client/types.ts';
import { ParseError } from '#/errors/index.ts';
import type { PositionCode } from '#/types/index.ts';
import type { FaceoffRecord, FaceoffZones } from './faceoff-summary.ts';
import {
   attribute,
   cells,
   descendants,
   nodeText,
   type ReportNode,
   readReport,
} from './html.ts';
import type { ShiftRoster } from './shifts.ts';
import { collectWarnings, inconsistent } from './warnings.ts';

/** A player as the report lists him. */
export interface FaceoffComparisonPlayer {
   playerId: number;
   sweaterNumber: number;
   /** As printed in the report. */
   position: PositionCode;
   /** As printed, e.g. `DICKINSON, JASON` (the report's spelling, upper case). */
   name: string;
}

/** A player's faceoffs against all opponents. */
export interface FaceoffPlayerLine {
   player: FaceoffComparisonPlayer;
   zones: FaceoffZones;
}

/** One player's faceoffs against one opposing player. */
export interface FaceoffPairing {
   player: FaceoffComparisonPlayer;
   opponent: FaceoffComparisonPlayer;
   zones: FaceoffZones;
}

export interface FaceoffComparisonTeam {
   id: number;
   /** As printed, e.g. `EDMONTON OILERS`. */
   name: string;
   /** Every player who took a faceoff, in report order. */
   players: FaceoffPlayerLine[];
   /**
    * Every player against every opponent he faced, in report order. Each
    * pairing also appears, mirrored, in the other team's list.
    */
   pairings: FaceoffPairing[];
}

export interface FaceoffComparisonReport {
   gameId: number;
   source: 'html';
   awayTeam: FaceoffComparisonTeam;
   homeTeam: FaceoffComparisonTeam;
   /**
    * Figures the report prints that contradict each other (a total that
    * isn't the sum of its rows, a percentage that doesn't match its
    * counts), one message each. The data is as printed; empty when the
    * report is consistent.
    */
   warnings: string[];
}

const POSITIONS: readonly string[] = ['C', 'L', 'R', 'D', 'G'];

function positive(value: unknown): value is number {
   return (
      typeof value === 'number' && Number.isSafeInteger(value) && value > 0
   );
}

/** `3-5 / 60%`, or blank for none. */
function count(text: string, where: string): FaceoffRecord {
   if (text === '') return { won: 0, lost: 0, total: 0 };
   const match = /^(\d+)-(\d+) \/ (\d+)%$/.exec(text);
   if (!match)
      throw new ParseError(`Invalid faceoff count "${text}" ${where}`);
   const won = Number(match[1]);
   const total = Number(match[2]);
   if (
      !Number.isSafeInteger(total) ||
      total < 1 ||
      won > total ||
      Number(match[3]) !== Math.round((won / total) * 100)
   ) {
      inconsistent(`Inconsistent faceoff count "${text}" ${where}`);
   }
   return { won, lost: total - won, total };
}

function add(a: FaceoffRecord, b: FaceoffRecord): FaceoffRecord {
   return {
      won: a.won + b.won,
      lost: a.lost + b.lost,
      total: a.total + b.total,
   };
}

function same(a: FaceoffRecord, b: FaceoffRecord): boolean {
   return a.won === b.won && a.lost === b.lost && a.total === b.total;
}

/** The four count cells: Off., Def., Neu., TOT. */
function zones(columns: ReportNode[], where: string): FaceoffZones {
   if (columns.length !== 4)
      throw new ParseError(`Unreadable faceoff cells ${where}`);
   const [offensive, defensive, neutral, total] = columns.map((cell, i) =>
      count(nodeText(cell), `${where} (column ${i + 1})`),
   );
   if (!offensive || !defensive || !neutral || !total)
      throw new ParseError(`Unreadable faceoff cells ${where}`);
   const sum = add(add(offensive, defensive), neutral);
   if (!same(sum, total))
      inconsistent(`Zone counts don't add up to TOT ${where}`);
   return { offensive, defensive, neutral, total };
}

function sumZones(list: FaceoffZones[]): FaceoffZones {
   const empty = (): FaceoffRecord => ({ won: 0, lost: 0, total: 0 });
   const out: FaceoffZones = {
      offensive: empty(),
      defensive: empty(),
      neutral: empty(),
      total: empty(),
   };
   for (const z of list) {
      out.offensive = add(out.offensive, z.offensive);
      out.defensive = add(out.defensive, z.defensive);
      out.neutral = add(out.neutral, z.neutral);
      out.total = add(out.total, z.total);
   }
   return out;
}

function sameZones(a: FaceoffZones, b: FaceoffZones): boolean {
   return (
      same(a.offensive, b.offensive) &&
      same(a.defensive, b.defensive) &&
      same(a.neutral, b.neutral) &&
      same(a.total, b.total)
   );
}

/** The same faceoffs seen from the opponent: won and lost swap, zones mirror. */
function mirror(z: FaceoffZones): FaceoffZones {
   const flip = (c: FaceoffRecord): FaceoffRecord => ({
      won: c.lost,
      lost: c.won,
      total: c.total,
   });
   return {
      offensive: flip(z.defensive),
      defensive: flip(z.offensive),
      neutral: flip(z.neutral),
      total: flip(z.total),
   };
}

interface PrintedPlayer {
   sweaterNumber: number;
   position: PositionCode;
   name: string;
}

interface PrintedTeam {
   name: string;
   players: { player: PrintedPlayer; zones: FaceoffZones }[];
   pairings: {
      player: PrintedPlayer;
      opponent: PrintedPlayer;
      zones: FaceoffZones;
   }[];
}

function printedPlayer(
   number: string,
   position: string,
   name: string,
   where: string,
): PrintedPlayer {
   if (!/^\d{1,2}$/.test(number) || !POSITIONS.includes(position) || !name)
      throw new ParseError(
         `Invalid player "${number} ${position} ${name}" ${where}`,
      );
   return {
      sweaterNumber: Number(number),
      position: position as PositionCode,
      name,
   };
}

/** A team's table: heading row, column row, then player, `vs.` and spacer rows. */
function readTeam(table: ReportNode, label: string): PrintedTeam {
   const body = table.children.filter(
      (child): child is ReportNode =>
         typeof child !== 'string' && child.tag === 'tr',
   );
   const heading = body[0] ? cells(body[0]).map(nodeText) : [];
   const columns = body[1] ? cells(body[1]).map(nodeText) : [];
   if (
      heading.length !== 3 ||
      !heading[0] ||
      heading[1] !== 'Zone' ||
      columns.join('|') !== '#|Pos|Player|Off.|Def.|Neu.|TOT'
   ) {
      throw new ParseError(`Unsupported faceoff table headings (${label})`);
   }
   const team: PrintedTeam = {
      name: heading[0],
      players: [],
      pairings: [],
   };
   let current: PrintedPlayer | undefined;
   let seen: PrintedPlayer[] = [];
   const close = () => {
      const last = team.players[team.players.length - 1];
      if (!current || !last) return;
      const mine = team.pairings.filter((p) => p.player === current);
      if (!sameZones(sumZones(mine.map((p) => p.zones)), last.zones)) {
         inconsistent(
            `Pairings don't add up to the player's total (${label} #${current.sweaterNumber})`,
         );
      }
   };
   for (const row of body.slice(2)) {
      const columnsOfRow = cells(row);
      const first = columnsOfRow[0];
      const where = `(${label} row)`;
      if (columnsOfRow.length === 1 && first && nodeText(first) === '')
         continue; // spacer
      if (
         columnsOfRow.length === 7 &&
         /\bplayerHeading\b/.test(attribute(first ?? row, 'class') ?? '')
      ) {
         close();
         const [num, pos, name] = columnsOfRow.slice(0, 3).map(nodeText);
         const player = printedPlayer(
            num ?? '',
            pos ?? '',
            name ?? '',
            where,
         );
         if (
            team.players.some(
               (p) => p.player.sweaterNumber === player.sweaterNumber,
            )
         )
            throw new ParseError(
               `Sweater ${player.sweaterNumber} listed twice (${label})`,
            );
         current = player;
         seen = [];
         team.players.push({
            player,
            zones: zones(
               columnsOfRow.slice(3),
               `for #${player.sweaterNumber} (${label})`,
            ),
         });
         continue;
      }
      if (columnsOfRow.length === 6 && current) {
         const [blank, versus] = columnsOfRow.slice(0, 2).map(nodeText);
         const match = /^vs\. (\d{1,2}) (\S+) (\S.*)$/.exec(versus ?? '');
         if (blank !== '' || !match)
            throw new ParseError(`Unreadable faceoff row ${where}`);
         const opponent = printedPlayer(
            match[1] ?? '',
            match[2] ?? '',
            match[3] ?? '',
            where,
         );
         if (seen.some((s) => s.sweaterNumber === opponent.sweaterNumber))
            throw new ParseError(
               `Opponent ${opponent.sweaterNumber} listed twice for #${current.sweaterNumber} (${label})`,
            );
         seen.push(opponent);
         team.pairings.push({
            player: current,
            opponent,
            zones: zones(
               columnsOfRow.slice(2),
               `for #${current.sweaterNumber} vs #${opponent.sweaterNumber} (${label})`,
            ),
         });
         continue;
      }
      throw new ParseError(`Unreadable faceoff row ${where}`);
   }
   close();
   if (!team.players.length)
      throw new ParseError(`Faceoff table has no players (${label})`);
   return team;
}

function mapPlayer(
   printed: PrintedPlayer,
   teamId: number,
   roster: ShiftRoster,
): FaceoffComparisonPlayer {
   const ids = new Set(
      roster.rosterSpots
         .filter(
            (spot) =>
               spot.teamId === teamId &&
               spot.sweaterNumber === printed.sweaterNumber,
         )
         .map((spot) => spot.playerId),
   );
   const [playerId] = ids;
   if (ids.size !== 1 || !positive(playerId)) {
      throw new ParseError(
         `Unmapped or ambiguous sweater ${printed.sweaterNumber} for team ${teamId}`,
      );
   }
   return { playerId, ...printed };
}

function samePlayer(a: PrintedPlayer, b: PrintedPlayer): boolean {
   return (
      a.sweaterNumber === b.sweaterNumber &&
      a.position === b.position &&
      a.name === b.name
   );
}

/** Checks that both sides of every pairing agree, and that opponents are listed players. */
function crossCheck(away: PrintedTeam, home: PrintedTeam): void {
   for (const [mine, theirs] of [
      [away, home],
      [home, away],
   ] as const) {
      for (const pairing of mine.pairings) {
         const opponentLine = theirs.players.find(
            (p) =>
               p.player.sweaterNumber === pairing.opponent.sweaterNumber,
         );
         if (
            !opponentLine ||
            !samePlayer(opponentLine.player, pairing.opponent)
         )
            throw new ParseError(
               `Opponent #${pairing.opponent.sweaterNumber} of #${pairing.player.sweaterNumber} isn't listed on the other team`,
            );
         const back = theirs.pairings.find(
            (p) =>
               p.player.sweaterNumber === pairing.opponent.sweaterNumber &&
               p.opponent.sweaterNumber === pairing.player.sweaterNumber,
         );
         if (!back)
            throw new ParseError(
               `Pairing #${pairing.player.sweaterNumber} vs #${pairing.opponent.sweaterNumber} is missing from the other side`,
            );
         if (!sameZones(back.zones, mirror(pairing.zones)))
            inconsistent(
               `Pairing #${pairing.player.sweaterNumber} vs #${pairing.opponent.sweaterNumber} differs between the two sides`,
            );
      }
   }
}

function build(
   printed: PrintedTeam,
   teamId: number,
   roster: ShiftRoster,
): FaceoffComparisonTeam {
   const players = new Map<PrintedPlayer, FaceoffComparisonPlayer>();
   const player = (
      p: PrintedPlayer,
      id: number,
   ): FaceoffComparisonPlayer => {
      const known = players.get(p);
      if (known) return known;
      const mapped = mapPlayer(p, id, roster);
      players.set(p, mapped);
      return mapped;
   };
   return {
      id: teamId,
      name: printed.name,
      players: printed.players.map((line) => ({
         player: player(line.player, teamId),
         zones: line.zones,
      })),
      pairings: printed.pairings.map((pairing) => ({
         player: player(pairing.player, teamId),
         opponent: mapPlayer(
            pairing.opponent,
            teamId === roster.awayTeam.id
               ? roster.homeTeam.id
               : roster.awayTeam.id,
            roster,
         ),
         zones: pairing.zones,
      })),
   };
}

function readFaceoffComparison(
   gameId: number,
   html: string,
   roster: ShiftRoster,
): APIResult<Omit<FaceoffComparisonReport, 'warnings'>> {
   try {
      if (
         roster.id !== gameId ||
         !positive(roster.homeTeam?.id) ||
         !positive(roster.awayTeam?.id) ||
         roster.homeTeam.id === roster.awayTeam.id ||
         !Array.isArray(roster.rosterSpots)
      ) {
         throw new ParseError('Invalid game-specific roster');
      }
      const root = readReport(html, 'faceoff comparison');
      if (
         !nodeText(root).includes(
            'Faceoffs Won - Faceoffs Total / Percentage',
         )
      )
         throw new ParseError(
            'Unsupported faceoff comparison report format',
         );
      const tables = descendants(root, 'table');
      const info = tables.find((t) => attribute(t, 'id') === 'GameInfo');
      const printedGame = /\bGame (\d{4})\b/.exec(
         info ? nodeText(info) : '',
      )?.[1];
      if (printedGame !== String(gameId % 10000).padStart(4, '0'))
         throw new ParseError(
            `Faceoff comparison report is for game ${printedGame}, not ${gameId}`,
         );
      const teamTables = tables.filter((table) => {
         const first = table.children.find(
            (child): child is ReportNode =>
               typeof child !== 'string' && child.tag === 'tr',
         );
         return (
            !!first &&
            cells(first).some((cell) =>
               /\bteamHeading\b/.test(attribute(cell, 'class') ?? ''),
            )
         );
      });
      const [awayTable, homeTable, ...extra] = teamTables;
      if (!awayTable || !homeTable || extra.length)
         throw new ParseError(
            'Unsupported faceoff comparison report format (expected two team tables)',
         );
      const away = readTeam(awayTable, 'away');
      const home = readTeam(homeTable, 'home');
      for (const [id, team] of [
         ['Visitor', away],
         ['Home', home],
      ] as const) {
         const header = tables.find((t) => attribute(t, 'id') === id);
         if (!header || !nodeText(header).includes(team.name))
            throw new ParseError(
               `Team ${team.name} doesn't match the report header`,
            );
      }
      crossCheck(away, home);
      return {
         success: true,
         data: {
            gameId,
            source: 'html',
            awayTeam: build(away, roster.awayTeam.id, roster),
            homeTeam: build(home, roster.homeTeam.id, roster),
         },
      };
   } catch (error) {
      if (error instanceof ParseError) return { success: false, error };
      return {
         success: false,
         error: new ParseError(
            'Unable to parse the faceoff comparison report',
            { cause: error },
         ),
      };
   }
}

export function parseFaceoffComparison(
   gameId: number,
   html: string,
   roster: ShiftRoster,
): APIResult<FaceoffComparisonReport> {
   const { value, warnings } = collectWarnings(() =>
      readFaceoffComparison(gameId, html, roster),
   );
   return value.success
      ? { success: true, data: { ...value.data, warnings } }
      : value;
}

/**
 * Issue #54: samples games per season, reads the printed TOT-row strength
 * cells of every player in the HTML shot summary, and compares them with
 * the sum of the period rows, the JSON play-by-play and the HTML
 * play-by-play (PL). Writes `records.json` to the cache directory.
 *
 *   bun scripts/investigate/issue-54/collect.ts [perSeason] [perSeasonPlayoffs]
 */
import { writeFile } from 'node:fs/promises';
import {
   descendants,
   type ReportNode,
   readReport,
   rows,
} from '#/api/reports/html.ts';
import { parsePlayByPlay } from '#/api/reports/play-by-play.ts';
import type { ShiftRoster } from '#/api/reports/shifts.ts';
import { reports } from '#/index.ts';
import {
   CACHE_DIR,
   type Cells,
   type Cnt,
   cached,
   eq,
   type GameRecord,
   jsonUrl,
   type PlayerRecord,
   rng,
   STRENGTHS,
   type Strength,
   zero,
   zeroCells,
} from './lib.ts';

const FIRST_SEASON = 2007;
const LAST_SEASON = 2026;
const REGULAR_GAMES: Record<number, number> = {
   2012: 720,
   2017: 1271,
   2018: 1271,
   2019: 1082,
   2020: 868,
   2021: 1312,
   2022: 1312,
   2023: 1312,
   2024: 1312,
   2025: 1312,
   2026: 400,
};
const PLAYOFF_SERIES: Record<number, number> = { 1: 8, 2: 4, 3: 2, 4: 1 };

interface JsonPlay {
   periodDescriptor: { number: number; periodType: string };
   situationCode?: string;
   typeDescKey: string;
   details?: {
      shootingPlayerId?: number;
      scoringPlayerId?: number;
      eventOwnerTeamId?: number;
   };
}
interface JsonGame {
   gameState: string;
   awayTeam: { id: number; abbrev: string };
   homeTeam: { id: number; abbrev: string };
   plays: JsonPlay[];
   rosterSpots: {
      teamId: number;
      playerId: number;
      sweaterNumber: number;
      positionCode: string;
   }[];
}

function parseCell(text: string): Cnt {
   if (text === '') return zero();
   const m = /^(\d+)-(\d+)$/.exec(text);
   if (!m) throw new Error(`bad cell ${text}`);
   return { g: Number(m[1]), s: Number(m[2]) };
}
const add = (a: Cnt, b: Cnt): Cnt => ({ g: a.g + b.g, s: a.s + b.s });

interface RawPlayer {
   side: 'away' | 'home';
   number: number;
   name: string;
   periods: { label: string; cells: Cells; tot: Cnt }[];
   tot: Cells & { TOT: Cnt };
}
interface RawTeam {
   tot: Cells & { TOT: Cnt };
   periods: { label: string; cells: Cells; tot: Cnt }[];
}

function rowCells(row: string[]): {
   label: string;
   cells: Cells;
   tot: Cnt;
} {
   const [label = '', ev = '', pp = '', sh = '', tot = ''] = row;
   return {
      label,
      cells: {
         EV: parseCell(ev),
         PP: parseCell(pp),
         SH: parseCell(sh),
      },
      tot: parseCell(tot),
   };
}

function readRawSummary(html: string): {
   teams: RawTeam[];
   players: RawPlayer[];
} {
   const root: ReportNode = readReport(html, 'Shot Summary');
   const tables = descendants(root, 'table')
      .filter((t) => !descendants(t, 'table').length)
      .map(rows);
   const names = tables.findIndex(
      (t) => t.length === 1 && t[0]?.length === 2 && t[0].every(Boolean),
   );
   if (names < 0) throw new Error('no team tables');
   const [awayStrength, , homeStrength, , ...rest] = tables.slice(
      names + 1,
   );
   if (!awayStrength || !homeStrength) throw new Error('no team summary');
   const team = (t: string[][]): RawTeam => {
      const body = t.slice(1).map(rowCells);
      const total = body.pop();
      if (total?.label !== 'TOT') throw new Error('no team TOT');
      return {
         tot: { ...total.cells, TOT: total.tot },
         periods: body,
      };
   };
   const teams = [team(awayStrength), team(homeStrength)];
   const players: RawPlayer[] = [];
   let list = -1;
   for (let i = 0; i < rest.length; ) {
      const table = rest[i];
      if (
         table?.length === 1 &&
         table[0]?.join('|') === 'Per|EV|PP|SH|TOT'
      ) {
         list += 1;
         i += 1;
         continue;
      }
      const data = rest[i + 1];
      if (!table || !data || list < 0) throw new Error('bad player table');
      const body = data.map(rowCells);
      const total = body.pop();
      if (total?.label !== 'TOT') throw new Error('no player TOT');
      players.push({
         side: list === 0 ? 'away' : 'home',
         number: Number(table[0]?.[0]),
         name: `${table[1]?.[0] ?? ''} ${table[2]?.[0] ?? ''}`.trim(),
         periods: body,
         tot: { ...total.cells, TOT: total.tot },
      });
      i += 2;
   }
   return { teams, players };
}

type PerPeriod = Record<string, Cells>;
function bump(
   map: Map<string, PerPeriod>,
   key: string,
   period: number,
   strength: Strength,
   goal: boolean,
): void {
   const per = map.get(key) ?? {};
   map.set(key, per);
   const existing = per[String(period)];
   const cells = existing ?? zeroCells();
   per[String(period)] = cells;
   cells[strength].s += 1;
   if (goal) cells[strength].g += 1;
}

/** Strength of the owner's skaters against the other side, from a situation code. */
function strengthOf(code: string, ownerIsAway: boolean): Strength {
   const away = Number(code[1]);
   const home = Number(code[2]);
   const own = ownerIsAway ? away : home;
   const opp = ownerIsAway ? home : away;
   return own === opp ? 'EV' : own > opp ? 'PP' : 'SH';
}

function jsonStrengths(
   json: JsonGame,
   gameType: number,
): Map<string, PerPeriod> | null {
   const plays = json.plays.filter(
      (p) => p.typeDescKey === 'shot-on-goal' || p.typeDescKey === 'goal',
   );
   if (!json.plays.some((p) => p.situationCode)) return null;
   const out = new Map<string, PerPeriod>();
   for (const p of plays) {
      const period = p.periodDescriptor.number;
      if (p.periodDescriptor.periodType === 'SO') continue;
      if (gameType === 2 && period >= 5) continue;
      const goal = p.typeDescKey === 'goal';
      const id = goal
         ? p.details?.scoringPlayerId
         : p.details?.shootingPlayerId;
      const spot = json.rosterSpots.find((r) => r.playerId === id);
      if (!spot || !p.situationCode) continue;
      const away = spot.teamId === json.awayTeam.id;
      bump(
         out,
         `${away ? 'away' : 'home'}:${spot.sweaterNumber}`,
         period,
         strengthOf(
            p.situationCode,
            p.details?.eventOwnerTeamId === json.awayTeam.id,
         ),
         goal,
      );
   }
   return out;
}

function plStrengths(
   gameId: number,
   html: string,
   json: JsonGame,
   gameType: number,
): Map<string, PerPeriod> | null {
   const roster: ShiftRoster = {
      id: gameId,
      homeTeam: { id: json.homeTeam.id },
      awayTeam: { id: json.awayTeam.id },
      rosterSpots: json.rosterSpots,
   };
   const res = parsePlayByPlay(gameId, html, roster);
   if (!res.success) return null;
   const pl = res.data;
   const norm = (s: string): string => s.replace(/\./g, '');
   const out = new Map<string, PerPeriod>();
   for (const e of pl.events) {
      if ((e.type !== 'SHOT' && e.type !== 'GOAL') || !e.strength) continue;
      if (gameType === 2 && e.period >= 5) continue;
      // 2007-08 prints shots as `ONGOAL - 89 COMRIE`, without the `#`.
      const num = /(?:#|ONGOAL - )(\d+)/.exec(e.description)?.[1];
      if (!num) continue;
      const n = Number(num);
      const prefix = e.description.split(/\s/)[0] ?? '';
      const inAway = e.onIce.away.some((p) => p.sweaterNumber === n);
      const inHome = e.onIce.home.some((p) => p.sweaterNumber === n);
      let side: 'away' | 'home';
      if (inAway !== inHome) side = inAway ? 'away' : 'home';
      else
         side =
            prefix === json.awayTeam.abbrev ||
            norm(prefix) === norm(pl.awayTeam.abbrev)
               ? 'away'
               : 'home';
      bump(out, `${side}:${n}`, e.period, e.strength, e.type === 'GOAL');
   }
   return out;
}

async function analyse(
   gameId: number,
   season: number,
   gameType: 2 | 3,
   json: JsonGame,
   ss: string,
   plHtml: string,
): Promise<GameRecord> {
   const raw = readRawSummary(ss);
   const jsonMap = jsonStrengths(json, gameType);
   const plMap = plStrengths(gameId, plHtml, json, gameType);
   const rec: GameRecord = {
      gameId,
      season,
      gameType,
      ok: true,
      hasJsonSituations: jsonMap !== null,
      hasPl: plMap !== null,
      teamTotMismatch: false,
      teamVsPlayerTot: [],
      players: [],
   };
   raw.teams.forEach((team, i) => {
      for (const key of STRENGTHS) {
         const sum = team.periods.reduce(
            (a, p) => add(a, p.cells[key]),
            zero(),
         );
         if (!eq(sum, team.tot[key])) rec.teamTotMismatch = true;
      }
      const side = i === 0 ? 'away' : 'home';
      const mine = raw.players.filter((p) => p.side === side);
      for (const key of STRENGTHS) {
         const printed = mine.reduce((a, p) => add(a, p.tot[key]), zero());
         const derived = mine.reduce(
            (a, p) =>
               add(
                  a,
                  p.periods.reduce((b, r) => add(b, r.cells[key]), zero()),
               ),
            zero(),
         );
         const t = team.tot[key];
         if (!eq(printed, t) || !eq(derived, t)) {
            rec.teamVsPlayerTot.push({
               side,
               cell: key,
               team: `${t.g}-${t.s}`,
               players: `${printed.g}-${printed.s}`,
               periodsSum: `${derived.g}-${derived.s}`,
            });
         }
      }
   });
   for (const p of raw.players) {
      const periodSum = { ...zeroCells(), TOT: zero() };
      for (const r of p.periods) {
         for (const k of STRENGTHS)
            periodSum[k] = add(periodSum[k], r.cells[k]);
         periodSum.TOT = add(periodSum.TOT, r.tot);
      }
      const badCells: PlayerRecord['badCells'] = [];
      for (const k of STRENGTHS)
         if (!eq(periodSum[k], p.tot[k])) badCells.push(k);
      if (!eq(periodSum.TOT, p.tot.TOT)) badCells.push('TOT');
      const inner = add(add(p.tot.EV, p.tot.PP), p.tot.SH);
      const teamId =
         p.side === 'away' ? json.awayTeam.id : json.homeTeam.id;
      const key = `${p.side}:${p.number}`;
      const labelled = (
         m: Map<string, PerPeriod> | null,
      ): PerPeriod | null => (m ? (m.get(key) ?? {}) : null);
      rec.players.push({
         gameId,
         season,
         gameType,
         side: p.side,
         sweater: p.number,
         name: p.name,
         position:
            json.rosterSpots.find(
               (r) => r.teamId === teamId && r.sweaterNumber === p.number,
            )?.positionCode ?? null,
         periods: p.periods,
         printedTot: p.tot,
         periodSum,
         badCells,
         totInternalMismatch: !eq(inner, p.tot.TOT),
         json: labelled(jsonMap),
         pl: labelled(plMap),
      });
   }
   return rec;
}

function ids(season: number, rand: () => number, kind: 2 | 3): number {
   if (kind === 2) {
      const max = REGULAR_GAMES[season] ?? 1230;
      return season * 1_000_000 + 20_000 + 1 + Math.floor(rand() * max);
   }
   const round = 1 + Math.floor(rand() * 4);
   const series = 1 + Math.floor(rand() * (PLAYOFF_SERIES[round] ?? 1));
   const game = 1 + Math.floor(rand() * 7);
   return season * 1_000_000 + 30_000 + round * 100 + series * 10 + game;
}

/** Reads and analyses one game; null when a report is missing or the game isn't over. */
async function processGame(
   gameId: number,
   season: number,
   kind: 2 | 3,
): Promise<GameRecord | null> {
   const ssHtml = await cached(
      `ss/${gameId}.htm`,
      reports.url(gameId, 'SS'),
   );
   if (!ssHtml) return null;
   const jsonText = await cached(`json/${gameId}.json`, jsonUrl(gameId));
   if (!jsonText) return null;
   const json = JSON.parse(jsonText) as JsonGame;
   if (json.gameState !== 'OFF' && json.gameState !== 'FINAL') return null;
   const plHtml = await cached(
      `pl/${gameId}.htm`,
      reports.url(gameId, 'PL'),
   );
   if (!plHtml) return null;
   try {
      return await analyse(gameId, season, kind, json, ssHtml, plHtml);
   } catch (error) {
      return {
         gameId,
         season,
         gameType: kind,
         ok: false,
         error: error instanceof Error ? error.message : String(error),
         hasJsonSituations: false,
         hasPl: false,
         teamTotMismatch: false,
         teamVsPlayerTot: [],
         players: [],
      };
   }
}

/** `scan <season> <from> <to> <step>`: regular-season games in a fixed pattern, to `scan-<season>-<from>-<to>-<step>.json`. */
async function scan(args: string[]): Promise<void> {
   const [season = 0, from = 1, to = 1, step = 1] = args.map(Number);
   const out: GameRecord[] = [];
   for (let n = from; n <= to; n += step) {
      const rec = await processGame(
         season * 1_000_000 + 20_000 + n,
         season,
         2,
      );
      if (rec) out.push(rec);
   }
   await writeFile(
      `${CACHE_DIR}/scan-${season}-${from}-${to}-${step}.json`,
      JSON.stringify(out),
   );
   console.log(`scan ${season}: ${out.length} games`);
}

async function main(): Promise<void> {
   if (process.argv[2] === 'scan') return scan(process.argv.slice(3));
   const perSeason = Number(process.argv[2] ?? 15);
   const perPlayoffs = Number(process.argv[3] ?? 4);
   const records: GameRecord[] = [];
   for (let season = FIRST_SEASON; season <= LAST_SEASON; season++) {
      const rand = rng(season * 7919 + 54);
      for (const [kind, target] of [
         [2, perSeason],
         [3, perPlayoffs],
      ] as const) {
         const seen = new Set<number>();
         let got = 0;
         for (let attempt = 0; got < target && attempt < 40; attempt++) {
            const gameId = ids(season, rand, kind);
            if (seen.has(gameId)) continue;
            seen.add(gameId);
            const rec = await processGame(gameId, season, kind);
            if (!rec) continue;
            got += 1;
            records.push(rec);
         }
         console.log(`${season} type ${kind}: ${got}/${target}`);
      }
   }
   await writeFile(`${CACHE_DIR}/records.json`, JSON.stringify(records));
   console.log(`wrote ${records.length} games`);
}

await main();

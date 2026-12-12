/**
 * Compare each cached Shot Summary with the shots and goals of the PL
 * report (shooter, period, strength) and, from 2010-11, the JSON feed.
 *   bun scripts/investigate/issue-55/shots.ts [gameId...]
 * With no ids, every cached game whose SS parses. Prints one line per
 * cell where the HTML differs from the PL report.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePlayByPlay } from '#/api/reports/play-by-play.ts';
import {
   parseShotSummary,
   type ShotSummaryTeam,
} from '#/api/reports/shot-summary.ts';
import { CACHE_DIR, sampleGames } from './sample.ts';
import { loadRoster } from './survey.ts';

interface Cell {
   goals: number;
   shots: number;
}

/** key: `side|period|strength` (team) or `side|period|strength|sweater` */
type Tally = Map<string, Cell>;

export function sumPlayerShots(
   team: ShotSummaryTeam,
   period: number,
   strength: 'EV' | 'PP' | 'SH',
): Cell {
   const sum = { goals: 0, shots: 0 };
   for (const player of team.players) {
      const row = player.periods.find((entry) => entry.period === period);
      if (!row) continue;
      sum.goals += row[strength].goals;
      sum.shots += row[strength].shots;
   }
   return sum;
}

function bump(tally: Tally, key: string, goal: boolean): void {
   const cell = tally.get(key) ?? { goals: 0, shots: 0 };
   cell.shots++;
   if (goal) cell.goals++;
   tally.set(key, cell);
}

export interface PlShots {
   team: Tally;
   player: Tally;
}

export function plShots(gameId: number): PlShots | string {
   const roster = loadRoster(gameId);
   const file = join(CACHE_DIR, `${gameId}.PL.htm`);
   if (!roster || !existsSync(file)) return 'no PL';
   const pl = parsePlayByPlay(gameId, readFileSync(file, 'utf8'), roster);
   if (!pl.success) return `PL: ${pl.error.message}`;
   const team: Tally = new Map();
   const player: Tally = new Map();
   const { awayTeam, homeTeam } = pl.data;
   for (const e of pl.data.events) {
      if (e.type !== 'SHOT' && e.type !== 'GOAL') continue;
      if (e.period > 4 && !isPlayoffPeriod(gameId, e.period)) continue;
      const match = /^(\S+)\s+(?:ONGOAL - )?#?(\d+)\s/.exec(e.description);
      if (!match || !e.strength) {
         console.log(`  ?? unreadable PL row ${gameId} ${e.description}`);
         continue;
      }
      const side =
         match[1] === awayTeam.abbrev
            ? 'away'
            : match[1] === homeTeam.abbrev
              ? 'home'
              : null;
      if (!side) {
         console.log(`  ?? unknown team ${match[1]} in ${e.description}`);
         continue;
      }
      const goal = e.type === 'GOAL';
      bump(team, `${side}|${e.period}|${e.strength}`, goal);
      bump(player, `${side}|${e.period}|${e.strength}|${match[2]}`, goal);
   }
   return { team, player };
}

function isPlayoffPeriod(gameId: number, period: number): boolean {
   return Math.trunc((gameId % 1e6) / 1e4) === 3 && period >= 4;
}

interface JsonPlay {
   typeDescKey: string;
   situationCode?: string;
   periodDescriptor: { number: number };
   details?: {
      eventOwnerTeamId?: number;
      shootingPlayerId?: number;
      scoringPlayerId?: number;
   };
}
interface JsonRoster extends Record<string, unknown> {
   plays: JsonPlay[];
   awayTeam: { id: number };
   rosterSpots: {
      teamId: number;
      playerId: number;
      sweaterNumber: number;
   }[];
}

/** The same tallies from the JSON feed (strength from 2010-11 situation codes). */
export function jsonShots(gameId: number): PlShots | null {
   const file = join(CACHE_DIR, `${gameId}.pbp.json`);
   if (!existsSync(file)) return null;
   const d = JSON.parse(readFileSync(file, 'utf8')) as JsonRoster;
   const team: Tally = new Map();
   const player: Tally = new Map();
   for (const p of d.plays) {
      if (p.typeDescKey !== 'shot-on-goal' && p.typeDescKey !== 'goal')
         continue;
      const code = p.situationCode;
      const owner = p.details?.eventOwnerTeamId;
      const shooter =
         p.details?.shootingPlayerId ?? p.details?.scoringPlayerId;
      if (
         !code ||
         owner === undefined ||
         (p.periodDescriptor.number > 4 &&
            !isPlayoffPeriod(gameId, p.periodDescriptor.number))
      )
         continue;
      const side = owner === d.awayTeam.id ? 'away' : 'home';
      const mine = Number(code[side === 'away' ? 1 : 2]);
      const theirs = Number(code[side === 'away' ? 2 : 1]);
      const strength = mine === theirs ? 'EV' : mine > theirs ? 'PP' : 'SH';
      const goal = p.typeDescKey === 'goal';
      const period = p.periodDescriptor.number;
      bump(team, `${side}|${period}|${strength}`, goal);
      const spot = d.rosterSpots.find(
         (r) => r.playerId === shooter && r.teamId === owner,
      );
      bump(
         player,
         `${side}|${period}|${strength}|${spot?.sweaterNumber}`,
         goal,
      );
   }
   return { team, player };
}

const fmt = (c: Cell | undefined) => `${c?.goals ?? 0}-${c?.shots ?? 0}`;

export function compareShots(gameId: number): string[] {
   const roster = loadRoster(gameId);
   const file = join(CACHE_DIR, `${gameId}.SS.htm`);
   if (!roster || !existsSync(file)) return [];
   const ss = parseShotSummary(gameId, readFileSync(file, 'utf8'), roster);
   if (!ss.success) return [];
   const pl = plShots(gameId);
   if (typeof pl === 'string') return [pl];
   const js = jsonShots(gameId);
   const lines: string[] = [];
   const html: Tally = new Map();
   const htmlPlayers: Tally = new Map();
   for (const side of ['away', 'home'] as const) {
      const team = ss.data[`${side}Team`];
      for (const p of team.periods)
         for (const s of ['EV', 'PP', 'SH'] as const)
            html.set(`${side}|${p.period}|${s}`, p[s]);
      for (const pl of team.players)
         for (const p of pl.periods)
            for (const s of ['EV', 'PP', 'SH'] as const)
               htmlPlayers.set(
                  `${side}|${p.period}|${s}|${pl.sweaterNumber}`,
                  p[s],
               );
   }
   const keys = (a: Tally, b: Tally) => [
      ...new Set([...a.keys(), ...b.keys()]),
   ];
   for (const k of keys(html, pl.team)) {
      const a = html.get(k);
      const b = pl.team.get(k);
      if (fmt(a) !== fmt(b))
         lines.push(
            `team ${k}: SS ${fmt(a)} PL ${fmt(b)}${js ? ` JSON ${fmt(js.team.get(k))}` : ''}`,
         );
   }
   for (const k of keys(htmlPlayers, pl.player)) {
      const a = htmlPlayers.get(k);
      const b = pl.player.get(k);
      if (fmt(a) !== fmt(b))
         lines.push(
            `player ${k}: SS ${fmt(a)} PL ${fmt(b)}${js ? ` JSON ${fmt(js.player.get(k))}` : ''}`,
         );
   }
   return lines;
}

if (import.meta.main) {
   const ids =
      process.argv.length > 2
         ? process.argv.slice(2).map(Number)
         : sampleGames(12);
   let games = 0;
   let differing = 0;
   for (const id of ids) {
      if (!existsSync(join(CACHE_DIR, `${id}.SS.htm`))) continue;
      games++;
      const lines = compareShots(id);
      if (lines.length) {
         differing++;
         console.log(`${id}:`);
         for (const l of lines) console.log(`  ${l}`);
      }
   }
   console.log(`${differing}/${games} games differ from PL`);
}

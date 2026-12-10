/**
 * Shared helpers for the issue #54 investigation: cached, polite fetching
 * and types for the per-game records the analysis writes.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export const CACHE_DIR =
   process.env.ISSUE_54_CACHE ??
   '/private/tmp/claude-501/s/547449843780/scratchpad/issue-54-cache';
const DELAY_MS = 250;

export type Strength = 'EV' | 'PP' | 'SH';
export const STRENGTHS: readonly Strength[] = ['EV', 'PP', 'SH'];

export interface Cnt {
   g: number;
   s: number;
}
export type Cells = Record<Strength, Cnt>;

export const zero = (): Cnt => ({ g: 0, s: 0 });
export const zeroCells = (): Cells => ({
   EV: zero(),
   PP: zero(),
   SH: zero(),
});
export const eq = (a: Cnt, b: Cnt): boolean => a.g === b.g && a.s === b.s;
export const fmt = (c: Cnt): string => `${c.g}-${c.s}`;

let last = 0;
async function polite(): Promise<void> {
   const wait = last + DELAY_MS - Date.now();
   if (wait > 0) await new Promise((r) => setTimeout(r, wait));
   last = Date.now();
}

/**
 * Text of `url`, cached under `name`. A 404 is cached as the empty string
 * and returned as `null`.
 */
export async function cached(
   name: string,
   url: string,
): Promise<string | null> {
   const path = `${CACHE_DIR}/${name}`;
   if (existsSync(path)) {
      const text = await readFile(path, 'utf8');
      return text === '' ? null : text;
   }
   for (let attempt = 0; attempt < 4; attempt++) {
      await polite();
      try {
         const res = await fetch(url);
         if (res.status === 404) {
            await mkdir(dirname(path), { recursive: true });
            await writeFile(path, '');
            return null;
         }
         if (res.ok) {
            const text = await res.text();
            await mkdir(dirname(path), { recursive: true });
            await writeFile(path, text);
            return text;
         }
      } catch {
         // retry below
      }
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
   }
   return null;
}

export function reportUrl(kind: 'SS' | 'PL', gameId: number): string {
   const season = Math.floor(gameId / 1_000_000);
   const number = String(gameId % 1_000_000).padStart(6, '0');
   return `https://www.nhl.com/scores/htmlreports/${season}${season + 1}/${kind}${number}.HTM`;
}

export const jsonUrl = (gameId: number): string =>
   `https://api-web.nhle.com/v1/gamecenter/${gameId}/play-by-play`;

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number): () => number {
   let a = seed;
   return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
   };
}

/** One player in one game, as the analysis records it. */
export interface PlayerRecord {
   gameId: number;
   season: number;
   gameType: 2 | 3;
   side: 'away' | 'home';
   sweater: number;
   name: string;
   position: string | null;
   /** Printed period rows, label to cells (strengths only). */
   periods: { label: string; cells: Cells; tot: Cnt }[];
   /** Printed TOT row. */
   printedTot: Cells & { TOT: Cnt };
   /** Sum of the period rows. */
   periodSum: Cells & { TOT: Cnt };
   /** Strength cells where printed TOT differs from the period sum. */
   badCells: (Strength | 'TOT')[];
   /** The printed TOT row's EV+PP+SH differs from its own TOT cell. */
   totInternalMismatch: boolean;
   /** Per-period [EV, PP, SH] from the JSON play-by-play (null if no situation codes). */
   json: Record<string, Cells> | null;
   /** Per-period from the PL report (null if it couldn't be read). */
   pl: Record<string, Cells> | null;
}

export interface GameRecord {
   gameId: number;
   season: number;
   gameType: 2 | 3;
   ok: boolean;
   error?: string;
   hasJsonSituations: boolean;
   hasPl: boolean;
   /** Team TOT-row strength cells vs the sum of the team's period rows (any mismatch). */
   teamTotMismatch: boolean;
   /** Player TOT cells summed over a team vs the team TOT row, per cell. */
   teamVsPlayerTot: {
      side: 'away' | 'home';
      cell: string;
      team: string;
      players: string;
      periodsSum: string;
   }[];
   players: PlayerRecord[];
}

/**
 * Tables from `results.json`: warning/error frequency per season and kind.
 *   bun scripts/investigate/issue-55/summarize.ts
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CACHE_DIR, isPlayoff, seasonOf } from './sample.ts';
import type { GameResult, Parsed } from './survey.ts';

const REPORTS: Parsed[] = ['ES', 'FS', 'FC', 'SS', 'TOI'];

/** Collapse a message to its kind: numbers and team/player names removed. */
export function kindOf(message: string): string {
   return message
      .replace(/[A-Z][A-Z .'\-,]{3,}[A-Z]/g, 'NAME')
      .replace(/\d+(\.\d+)?%?/g, '#')
      .replace(/\(#\)/g, '(#)')
      .replace(/\b(away|home)\b/g, 'SIDE');
}

const results = JSON.parse(
   readFileSync(join(CACHE_DIR, 'results.json'), 'utf8'),
) as GameResult[];

// games per season
const seasons = [...new Set(results.map((g) => seasonOf(g.gameId)))];
const row = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;

console.log('## Games with a warning or ParseError per season\n');
console.log(
   row([
      'Season',
      'Games (reg+po)',
      'ES warn',
      'FS warn',
      'FC warn',
      'SS warn',
      'Bilingual (unsupported)',
      'Other ParseError',
      'Shift-clock error',
   ]),
);
console.log(row(Array(9).fill('---')));
const isBilingual = (g: GameResult) =>
   g.ES.error?.startsWith('Unsupported') === true;
for (const s of seasons) {
   const gs = results.filter((g) => seasonOf(g.gameId) === s);
   const reg = gs.filter((g) => !isPlayoff(g.gameId)).length;
   const warn = (r: Parsed) =>
      gs.filter((g) => g[r].warnings.length > 0).length;
   const bil = gs.filter(isBilingual).length;
   const other = gs.filter(
      (g) =>
         !isBilingual(g) &&
         (['ES', 'FS', 'FC', 'SS'] as const).some(
            (r) => g[r].status === 'error',
         ),
   ).length;
   const clocks = gs.filter((g) =>
      g.TOI.error?.startsWith('Inconsistent shift clocks'),
   ).length;
   console.log(
      row([
         `${s}-${String((s + 1) % 100).padStart(2, '0')}`,
         `${gs.length} (${reg}+${gs.length - reg})`,
         warn('ES'),
         warn('FS'),
         warn('FC'),
         warn('SS'),
         bil,
         other,
         clocks,
      ]),
   );
}

console.log('\n## Warning kinds\n');
const kinds = new Map<
   string,
   {
      count: number;
      games: Set<number>;
      seasons: Set<number>;
      example: string;
   }
>();
const errors = new Map<string, { games: number[]; example: string }>();
for (const g of results) {
   for (const r of REPORTS) {
      const o = g[r];
      for (const w of o.warnings) {
         const k = `${r}: ${kindOf(w)}`;
         const e = kinds.get(k) ?? {
            count: 0,
            games: new Set(),
            seasons: new Set(),
            example: `${g.gameId} ${w}`,
         };
         e.count++;
         e.games.add(g.gameId);
         e.seasons.add(seasonOf(g.gameId));
         kinds.set(k, e);
      }
      if (o.status === 'error' && o.error !== undefined) {
         const k = `${r}: ${kindOf(o.error)}`;
         const e = errors.get(k) ?? {
            games: [],
            example: `${g.gameId} ${o.error}`,
         };
         e.games.push(g.gameId);
         errors.set(k, e);
      }
   }
}
for (const [k, e] of [...kinds].sort()) {
   console.log(
      `- ${k}: ${e.count} warnings in ${e.games.size} games, seasons ${[...e.seasons].join(',')}; e.g. ${e.example}`,
   );
}
console.log('\n## ParseError kinds\n');
for (const [k, e] of [...errors].sort()) {
   console.log(
      `- ${k}: ${e.games.length} games; e.g. ${e.example}; games ${e.games.slice(0, 6).join(',')}`,
   );
}

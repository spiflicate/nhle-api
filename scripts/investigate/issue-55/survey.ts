/**
 * Parse every cached game with the four checked parsers and the TOI
 * parser; write the outcomes to `results.json` in the cache directory.
 *   bun scripts/investigate/issue-55/survey.ts
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEventSummary } from '#/api/reports/event-summary.ts';
import { parseFaceoffComparison } from '#/api/reports/faceoff-comparison.ts';
import { parseFaceoffSummary } from '#/api/reports/faceoff-summary.ts';
import type { ShiftRoster } from '#/api/reports/shifts.ts';
import { parseShifts } from '#/api/reports/shifts.ts';
import { parseShotSummary } from '#/api/reports/shot-summary.ts';
import type { APIResult } from '#/client/types.ts';
import { CACHE_DIR, type CachedReport, sampleGames } from './sample.ts';

export type Parsed = 'ES' | 'FS' | 'FC' | 'SS' | 'TOI';

export interface Outcome {
   status: 'ok' | 'missing' | 'error';
   warnings: string[];
   error?: string;
}

export type GameResult = { gameId: number } & Record<Parsed, Outcome>;

function read(gameId: number, code: CachedReport): string | null {
   const file = join(CACHE_DIR, `${gameId}.${code}.htm`);
   return existsSync(file) ? readFileSync(file, 'utf8') : null;
}

function outcome(result: APIResult<object>): Outcome {
   if (result.success)
      return {
         status: 'ok',
         warnings:
            'warnings' in result.data && Array.isArray(result.data.warnings)
               ? result.data.warnings.map(String)
               : [],
      };
   return { status: 'error', warnings: [], error: result.error.message };
}

const missing: Outcome = { status: 'missing', warnings: [] };

export function loadRoster(gameId: number): ShiftRoster | null {
   const file = join(CACHE_DIR, `${gameId}.pbp.json`);
   if (!existsSync(file)) return null;
   return JSON.parse(readFileSync(file, 'utf8')) as ShiftRoster;
}

export function surveyGame(gameId: number): GameResult {
   const roster = loadRoster(gameId);
   const run = (
      code: CachedReport,
      parse: (html: string, roster: ShiftRoster) => APIResult<object>,
   ): Outcome => {
      const html = read(gameId, code);
      if (html === null || roster === null) return missing;
      return outcome(parse(html, roster));
   };
   const th = read(gameId, 'TH');
   const tv = read(gameId, 'TV');
   return {
      gameId,
      ES: run('ES', (h, r) => parseEventSummary(gameId, h, r)),
      FS: run('FS', (h, r) => parseFaceoffSummary(gameId, h, r)),
      FC: run('FC', (h, r) => parseFaceoffComparison(gameId, h, r)),
      SS: run('SS', (h, r) => parseShotSummary(gameId, h, r)),
      TOI:
         th === null || tv === null || roster === null
            ? missing
            : outcome(parseShifts(gameId, th, tv, roster)),
   };
}

if (import.meta.main) {
   const results = sampleGames(12).map(surveyGame);
   writeFileSync(
      join(CACHE_DIR, 'results.json'),
      JSON.stringify(results, null, 1),
   );
   console.log(`surveyed ${results.length} games`);
}

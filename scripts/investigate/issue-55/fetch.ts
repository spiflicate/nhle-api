/**
 * Fetch and cache the reports and JSON play-by-play for the sample.
 *   bun scripts/investigate/issue-55/fetch.ts [perSeason=12]
 * Sequential, 250 ms apart; anything already cached (including 404s) is
 * skipped. Cached data stays outside the repository.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gc, reports } from '#/index.ts';
import {
   CACHE_DIR,
   type CachedReport,
   REPORT_FILES,
   sampleGames,
} from './sample.ts';

const DELAY_MS = 250;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function save(name: string, text: string): void {
   writeFileSync(join(CACHE_DIR, name), text);
}

async function fetchReport(
   gameId: number,
   code: CachedReport,
): Promise<void> {
   const file = `${gameId}.${code}.htm`;
   if (
      existsSync(join(CACHE_DIR, file)) ||
      existsSync(join(CACHE_DIR, `${file}.missing`))
   )
      return;
   const url = reports.url(gameId, code);
   await sleep(DELAY_MS);
   let result: Response | undefined;
   try {
      result = await fetch(url, { headers: { Accept: 'text/html' } });
   } catch (error) {
      console.log(`${gameId} ${code}: network error ${String(error)}`);
      return;
   }
   if (result.ok) save(file, await result.text());
   else if (result.status === 404) save(`${file}.missing`, '');
   else console.log(`${gameId} ${code}: HTTP ${result.status}`);
}

async function fetchJson(gameId: number): Promise<void> {
   const file = `${gameId}.pbp.json`;
   if (
      existsSync(join(CACHE_DIR, file)) ||
      existsSync(join(CACHE_DIR, `${file}.missing`))
   )
      return;
   await sleep(DELAY_MS);
   const result = await gc.game.playByPlay(gameId);
   if (result.success) save(file, JSON.stringify(result.data));
   else if (
      result.error.message.includes('404') ||
      /not found/i.test(result.error.message)
   )
      save(`${file}.missing`, '');
   else console.log(`${gameId} pbp: ${result.error.message}`);
}

mkdirSync(CACHE_DIR, { recursive: true });
const perSeason = Number(process.argv[2] ?? 12);
const games = sampleGames(perSeason);
let done = 0;
for (const gameId of games) {
   await fetchJson(gameId);
   for (const code of REPORT_FILES) await fetchReport(gameId, code);
   done++;
   if (done % 10 === 0) console.log(`${done}/${games.length}`);
}
console.log('done');

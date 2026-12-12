/**
 * Polite fetch-and-cache helpers for the issue-53 investigation. Every
 * response is cached on disk (outside the repo) so a rerun makes no requests;
 * requests are sequential with a delay. Cached data is never committed.
 */
import {
   existsSync,
   mkdirSync,
   readFileSync,
   writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { reports } from '#/index.ts';

export const CACHE_DIR =
   process.env.ISSUE53_CACHE ??
   '/private/tmp/claude-501/s/547449843780/scratchpad/issue-53-cache';

const DELAY_MS = 250;
const API_BASE = 'https://api-web.nhle.com/v1/gamecenter';

export const REPORT_CODES = [
   'PL',
   'ES',
   'FS',
   'FC',
   'RO',
   'SS',
   'GS',
] as const;
export type ReportCode = (typeof REPORT_CODES)[number];
export const JSON_KINDS = [
   'play-by-play',
   'landing',
   'boxscore',
   'right-rail',
] as const;
export type JsonKind = (typeof JSON_KINDS)[number];

mkdirSync(CACHE_DIR, { recursive: true });

let lastRequest = 0;

async function politeFetch(url: string): Promise<string | null> {
   for (let attempt = 0; attempt < 3; attempt++) {
      const wait = lastRequest + DELAY_MS - Date.now();
      if (wait > 0) await Bun.sleep(wait);
      lastRequest = Date.now();
      try {
         const res = await fetch(url);
         if (res.status === 404) return null;
         if (res.ok) return await res.text();
         console.error(`HTTP ${res.status} ${url}`);
      } catch (error) {
         console.error(`fetch failed ${url}: ${String(error)}`);
      }
      await Bun.sleep(1000 * (attempt + 1));
   }
   throw new Error(`Unable to fetch ${url} after 3 attempts`);
}

/** Older `.404` markers also represented transient errors; recheck those once. */
async function cached(file: string, url: string): Promise<string | null> {
   const path = join(CACHE_DIR, file);
   if (existsSync(path)) return readFileSync(path, 'utf8');
   if (existsSync(`${path}.not-found`)) return null;
   const body = await politeFetch(url);
   if (body === null) writeFileSync(`${path}.not-found`, '');
   else writeFileSync(path, body);
   return body;
}

export function getReport(
   gameId: number,
   code: ReportCode,
): Promise<string | null> {
   return cached(`${gameId}-${code}.htm`, reports.url(gameId, code));
}

export function getJson(
   gameId: number,
   kind: JsonKind,
): Promise<string | null> {
   return cached(`${gameId}-${kind}.json`, `${API_BASE}/${gameId}/${kind}`);
}

/** Read from the cache only (no requests). */
export function readCached(file: string): string | null {
   const path = join(CACHE_DIR, file);
   return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

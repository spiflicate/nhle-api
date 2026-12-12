/** Deterministic game sample shared by the fetch and analysis scripts. */

export const CACHE_DIR =
   '/private/tmp/claude-501/s/547449843780/scratchpad/issue-55-cache';

export const REPORT_FILES = [
   'ES',
   'FS',
   'FC',
   'SS',
   'PL',
   'TH',
   'TV',
] as const;
export type CachedReport = (typeof REPORT_FILES)[number];

/** Regular-season game count (upper bound used for spreading the sample). */
function regularGames(season: number): number {
   if (season === 2012) return 720;
   if (season === 2019) return 1082;
   if (season === 2020) return 868;
   if (season >= 2021) return 1312;
   if (season === 2017 || season === 2018) return 1271;
   return 1230;
}

export const FIRST_SEASON = 2007;
export const LAST_SEASON = 2026;

/** `perSeason` evenly spread regular-season games and four playoff games. */
export function sampleGames(perSeason: number): number[] {
   const ids: number[] = [];
   for (let season = FIRST_SEASON; season <= LAST_SEASON; season++) {
      const total = season === LAST_SEASON ? 300 : regularGames(season);
      for (let i = 0; i < perSeason; i++) {
         const n = Math.max(1, Math.round(((i + 0.5) * total) / perSeason));
         ids.push(season * 1e6 + 20000 + n);
      }
      if (season === LAST_SEASON) continue;
      for (const code of [111, 221, 312, 411]) {
         ids.push(season * 1e6 + 30000 + code);
      }
   }
   if (!ids.includes(2020020004)) ids.push(2020020004);
   return ids;
}

export function seasonOf(gameId: number): number {
   return Math.trunc(gameId / 1e6);
}

export function isPlayoff(gameId: number): boolean {
   return Math.trunc((gameId % 1e6) / 1e4) === 3;
}

/** Deterministic sample of games per season, plus the games the issue names. */

/** mulberry32: small seeded PRNG so reruns pick the same games. */
function prng(seed: number): () => number {
   let a = seed;
   return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
   };
}

/** Regular-season games every season certainly has (2020-21 had 868). */
function regularMax(season: number): number {
   if (season === 2020) return 868;
   if (season === 2026) return 250; // in progress when this was written
   if (season === 2019) return 1082;
   if (season === 2012) return 720;
   return 1230;
}

export const FIRST_SEASON = 2007;
export const LAST_SEASON = 2026;
export const REGULAR_PER_SEASON = 7;
export const PLAYOFF_PER_SEASON = 3;

/** Games named in the issue; always included. */
export const NAMED_GAMES: readonly number[] = [
   2010020001, 2015020346, 2010020120, 2011020300, 2010020500, 2007020144,
   2012020468, 2013030321, 2014030414,
];

export interface SampledGame {
   id: number;
   season: number;
   kind: 'regular' | 'playoff';
}

export function sampleGames(): SampledGame[] {
   const out = new Map<number, SampledGame>();
   for (let season = FIRST_SEASON; season <= LAST_SEASON; season++) {
      const rand = prng(season);
      const max = regularMax(season);
      // Stratified: one game from each of N equal slices of the season.
      for (let i = 0; i < REGULAR_PER_SEASON; i++) {
         const lo = Math.floor((i * max) / REGULAR_PER_SEASON) + 1;
         const hi = Math.floor(((i + 1) * max) / REGULAR_PER_SEASON);
         const n = lo + Math.floor(rand() * (hi - lo + 1));
         const id = season * 1e6 + 20000 + n;
         out.set(id, { id, season, kind: 'regular' });
      }
      if (season === 2026) continue;
      const seriesPerRound = [8, 4, 2, 1];
      for (let i = 0; i < PLAYOFF_PER_SEASON; i++) {
         const round = 1 + Math.floor(rand() * 4);
         const series =
            1 + Math.floor(rand() * (seriesPerRound[round - 1] ?? 1));
         const game = 1 + Math.floor(rand() * 4);
         const id = season * 1e6 + 30000 + round * 100 + series * 10 + game;
         out.set(id, { id, season, kind: 'playoff' });
      }
   }
   for (const id of NAMED_GAMES) {
      const season = Math.trunc(id / 1e6);
      if (!out.has(id))
         out.set(id, {
            id,
            season,
            kind:
               Math.trunc((id % 1e6) / 10000) === 3 ? 'playoff' : 'regular',
         });
   }
   return [...out.values()].sort((a, b) => a.id - b.id);
}

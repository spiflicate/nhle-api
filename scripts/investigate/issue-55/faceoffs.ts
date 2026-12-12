/**
 * Compare each cached Faceoff Comparison with the faceoffs of the PL
 * report (winner, zone and both takers).
 *   bun scripts/investigate/issue-55/faceoffs.ts [gameId...]
 * Prints, for FC pairings and player lines that differ from the PL
 * report, the printed and PL figures (`won-total` in the offensive,
 * defensive and neutral zones, from the named player's side).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFaceoffComparison } from '#/api/reports/faceoff-comparison.ts';
import {
   addZones,
   type FaceoffZones,
   mirrorZones,
   sameZones,
} from '#/api/reports/faceoffs.ts';
import { parsePlayByPlay } from '#/api/reports/play-by-play.ts';
import { CACHE_DIR, sampleGames } from './sample.ts';
import { loadRoster } from './survey.ts';

const show = (z: FaceoffZones) =>
   `O ${z.offensive.won}-${z.offensive.total} D ${z.defensive.won}-${z.defensive.total} N ${z.neutral.won}-${z.neutral.total}`;

/** Pairings from the away player's side, keyed `away#|home#`. */
export function plFaceoffs(
   gameId: number,
): Map<string, FaceoffZones> | string {
   const roster = loadRoster(gameId);
   const file = join(CACHE_DIR, `${gameId}.PL.htm`);
   if (!roster || !existsSync(file)) return 'no PL';
   const pl = parsePlayByPlay(gameId, readFileSync(file, 'utf8'), roster);
   if (!pl.success) return `PL: ${pl.error.message}`;
   const out = new Map<string, FaceoffZones>();
   const { awayTeam } = pl.data;
   for (const e of pl.data.events) {
      if (e.type !== 'FAC') continue;
      const m =
         /^(\S+) won (Off|Def|Neu)\. Zone - (\S+) #(\d+) .* vs (\S+) #(\d+) /.exec(
            `${e.description} `,
         );
      if (!m) {
         console.log(`  ?? unreadable FAC ${gameId} ${e.description}`);
         continue;
      }
      const [, winner, zone, , awayNo, , homeNo] = m;
      const awayWon = winner === awayTeam.abbrev;
      const awayZone =
         zone === 'Neu'
            ? 'neutral'
            : (zone === 'Off') === awayWon
              ? 'offensive'
              : 'defensive';
      const key = `${awayNo}|${homeNo}`;
      const z = out.get(key) ?? addZones([]);
      for (const record of [z[awayZone], z.total]) {
         record.total++;
         record[awayWon ? 'won' : 'lost']++;
      }
      out.set(key, z);
   }
   return out;
}

export function compareFaceoffs(gameId: number): string[] {
   const roster = loadRoster(gameId);
   const file = join(CACHE_DIR, `${gameId}.FC.htm`);
   if (!roster || !existsSync(file)) return [];
   const fc = parseFaceoffComparison(
      gameId,
      readFileSync(file, 'utf8'),
      roster,
   );
   if (!fc.success) return [];
   const pl = plFaceoffs(gameId);
   if (typeof pl === 'string') return [pl];
   const lines: string[] = [];
   const seen = new Set<string>();
   for (const side of ['away', 'home'] as const) {
      for (const p of fc.data[`${side}Team`].pairings) {
         const a =
            side === 'away'
               ? p.player.sweaterNumber
               : p.opponent.sweaterNumber;
         const h =
            side === 'away'
               ? p.opponent.sweaterNumber
               : p.player.sweaterNumber;
         const key = `${a}|${h}`;
         seen.add(key);
         const base = pl.get(key) ?? addZones([]);
         const expected = side === 'away' ? base : mirrorZones(base);
         const got = p.zones;
         if (!sameZones(got, expected))
            lines.push(
               `pairing ${side} #${p.player.sweaterNumber} vs #${p.opponent.sweaterNumber}: FC ${show(got)} PL ${show(expected)}`,
            );
      }
   }
   for (const [key, z] of pl) {
      if (!seen.has(key))
         lines.push(`pairing ${key} missing from FC: PL ${show(z)}`);
   }
   // player lines
   const sums = new Map<string, FaceoffZones>();
   for (const [key, z] of pl) {
      const [a, h] = key.split('|');
      const av = sums.get(`away#${a}`);
      sums.set(`away#${a}`, av ? addZones([av, z]) : z);
      const hv = sums.get(`home#${h}`);
      const home = mirrorZones(z);
      sums.set(`home#${h}`, hv ? addZones([hv, home]) : home);
   }
   for (const side of ['away', 'home'] as const) {
      for (const l of fc.data[`${side}Team`].players) {
         const k = `${side}#${l.player.sweaterNumber}`;
         const exp = sums.get(k) ?? addZones([]);
         const got = l.zones;
         if (!sameZones(got, exp))
            lines.push(`line ${k}: FC ${show(got)} PL ${show(exp)}`);
      }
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
      if (!existsSync(join(CACHE_DIR, `${id}.FC.htm`))) continue;
      games++;
      const lines = compareFaceoffs(id);
      if (lines.length) {
         differing++;
         console.log(`${id}:`);
         for (const l of lines) console.log(`  ${l}`);
      }
   }
   console.log(`${differing}/${games} games differ from PL`);
}

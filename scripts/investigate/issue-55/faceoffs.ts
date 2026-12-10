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
import type { FaceoffZones } from '#/api/reports/faceoffs.ts';
import { parsePlayByPlay } from '#/api/reports/play-by-play.ts';
import { CACHE_DIR, sampleGames } from './sample.ts';
import { loadRoster } from './survey.ts';

/** `won-total` for offensive, defensive, neutral zones. */
type Z = [number, number, number, number, number, number];
const zero = (): Z => [0, 0, 0, 0, 0, 0];
const ZONE_INDEX: Record<string, number> = { Off: 0, Def: 1, Neu: 2 };

function zonesOf(z: FaceoffZones): Z {
   return [
      z.offensive.won,
      z.offensive.total,
      z.defensive.won,
      z.defensive.total,
      z.neutral.won,
      z.neutral.total,
   ];
}

const show = (z: Z) =>
   `O ${z[0]}-${z[1]} D ${z[2]}-${z[3]} N ${z[4]}-${z[5]}`;
const same = (a: Z, b: Z) => a.every((v, i) => v === b[i]);

/** Pairings from the away player's side, keyed `away#|home#`. */
export function plFaceoffs(gameId: number): Map<string, Z> | string {
   const roster = loadRoster(gameId);
   const file = join(CACHE_DIR, `${gameId}.PL.htm`);
   if (!roster || !existsSync(file)) return 'no PL';
   const pl = parsePlayByPlay(gameId, readFileSync(file, 'utf8'), roster);
   if (!pl.success) return `PL: ${pl.error.message}`;
   const out = new Map<string, Z>();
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
      const winnerZone = ZONE_INDEX[zone ?? ''] ?? 0;
      // away's zone: same as the winner's if the away player won, else flipped
      let awayZone = winnerZone;
      if (!awayWon && winnerZone < 2) awayZone = 1 - winnerZone;
      const key = `${awayNo}|${homeNo}`;
      const z = out.get(key) ?? zero();
      z[awayZone * 2 + 1] = (z[awayZone * 2 + 1] ?? 0) + 1;
      if (awayWon) z[awayZone * 2] = (z[awayZone * 2] ?? 0) + 1;
      out.set(key, z);
   }
   return out;
}

const flip = (z: Z): Z => {
   // home's view: won = total - awayWon, offensive <-> defensive
   const f = (w: number, t: number) => [t - w, t] as const;
   const [o, d, n] = [f(z[0], z[1]), f(z[2], z[3]), f(z[4], z[5])];
   return [d[0], d[1], o[0], o[1], n[0], n[1]];
};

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
         const base = pl.get(key) ?? zero();
         const expected = side === 'away' ? base : flip(base);
         const got = zonesOf(p.zones);
         if (!same(got, expected))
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
   const sums = new Map<string, Z>();
   for (const [key, z] of pl) {
      const [a, h] = key.split('|');
      const av = sums.get(`away#${a}`) ?? zero();
      sums.set(`away#${a}`, av.map((v, i) => v + (z[i] ?? 0)) as Z);
      const hv = sums.get(`home#${h}`) ?? zero();
      const f = flip(z);
      sums.set(`home#${h}`, hv.map((v, i) => v + (f[i] ?? 0)) as Z);
   }
   for (const side of ['away', 'home'] as const) {
      for (const l of fc.data[`${side}Team`].players) {
         const k = `${side}#${l.player.sweaterNumber}`;
         const exp = sums.get(k) ?? zero();
         const got = zonesOf(l.zones);
         if (!same(got, exp))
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

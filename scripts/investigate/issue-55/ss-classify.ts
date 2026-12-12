/**
 * Classify every Shot Summary warning in the sample.
 *   bun scripts/investigate/issue-55/ss-classify.ts
 *
 * - `team-row`: a team period row's EV/PP/SH split differs from the sum of
 *   the player rows, and the player rows agree with the PL report
 *   (so the team row is the wrong figure).
 * - `player-cells`: a player's period row prints strength cells that
 *   don't add up to its own TOT cell, and TOT agrees with the PL report
 *   (so the strength cells are wrong). `extra` = cells exceed TOT,
 *   `short` = cells fall short of TOT.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseShotSummary } from '#/api/reports/shot-summary.ts';
import { CACHE_DIR, sampleGames, seasonOf } from './sample.ts';
import { jsonShots, plShots, sumPlayerShots } from './shots.ts';
import { loadRoster } from './survey.ts';

interface C {
   goals: number;
   shots: number;
}
const eq = (a: C | undefined, b: C | undefined) =>
   (a?.goals ?? 0) === (b?.goals ?? 0) &&
   (a?.shots ?? 0) === (b?.shots ?? 0);

const rows: string[] = [];
const perSeason = new Map<
   number,
   {
      playerCells: number;
      teamRow: number;
      extra: number;
      short: number;
      games: number;
      warnGames: number;
      plAgree: number;
      plDisagree: number;
      jsonAgree: number;
      jsonDisagree: number;
   }
>();
for (const id of sampleGames(12)) {
   const file = join(CACHE_DIR, `${id}.SS.htm`);
   const roster = loadRoster(id);
   if (!existsSync(file) || !roster) continue;
   const ss = parseShotSummary(id, readFileSync(file, 'utf8'), roster);
   if (!ss.success) continue;
   const season = seasonOf(id);
   const s = perSeason.get(season) ?? {
      playerCells: 0,
      teamRow: 0,
      extra: 0,
      short: 0,
      games: 0,
      warnGames: 0,
      plAgree: 0,
      plDisagree: 0,
      jsonAgree: 0,
      jsonDisagree: 0,
   };
   s.games++;
   if (ss.data.warnings.length) s.warnGames++;
   const pl = plShots(id);
   const js = jsonShots(id);
   let teamRow = 0,
      extra = 0,
      short = 0,
      playerCells = 0;
   for (const side of ['away', 'home'] as const) {
      const team = ss.data[`${side}Team`];
      for (const p of team.periods) {
         for (const t of ['EV', 'PP', 'SH'] as const) {
            const key = `${side}|${p.period}|${t}`;
            const sum = sumPlayerShots(team, p.period, t);
            if (eq(p[t], sum)) continue;
            if (typeof pl !== 'string' && eq(sum, pl.team.get(key)))
               teamRow++;
            else if (typeof pl !== 'string' && eq(p[t], pl.team.get(key)))
               playerCells++;
            else
               rows.push(
                  `${id} ${key}: unresolved team ${p[t].goals}-${p[t].shots} players ${sum.goals}-${sum.shots}`,
               );
         }
      }
      for (const q of team.players) {
         for (const r of q.periods) {
            const cg = r.EV.goals + r.PP.goals + r.SH.goals;
            const cs = r.EV.shots + r.PP.shots + r.SH.shots;
            if (cg === r.total.goals && cs === r.total.shots) continue;
            if (cs > r.total.shots || cg > r.total.goals) extra++;
            else short++;
            for (const [label, source] of [
               ['PL', pl],
               ['JSON', js],
            ] as const) {
               if (!source || typeof source === 'string') continue;
               let g = 0,
                  sh = 0;
               for (const t of ['EV', 'PP', 'SH']) {
                  const c = source.player.get(
                     `${side}|${r.period}|${t}|${q.sweaterNumber}`,
                  );
                  g += c?.goals ?? 0;
                  sh += c?.shots ?? 0;
               }
               if (g === r.total.goals && sh === r.total.shots)
                  s[label === 'PL' ? 'plAgree' : 'jsonAgree']++;
               else {
                  s[label === 'PL' ? 'plDisagree' : 'jsonDisagree']++;
                  rows.push(
                     `${id} ${side} #${q.sweaterNumber} P${r.period}: TOT ${r.total.goals}-${r.total.shots} ${label} ${g}-${sh}`,
                  );
               }
            }
         }
      }
   }
   s.playerCells += playerCells;
   s.teamRow += teamRow;
   s.extra += extra;
   s.short += short;
   perSeason.set(season, s);
}
console.log(
   'season | games | warn games | team-row cells wrong | team cells right, player sum wrong | player rows extra | player rows short | TOT agrees PL | TOT disagrees PL | TOT agrees JSON | TOT disagrees JSON',
);
for (const [season, s] of [...perSeason].sort())
   console.log(
      `${season} | ${s.games} | ${s.warnGames} | ${s.teamRow} | ${s.playerCells} | ${s.extra} | ${s.short} | ${s.plAgree} | ${s.plDisagree} | ${s.jsonAgree} | ${s.jsonDisagree}`,
   );
console.log(rows.join('\n'));

/**
 * For each cached game whose Shot Summary has a warning, show the cells
 * involved: the team row, the sum of the player rows, the PL report and
 * the JSON feed (strength from situation codes, 2010-11 on).
 *   bun scripts/investigate/issue-55/ss-warnings.ts [gameId...]
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseShotSummary } from '#/api/reports/shot-summary.ts';
import { CACHE_DIR, sampleGames } from './sample.ts';
import { jsonShots, plShots } from './shots.ts';
import { loadRoster } from './survey.ts';

const ids =
   process.argv.length > 2
      ? process.argv.slice(2).map(Number)
      : sampleGames(12);
for (const id of ids) {
   const file = join(CACHE_DIR, `${id}.SS.htm`);
   const roster = loadRoster(id);
   if (!existsSync(file) || !roster) continue;
   const ss = parseShotSummary(id, readFileSync(file, 'utf8'), roster);
   if (!ss.success || ss.data.warnings.length === 0) continue;
   console.log(`${id}: ${ss.data.warnings.join(' | ')}`);
   const pl = plShots(id);
   const js = jsonShots(id);
   for (const side of ['away', 'home'] as const) {
      const team = ss.data[`${side}Team`];
      for (const p of team.periods) {
         for (const s of ['EV', 'PP', 'SH'] as const) {
            const row = p[s];
            const sum = team.players.reduce(
               (a, pl2) => {
                  const r = pl2.periods.find((q) => q.period === p.period);
                  return {
                     goals: a.goals + (r?.[s].goals ?? 0),
                     shots: a.shots + (r?.[s].shots ?? 0),
                  };
               },
               { goals: 0, shots: 0 },
            );
            if (row.goals === sum.goals && row.shots === sum.shots)
               continue;
            const key = `${side}|${p.period}|${s}`;
            const f = (c?: { goals: number; shots: number }) =>
               `${c?.goals ?? 0}-${c?.shots ?? 0}`;
            console.log(
               `  ${key}: team row ${f(row)}, players ${f(sum)}, PL ${typeof pl === 'string' ? pl : f(pl.team.get(key))}, JSON ${js ? f(js.team.get(key)) : 'n/a'}`,
            );
         }
      }
   }
}

// Player rows whose strength cells don't add up to their own TOT cell
console.log('\n== player rows: EV+PP+SH vs TOT ==');
for (const id of ids) {
   const file = join(CACHE_DIR, `${id}.SS.htm`);
   const roster = loadRoster(id);
   if (!existsSync(file) || !roster) continue;
   const ss = parseShotSummary(id, readFileSync(file, 'utf8'), roster);
   if (!ss.success) continue;
   const pl = plShots(id);
   const js = jsonShots(id);
   const f = (c?: { goals: number; shots: number }) =>
      `${c?.goals ?? 0}-${c?.shots ?? 0}`;
   for (const side of ['away', 'home'] as const) {
      for (const p of ss.data[`${side}Team`].players) {
         for (const row of p.periods) {
            const sg = row.EV.goals + row.PP.goals + row.SH.goals;
            const ssh = row.EV.shots + row.PP.shots + row.SH.shots;
            if (sg === row.total.goals && ssh === row.total.shots) continue;
            const cell = (t: 'EV' | 'PP' | 'SH') => {
               const k = `${side}|${row.period}|${t}|${p.sweaterNumber}`;
               return `${t} ${f(row[t])}/PL ${typeof pl === 'string' ? '?' : f(pl.player.get(k))}/JSON ${js ? f(js.player.get(k)) : '?'}`;
            };
            const tot = (src: 'pl' | 'js') => {
               const m =
                  src === 'pl'
                     ? typeof pl === 'string'
                        ? null
                        : pl.player
                     : js?.player;
               if (!m) return '?';
               let g = 0,
                  s = 0;
               for (const t of ['EV', 'PP', 'SH']) {
                  const c = m.get(
                     `${side}|${row.period}|${t}|${p.sweaterNumber}`,
                  );
                  g += c?.goals ?? 0;
                  s += c?.shots ?? 0;
               }
               return `${g}-${s}`;
            };
            console.log(
               `${id} ${side} #${p.sweaterNumber} ${p.lastName} P${row.period}: TOT ${f(row.total)} (PL ${tot('pl')}, JSON ${tot('js')}); ${cell('EV')}; ${cell('PP')}; ${cell('SH')}`,
            );
         }
      }
   }
}

/**
 * For games whose FC has a warning: team faceoff totals in FC (sum of
 * player lines), FS and ES, and the PL report's total.
 *   bun scripts/investigate/issue-55/fc-vs-fs.ts gameId...
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFaceoffComparison } from '#/api/reports/faceoff-comparison.ts';
import { parseFaceoffSummary } from '#/api/reports/faceoff-summary.ts';
import { plFaceoffs } from './faceoffs.ts';
import { CACHE_DIR } from './sample.ts';
import { loadRoster } from './survey.ts';

for (const id of process.argv.slice(2).map(Number)) {
   const roster = loadRoster(id);
   if (!roster) continue;
   const read = (c: string) =>
      readFileSync(join(CACHE_DIR, `${id}.${c}.htm`), 'utf8');
   const fc = parseFaceoffComparison(id, read('FC'), roster);
   const fs = parseFaceoffSummary(id, read('FS'), roster);
   const pl = plFaceoffs(id);
   console.log(`== ${id}`);
   if (typeof pl !== 'string') {
      let w = 0,
         t = 0;
      for (const z of pl.values()) {
         w += z[0] + z[2] + z[4];
         t += z[1] + z[3] + z[5];
      }
      console.log(`PL (away won/total): ${w}/${t}`);
   }
   if (fc.success)
      for (const s of ['away', 'home'] as const) {
         const lines = fc.data[`${s}Team`].players;
         const w = lines.reduce((a, l) => a + l.zones.total.won, 0);
         const t = lines.reduce((a, l) => a + l.zones.total.total, 0);
         console.log(`FC ${s} players sum: ${w}/${t}`);
      }
   if (fs.success)
      for (const s of ['away', 'home'] as const) {
         const x = fs.data[`${s}Team`];
         console.log(
            `FS ${s} total: ${JSON.stringify(x.totals.total)} warnings ${fs.data.warnings.length}`,
         );
      }
}

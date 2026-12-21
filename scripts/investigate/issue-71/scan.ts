/**
 * Issue #71: sample the drift checks more widely than their fixed ids.
 *
 *    bun scripts/investigate/issue-71/scan.ts out.json [variant...]
 *
 * Every drift check runs with one finished season, game and player set
 * (scripts/drift/checks.ts), so nulls that only show up in other eras
 * (no time on ice before 1997-98, ties before 2005-06, playoffs,
 * undrafted or retired players) never reach the baseline. This reruns
 * the whole suite once per variant below, with the constants at the top
 * of checks.ts swapped, and writes each check's shapes merged across
 * every variant that returned data: `{ [check]: Shape }`, the input
 * audit-types.ts takes as `shapes:out.json`.
 *
 * Checks that don't use a swapped constant return the same data as the
 * daily check; endpoints that don't cover an era (edge before 2021-22)
 * just fail and are counted. Expected-error checks are skipped.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '#/config/index.ts';
import type { DriftCheck } from '../../drift/checks.ts';
import { mergeShapes, type Shape, shapeOf } from '../../drift/shape.ts';

const ROOT = join(import.meta.dir, '../../..');
const OUT_DIR = join(ROOT, 'node_modules/.cache/issue-71/variants');

type Constants = Record<string, string | number>;

/** Constants to swap, by variant name */
export const VARIANTS: Record<string, Constants> = {
   // Ties, no shootouts; Jagr, Brodeur
   '2003-04': {
      SEASON: 20032004,
      YEAR: 2004,
      GAME: 2003020500,
      DATE: '2004-01-15',
      MONTH: '2004-01',
      SKATER: 8448208,
      GOALIE: 8455710,
      RETIRED: 8450070, // Bobby Orr
   },
   // No time on ice, no shot data
   '1990-91': {
      SEASON: 19901991,
      YEAR: 1991,
      GAME: 1990020500,
      DATE: '1991-01-15',
      MONTH: '1991-01',
      SKATER: 8448782, // Mario Lemieux
      GOALIE: 8451033, // Patrick Roy
      RETIRED: 8448000, // Gordie Howe
   },
   // 2025 Stanley Cup Final, game 1
   playoffs: {
      REG: 3,
      GAME: 2024030411,
      DATE: '2025-06-04',
      MONTH: '2025-06',
      SKATER: 8478550, // Artemi Panarin: undrafted
      GOALIE: 8479361, // Joseph Woll: few games
   },
   // An earlier edge season, other players
   '2021-22': {
      SEASON: 20212022,
      YEAR: 2022,
      GAME: 2021020500,
      DATE: '2022-01-15',
      MONTH: '2022-01',
      SKATER: 8478550,
      GOALIE: 8479361,
   },
};

/** checks.ts with constants swapped, written as an importable module */
function variantModule(name: string, constants: Constants): string {
   // `#/` imports don't resolve from node_modules/.cache
   let source = readFileSync(
      join(ROOT, 'scripts/drift/checks.ts'),
      'utf8',
   ).replaceAll("from '#/", `from '${ROOT}/src/`);
   for (const [key, value] of Object.entries(constants)) {
      const re = new RegExp(`^const ${key} = [^;]+;`, 'm');
      if (!re.test(source))
         throw new Error(`checks.ts has no const ${key}`);
      source = source.replace(
         re,
         `const ${key} = ${JSON.stringify(value)};`,
      );
   }
   mkdirSync(OUT_DIR, { recursive: true });
   const file = join(OUT_DIR, `${name.replace(/\W/g, '_')}.ts`);
   writeFileSync(file, source);
   return file;
}

async function runCheck(check: DriftCheck): Promise<Shape | string> {
   try {
      const result = await check.run();
      if (!result.success) return result.error.name;
      if (result.data === undefined || result.data === null) return 'empty';
      return shapeOf(result.data);
   } catch (error) {
      return error instanceof Error ? error.name : 'Error';
   }
}

async function main() {
   const [out, ...names] = process.argv.slice(2);
   if (!out) {
      console.error('Usage: scan.ts out.json [variant...]');
      process.exit(2);
   }
   config.logLevel = 'silent';
   config.timeout = 20_000;
   const chosen = names.length > 0 ? names : Object.keys(VARIANTS);
   const merged: Record<string, Shape> = {};
   const failures: Record<string, Record<string, number>> = {};
   for (const name of chosen) {
      const constants = VARIANTS[name];
      if (!constants) throw new Error(`Unknown variant: ${name}`);
      const { checks } = (await import(variantModule(name, constants))) as {
         checks: DriftCheck[];
      };
      let ok = 0;
      const failed: Record<string, number> = {};
      for (const check of checks) {
         if (check.expectError) continue;
         const got = await runCheck(check);
         if (typeof got === 'string') {
            failed[got] = (failed[got] ?? 0) + 1;
            continue;
         }
         ok++;
         const before = merged[check.name];
         merged[check.name] = before ? mergeShapes(before, got) : got;
      }
      failures[name] = failed;
      console.log(
         `${name}: ${ok} with data, failed ${JSON.stringify(failed)}`,
      );
   }
   writeFileSync(out, `${JSON.stringify(merged, null, 1)}\n`);
   console.log(`Wrote ${out}`);
}

if (import.meta.main) await main();

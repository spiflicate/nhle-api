/**
 * The drift check's history: what every run saw, kept so that questions
 * one run can't answer can be asked across many. Which fields are only
 * sometimes present (a check that should be `volatile`, or a field to
 * type as optional)? Which are sometimes null (a type missing
 * `| null`, #71)? Which haven't been seen for weeks (an API that
 * dropped them)? The drift issue and its reports can't say: they only
 * list differences from the baseline, and ignore `null`.
 *
 * A history directory (the `drift-data` branch in CI) holds
 *
 *    runs/<at>[-<runId>].json   one RunRecord per run
 *    shapes/<id>.json           each distinct shape once, by shapeId
 *
 * Most checks return the same shape day after day, so a run adds a few
 * kilobytes, not the whole baseline.
 */
import { createHash } from 'node:crypto';
import {
   existsSync,
   mkdirSync,
   readdirSync,
   readFileSync,
   writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { isExpected, type Shape } from './shape.ts';

/** How one check fared in one run */
export interface CheckObservation {
   status: string;
   detail?: string;
   volatile: boolean;
   /** shapeId of the response, when the check returned data */
   shape?: string;
}

export interface RunRecord {
   version: 1;
   /** ISO 8601 time the run started */
   at: string;
   /** GitHub Actions run id */
   runId?: string;
   /** Library commit the run checked */
   commit?: string;
   checks: Record<string, CheckObservation>;
}

export interface History {
   /** Oldest first */
   runs: RunRecord[];
   shapes: Map<string, Shape>;
}

/** Content address of a shape (its paths are already sorted) */
export function shapeId(shape: Shape): string {
   return createHash('sha256')
      .update(JSON.stringify(shape))
      .digest('hex')
      .slice(0, 16);
}

/** Write a run, and any of its shapes the directory doesn't have yet */
export function writeRun(
   dir: string,
   record: RunRecord,
   shapes: ReadonlyMap<string, Shape>,
): string {
   mkdirSync(join(dir, 'runs'), { recursive: true });
   mkdirSync(join(dir, 'shapes'), { recursive: true });
   for (const [id, shape] of shapes) {
      const path = join(dir, 'shapes', `${id}.json`);
      if (!existsSync(path)) {
         writeFileSync(path, `${JSON.stringify(shape, null, 1)}\n`);
      }
   }
   const stamp = record.at.replace(/[:.]/g, '').replace(/\d{3}Z$/, 'Z');
   const name = `${stamp}${record.runId ? `-${record.runId}` : ''}.json`;
   const path = join(dir, 'runs', name);
   writeFileSync(path, `${JSON.stringify(record, null, 1)}\n`);
   return path;
}

function readJson(path: string): unknown {
   return JSON.parse(readFileSync(path, 'utf8'));
}

/** Every run and shape in a history directory */
export function readHistory(dir: string): History {
   const list = (sub: string) =>
      existsSync(join(dir, sub))
         ? readdirSync(join(dir, sub))
              .filter((f) => f.endsWith('.json'))
              .sort()
         : [];
   const runs = list('runs')
      .map((f) => readJson(join(dir, 'runs', f)) as RunRecord)
      .sort((a, b) => a.at.localeCompare(b.at));
   const shapes = new Map<string, Shape>();
   for (const f of list('shapes')) {
      shapes.set(
         f.slice(0, -'.json'.length),
         readJson(join(dir, 'shapes', f)) as Shape,
      );
   }
   return { runs, shapes };
}

/** One path of one check, across the runs that returned data */
export interface PathStats {
   path: string;
   /** Runs the path was in */
   seen: number;
   /** Runs it was in or missing from (`isExpected`), so not those where its list was empty */
   of: number;
   /** Runs in which it was null at least once */
   null: number;
   /** Dates (YYYY-MM-DD) */
   firstSeen: string;
   lastSeen: string;
   /** Last run counted in `of` */
   lastExpected: string;
}

export interface CheckHistory {
   check: string;
   /** Runs that included the check */
   runs: number;
   statuses: Record<string, number>;
   volatile: boolean;
   /** Date of the last run that returned data */
   lastData?: string;
   /** Distinct shapes returned */
   distinctShapes: number;
   paths: PathStats[];
}

/** Statistics for one check across a history */
export function checkHistory(
   check: string,
   runs: readonly RunRecord[],
   shapes: ReadonlyMap<string, Shape>,
): CheckHistory {
   const statuses: Record<string, number> = {};
   const stats = new Map<string, PathStats>();
   const ids = new Set<string>();
   let count = 0;
   let volatile = false;
   let lastData: string | undefined;
   const withData: { day: string; shape: Shape }[] = [];
   for (const run of runs) {
      const o = run.checks[check];
      if (!o) continue;
      count++;
      volatile = o.volatile;
      statuses[o.status] = (statuses[o.status] ?? 0) + 1;
      const shape = o.shape === undefined ? undefined : shapes.get(o.shape);
      if (!shape || o.shape === undefined) continue;
      ids.add(o.shape);
      const day = run.at.slice(0, 10);
      withData.push({ day, shape });
      lastData = day;
      for (const [path, kinds] of Object.entries(shape)) {
         const s = stats.get(path) ?? {
            path,
            seen: 0,
            of: 0,
            null: 0,
            firstSeen: day,
            lastSeen: day,
            lastExpected: day,
         };
         s.seen++;
         if (kinds.split('|').includes('null')) s.null++;
         s.lastSeen = day;
         stats.set(path, s);
      }
   }
   for (const s of stats.values()) {
      for (const { day, shape } of withData) {
         if (!(s.path in shape) && !isExpected(s.path, shape)) continue;
         s.of++;
         s.lastExpected = day;
      }
   }
   return {
      check,
      runs: count,
      statuses,
      volatile,
      ...(lastData ? { lastData } : {}),
      distinctShapes: ids.size,
      paths: [...stats.values()].sort((a, b) =>
         a.path.localeCompare(b.path),
      ),
   };
}

/**
 * The drift history (scripts/drift/observations.ts): what each run of
 * the drift check records, and the per-path statistics read from it.
 */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
   checkHistory,
   type RunRecord,
   readHistory,
   shapeId,
   writeRun,
} from '../../scripts/drift/observations.ts';
import { type Shape, shapeOf } from '../../scripts/drift/shape.ts';
import { describeCheck } from '../../scripts/drift-history.ts';

function run(at: string, checks: RunRecord['checks']): RunRecord {
   return { version: 1, at, checks };
}

describe('shapeId', () => {
   test('is the same for equal shapes', () => {
      expect(shapeId(shapeOf({ a: 1 }))).toBe(shapeId(shapeOf({ a: 2 })));
      expect(shapeId(shapeOf({ a: 1 }))).not.toBe(
         shapeId(shapeOf({ a: 'x' })),
      );
   });
});

describe('writeRun and readHistory', () => {
   test('store each distinct shape once', () => {
      const dir = mkdtempSync(join(tmpdir(), 'drift-history-'));
      const shape = shapeOf({ a: 1 });
      const id = shapeId(shape);
      for (const at of ['2026-12-01T09:23:00Z', '2026-12-02T09:23:00Z']) {
         writeRun(
            dir,
            run(at, { c: { status: 'ok', volatile: false, shape: id } }),
            new Map([[id, shape]]),
         );
      }
      const history = readHistory(dir);
      expect(history.runs.map((r) => r.at)).toEqual([
         '2026-12-01T09:23:00Z',
         '2026-12-02T09:23:00Z',
      ]);
      expect([...history.shapes.keys()]).toEqual([id]);
   });
});

describe('checkHistory', () => {
   const shapes = new Map<string, Shape>();
   const add = (value: unknown) => {
      const shape = shapeOf(value);
      const id = shapeId(shape);
      shapes.set(id, shape);
      return id;
   };
   const runs = [
      run('2026-12-01T09:00:00Z', {
         c: {
            status: 'ok',
            volatile: false,
            shape: add({ pick: 3, clock: { on: true } }),
         },
      }),
      run('2026-12-02T09:00:00Z', {
         c: { status: 'ok', volatile: false, shape: add({ pick: null }) },
      }),
      run('2026-12-03T09:00:00Z', {
         c: { status: 'unavailable', volatile: false, detail: 'timeout' },
      }),
      run('2026-12-04T09:00:00Z', {
         c: { status: 'ok', volatile: false, shape: add({ pick: 1 }) },
      }),
   ];
   const h = checkHistory('c', runs, shapes);

   test('counts runs by status and the last one with data', () => {
      expect(h.runs).toBe(4);
      expect(h.statuses).toEqual({ ok: 3, unavailable: 1 });
      expect(h.lastData).toBe('2026-12-04');
   });

   test('counts each path against the runs its parent was in', () => {
      const byPath = new Map(h.paths.map((p) => [p.path, p]));
      expect(byPath.get('$.pick')).toEqual({
         path: '$.pick',
         seen: 3,
         of: 3,
         null: 1,
         firstSeen: '2026-12-01',
         lastSeen: '2026-12-04',
         lastExpected: '2026-12-04',
      });
      expect(byPath.get('$.clock')).toMatchObject({ seen: 1, of: 3 });
      // Under a parent seen once, a child seen once is always present
      expect(byPath.get('$.clock.on')).toMatchObject({ seen: 1, of: 1 });
   });

   describe('with data that comes and goes', () => {
      const day = (at: string, value: unknown) =>
         run(`${at}T09:00:00Z`, {
            c: { status: 'ok', volatile: false, shape: add(value) },
         });
      const history = checkHistory(
         'c',
         [
            day('2026-12-01', {
               games: [{ id: 1, tv: 'A' }],
               byId: { 8478402: { goals: 1 } },
               name: { default: 'a', fr: 'b' },
               clock: { on: true },
               old: 1,
            }),
            day('2026-12-02', {
               games: [{ id: 2 }],
               byId: {},
               name: { default: 'a' },
               clock: null,
            }),
            day('2026-12-30', {
               games: [],
               byId: {},
               name: { default: 'a' },
               clock: null,
            }),
         ],
         shapes,
      );
      const byPath = new Map(history.paths.map((p) => [p.path, p]));
      const report = describeCheck(history, 14, false).join('\n');

      test('an empty list or map, or no translation, is not missing', () => {
         for (const path of ['$.games[]', '$.byId.{id}', '$.name.{lang}']) {
            const p = byPath.get(path);
            expect(p?.seen).toBe(p?.of);
            expect(report).not.toContain(`\`${path}\``);
         }
      });

      test('fields under an empty list or a null are not expected', () => {
         expect(byPath.get('$.games[].id')).toMatchObject({
            seen: 2,
            of: 2,
            lastExpected: '2026-12-02',
         });
         expect(byPath.get('$.clock.on')).toMatchObject({ seen: 1, of: 1 });
         expect(report).not.toContain('`$.games[].id`');
         expect(report).not.toContain('`$.clock.on`');
      });

      test('still reports fields that are missing or gone', () => {
         expect(report).toContain('- `$.games[].tv` 1/2 (50%)');
         expect(report).toContain('- `$.old` last seen 2026-12-01');
      });
   });

   test('ignores runs without the check', () => {
      expect(checkHistory('other', runs, shapes).runs).toBe(0);
   });
});

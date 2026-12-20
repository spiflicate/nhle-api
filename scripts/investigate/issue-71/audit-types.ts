/**
 * Issue #71: find response fields the API sends as `null` whose
 * TypeScript types don't allow it.
 *
 *    bun scripts/investigate/issue-71/audit-types.ts [sources...] [--out report.md]
 *
 * Sources (any mix; default: the drift baseline):
 *    baseline              scripts/drift/baseline.json
 *    history:<dir>         every run in a drift-data history directory
 *    shapes:<file.json>    { [check]: Shape }, e.g. from scan.ts
 *
 * Each path whose kinds include `null` is looked up in the type the
 * drift check's function returns. Rather than read the types by hand,
 * this generates one type-level assertion per path and lets tsc judge
 * them: a copy of scripts/drift/checks.ts with its check lists made
 * `as const` (so each check keeps its own return type) and, per path,
 * the declared type at that path. The verdicts:
 *
 *    ok           the type allows null
 *    not-null     the type doesn't allow null: needs `| null`
 *    undeclared   the type has no such field (on at least one branch
 *                 of a union, no branch declares it)
 *    untyped      the type is `any` or `unknown` there
 *
 * Translations (`{lang}`) are skipped. Generated files go to
 * node_modules/.cache/issue-71, outside the project's typecheck.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readHistory } from '../../drift/observations.ts';
import type { Shape } from '../../drift/shape.ts';

const ROOT = join(import.meta.dir, '../../..');
const OUT_DIR = join(ROOT, 'node_modules/.cache/issue-71');

export type Verdict = 'ok' | 'not-null' | 'undeclared' | 'untyped';

export interface NullPath {
   check: string;
   path: string;
   /** Where null was seen: source labels */
   sources: string[];
}

/** `$.games[].homeTeam` → ['[]', ...] segments; undefined to skip */
export function segments(path: string): string[] | undefined {
   if (path.includes('{lang}')) return undefined;
   const out: string[] = [];
   const re = /\[\]|\.([^.[]+)/gy;
   re.lastIndex = 1; // after '$'
   for (let m = re.exec(path); m; m = re.exec(path)) {
      out.push(m[0] === '[]' ? '[]' : (m[1] ?? ''));
      if (re.lastIndex === path.length) return out;
   }
   return path === '$' ? out : undefined;
}

function nullPaths(
   shapes: Record<string, Shape>,
   label: string,
   into: Map<string, NullPath>,
) {
   for (const [check, shape] of Object.entries(shapes)) {
      for (const [path, kinds] of Object.entries(shape)) {
         if (!kinds.split('|').includes('null')) continue;
         const key = `${check}\u0000${path}`;
         const entry = into.get(key) ?? { check, path, sources: [] };
         if (!entry.sources.includes(label)) entry.sources.push(label);
         into.set(key, entry);
      }
   }
}

function load(sources: string[]): NullPath[] {
   const found = new Map<string, NullPath>();
   for (const source of sources) {
      if (source === 'baseline') {
         const file = join(ROOT, 'scripts/drift/baseline.json');
         nullPaths(
            JSON.parse(readFileSync(file, 'utf8')),
            'baseline',
            found,
         );
      } else if (source.startsWith('history:')) {
         const { runs, shapes } = readHistory(
            source.slice('history:'.length),
         );
         for (const run of runs) {
            const byCheck: Record<string, Shape> = {};
            for (const [check, o] of Object.entries(run.checks)) {
               const shape = o.shape && shapes.get(o.shape);
               if (shape) byCheck[check] = shape;
            }
            nullPaths(byCheck, 'history', found);
         }
      } else if (source.startsWith('shapes:')) {
         const file = source.slice('shapes:'.length);
         nullPaths(JSON.parse(readFileSync(file, 'utf8')), 'scan', found);
      } else {
         throw new Error(`Unknown source: ${source}`);
      }
   }
   return [...found.values()].sort(
      (a, b) =>
         a.check.localeCompare(b.check) || a.path.localeCompare(b.path),
   );
}

/** checks.ts with every check list `as const`, exporting them */
function typedChecks(): { source: string; lists: string[] } {
   const lines = readFileSync(
      join(ROOT, 'scripts/drift/checks.ts'),
      'utf8',
   ).split('\n');
   const lists: string[] = [];
   let open: string | undefined;
   const out = lines.map((line) => {
      const m = /^(export )?const (\w+): DriftCheck\[\] = \[$/.exec(line);
      if (m?.[2]) {
         open = m[2];
         if (open === 'checks') return `export const ${open} = [`;
         lists.push(open);
         return `export const ${open} = [`;
      }
      if (open && line === '];') {
         open = undefined;
         return '] as const;';
      }
      return line;
   });
   return { source: out.join('\n'), lists };
}

const PRELUDE = `
import * as c from './checks-typed.ts';

declare const MISSING: unique symbol;
type Missing = typeof MISSING;

type All = LISTS;
type DataOf<N extends string> =
   Extract<All, { readonly name: N }>['run'] extends () => Promise<infer R>
      ? DataIn<R>
      : never;
type DataIn<R> = R extends { success: true; data: infer D } ? D : never;

type Step<T, S> = T extends null | undefined
   ? never
   : S extends '[]'
     ? T extends readonly (infer E)[] ? E : Missing
     : S extends '{id}'
       ? T extends Record<string, infer V> ? V : Missing
       : S extends keyof T ? T[S] : Missing;

type At<T, P extends readonly string[]> = 0 extends 1 & T
   ? T
   : P extends readonly [infer H, ...infer R extends string[]]
     ? At<Step<T, H>, R>
     : T;

type Verdict<X> = 0 extends 1 & X
   ? 'untyped'
   : [X] extends [Missing]
     ? 'undeclared'
     : unknown extends X
       ? 'untyped'
       : Missing extends X
         ? 'undeclared'
         : null extends X ? 'ok' : 'not-null';

`;

function generate(paths: NullPath[]): {
   lineOf: Map<number, NullPath>;
   canary: number;
} {
   const { source, lists } = typedChecks();
   mkdirSync(OUT_DIR, { recursive: true });
   writeFileSync(join(OUT_DIR, 'checks-typed.ts'), source);
   const lines = PRELUDE.replace(
      'LISTS',
      lists.map((l) => `(typeof c.${l})[number]`).join(' | '),
   ).split('\n');
   const lineOf = new Map<number, NullPath>();
   // Must fail: if tsc doesn't report it, it didn't check the file
   lines.push(`export const canary: 'ok' = null as unknown as 'not-null';`);
   const canary = lines.length;
   paths.forEach((p, i) => {
      const segs = segments(p.path);
      if (!segs) return;
      lines.push(
         `export const v${i}: 'ok' = null as unknown as Verdict<At<DataOf<${JSON.stringify(p.check)}>, ${JSON.stringify(segs)}>>;`,
      );
      lineOf.set(lines.length, p);
   });
   const assertions = lines.join('\n');
   writeFileSync(join(OUT_DIR, 'assertions.ts'), `${assertions}\n`);
   writeFileSync(
      join(OUT_DIR, 'tsconfig.json'),
      JSON.stringify(
         {
            extends: join(ROOT, 'tsconfig.json'),
            include: [],
            files: ['assertions.ts'],
         },
         null,
         2,
      ),
   );
   return { lineOf, canary };
}

export interface Result extends NullPath {
   verdict: Verdict;
}

function judge(paths: NullPath[]): Result[] {
   const { lineOf, canary } = generate(paths);
   const tsc = spawnSync(
      'bunx',
      ['tsc', '--noEmit', '-p', join(OUT_DIR, 'tsconfig.json')],
      {
         cwd: ROOT,
         encoding: 'utf8',
      },
   );
   const verdicts = new Map<number, Verdict>();
   const other: string[] = [];
   for (const line of tsc.stdout.split('\n')) {
      const m =
         /assertions\.ts\((\d+),\d+\): error TS2322: Type '"([\w-]+)"' is not assignable/.exec(
            line,
         );
      if (m) verdicts.set(Number(m[1]), m[2] as Verdict);
      else if (line.includes('error TS')) other.push(line);
   }
   if (tsc.error || verdicts.get(canary) !== 'not-null') {
      throw new Error(
         `tsc didn't check the assertions (status ${tsc.status}): ${tsc.error ?? tsc.stderr.slice(0, 500)}`,
      );
   }
   verdicts.delete(canary);
   if (other.length > 0) {
      throw new Error(
         `tsc reported other errors:\n${other.slice(0, 20).join('\n')}`,
      );
   }
   return [...lineOf].map(([line, p]) => ({
      ...p,
      verdict: verdicts.get(line) ?? 'ok',
   }));
}

function report(results: Result[], sources: string[]): string {
   const count = (v: Verdict) =>
      results.filter((r) => r.verdict === v).length;
   const lines = [
      '# Issue #71: nullable fields vs their types',
      '',
      `Sources: ${sources.join(', ')}. ${results.length} paths seen as null: ${count('ok')} ok, ${count('not-null')} not-null, ${count('undeclared')} undeclared, ${count('untyped')} untyped.`,
   ];
   for (const v of ['not-null', 'undeclared', 'untyped'] as const) {
      const rows = results.filter((r) => r.verdict === v);
      if (rows.length === 0) continue;
      lines.push(
         '',
         `## ${v}`,
         '',
         '| Check | Path | Seen in |',
         '| --- | --- | --- |',
      );
      for (const r of rows)
         lines.push(
            `| \`${r.check}\` | \`${r.path}\` | ${r.sources.join(', ')} |`,
         );
   }
   return `${lines.join('\n')}\n`;
}

function main() {
   const args = process.argv.slice(2);
   const outAt = args.indexOf('--out');
   const outPath = outAt >= 0 ? args[outAt + 1] : undefined;
   const sources = args.filter(
      (a, i) => !a.startsWith('--') && (outAt < 0 || i !== outAt + 1),
   );
   const used = sources.length > 0 ? sources : ['baseline'];
   const text = report(judge(load(used)), used);
   if (outPath) writeFileSync(outPath, text);
   console.log(text);
}

if (import.meta.main) main();

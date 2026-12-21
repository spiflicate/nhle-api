/**
 * Summarize the drift check's history (see scripts/drift/observations.ts).
 *
 *    git fetch origin drift-data
 *    git worktree add ../nhle-api-worktrees/drift-data origin/drift-data
 *    bun run drift:history ../nhle-api-worktrees/drift-data
 *    bun run drift:history <dir> --check 'gc.player.v2.home'
 *    bun run drift:history <dir> --since 2027-01-01 --stale 14
 *
 * For each check it lists the fields that are only sometimes present
 * (counted against the runs that could have had them: an empty list says
 * nothing about its items' fields), the fields that are sometimes null,
 * and the fields missing for `--stale` days or more (default 14), and it
 * lists the checks that have stopped returning data. A check not marked
 * `volatile` with fields that come and go probably should be, or those
 * fields are optional. With `--check`, every path of that check is
 * listed.
 */
import {
   type CheckHistory,
   checkHistory,
   type PathStats,
   readHistory,
} from './drift/observations.ts';

function option(args: string[], name: string): string | undefined {
   const at = args.indexOf(name);
   return at >= 0 ? args[at + 1] : undefined;
}

function daysBetween(from: string, to: string): number {
   return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

function pct(n: number, of: number): string {
   return `${n}/${of} (${Math.round((100 * n) / of)}%)`;
}

export function describeCheck(
   h: CheckHistory,
   staleDays: number,
   all: boolean,
): string[] {
   const statuses = Object.entries(h.statuses)
      .map(([s, n]) => `${s} ${n}`)
      .join(', ');
   const head = `## \`${h.check}\`${h.volatile ? ' (volatile)' : ''}`;
   const summary = `${h.runs} runs: ${statuses}. ${h.distinctShapes} distinct shape${h.distinctShapes === 1 ? '' : 's'}.`;
   if (all) {
      return [
         head,
         '',
         summary,
         '',
         '| Path | Present | Null in | First seen | Last seen |',
         '| --- | --- | --- | --- | --- |',
         ...h.paths.map(
            (p) =>
               `| \`${p.path}\` | ${pct(p.seen, p.of)} | ${p.null} | ${p.firstSeen} | ${p.lastSeen} |`,
         ),
         '',
      ];
   }
   const stale = (p: PathStats) =>
      daysBetween(p.lastSeen, p.lastExpected) >= staleDays;
   const missing = h.paths.filter((p) => p.seen < p.of && !stale(p));
   const nullable = h.paths.filter((p) => p.null > 0);
   const gone = h.paths.filter(stale);
   if (missing.length + nullable.length + gone.length === 0) return [];
   const lines = [head, '', summary];
   if (missing.length > 0) {
      lines.push(
         '',
         h.volatile
            ? 'Sometimes missing:'
            : 'Sometimes missing (not volatile: mark the check volatile, or type these as optional):',
         ...missing.map((p) => `- \`${p.path}\` ${pct(p.seen, p.of)}`),
      );
   }
   if (gone.length > 0) {
      lines.push(
         '',
         `Missing for ${staleDays}+ days (removed? \`bun run drift --prune\`):`,
         ...gone.map((p) => `- \`${p.path}\` last seen ${p.lastSeen}`),
      );
   }
   if (nullable.length > 0) {
      lines.push(
         '',
         'Sometimes null (check that the type allows `null`):',
         ...nullable.map(
            (p) => `- \`${p.path}\` null in ${pct(p.null, p.seen)}`,
         ),
      );
   }
   lines.push('');
   return lines;
}

function main() {
   const args = process.argv.slice(2);
   const dir = args[0];
   if (!dir || dir.startsWith('--')) {
      console.error(
         'Usage: bun run drift:history <dir> [--check name] [--since YYYY-MM-DD] [--stale days]',
      );
      process.exit(2);
   }
   const only = option(args, '--check');
   const since = option(args, '--since');
   const staleDays = Number(option(args, '--stale') ?? 14);
   const history = readHistory(dir);
   const runs = since
      ? history.runs.filter((r) => r.at.slice(0, 10) >= since)
      : history.runs;
   if (runs.length === 0) {
      console.error(`No runs in ${dir}${since ? ` since ${since}` : ''}`);
      process.exit(1);
   }
   const first = runs[0]?.at.slice(0, 10) ?? '';
   const lastRun = runs.at(-1)?.at.slice(0, 10) ?? '';
   const names = only
      ? [only]
      : [...new Set(runs.flatMap((r) => Object.keys(r.checks)))].sort();
   const checks = names.map((n) => checkHistory(n, runs, history.shapes));

   const lines = [
      `# Drift history: ${runs.length} runs, ${first} to ${lastRun}`,
      '',
   ];
   const silent = checks.filter(
      (h) =>
         h.runs > 0 &&
         (h.lastData === undefined ||
            daysBetween(h.lastData, lastRun) >= staleDays),
   );
   const expected = (h: CheckHistory) =>
      Object.keys(h.statuses).every((s) => s === 'ok') &&
      h.distinctShapes === 0;
   const stopped = silent.filter((h) => !expected(h));
   if (stopped.length > 0) {
      lines.push(
         `## No data for ${staleDays}+ days`,
         '',
         ...stopped.map(
            (h) =>
               `- \`${h.check}\`: last data ${h.lastData ?? 'never'}; ${Object.entries(
                  h.statuses,
               )
                  .map(([s, n]) => `${s} ${n}`)
                  .join(', ')}`,
         ),
         '',
      );
   }
   const sections = checks.flatMap((h) =>
      describeCheck(h, staleDays, only !== undefined),
   );
   if (sections.length === 0 && stopped.length === 0) {
      lines.push('Every field of every check was present and never null.');
   }
   console.log([...lines, ...sections].join('\n'));
}

if (import.meta.main) main();

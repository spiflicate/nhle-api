/** Tiny tally helpers: per-metric, per-season counters with example games. */

interface Counter {
   n: number;
   hit: number;
}

const counters = new Map<string, Map<number, Counter>>();
const examples = new Map<string, string[]>();
const MAX_EXAMPLES = 40;

/** Count one observation of `metric` in `season`; `hit` marks the difference. */
export function tally(
   metric: string,
   season: number,
   hit: boolean,
   example?: string,
): void {
   let bySeason = counters.get(metric);
   if (!bySeason) {
      bySeason = new Map();
      counters.set(metric, bySeason);
   }
   let counter = bySeason.get(season);
   if (!counter) {
      counter = { n: 0, hit: 0 };
      bySeason.set(season, counter);
   }
   counter.n++;
   if (hit) {
      counter.hit++;
      if (example) {
         const list = examples.get(metric) ?? [];
         if (list.length < MAX_EXAMPLES && !list.includes(example)) {
            list.push(example);
            examples.set(metric, list);
         }
      }
   }
}

/** Add `amount` to a plain total (e.g. a sum of mismatched shots). */
export function add(
   metric: string,
   season: number,
   amount: number,
   example?: string,
): void {
   const counter = counters.get(metric)?.get(season);
   if (!counter) tally(metric, season, false);
   const entry = counters.get(metric)?.get(season);
   if (entry) {
      entry.hit += amount;
      entry.n = 0;
   }
   if (example && amount > 0) {
      const list = examples.get(metric) ?? [];
      if (list.length < MAX_EXAMPLES && !list.includes(example)) {
         list.push(example);
         examples.set(metric, list);
      }
   }
}

export function seasonLabel(season: number): string {
   return `${season}-${String(season + 1).slice(2)}`;
}

/** Markdown table of every metric whose name starts with `prefix`. */
export function table(prefix: string): string {
   const names = [...counters.keys()].filter((m) => m.startsWith(prefix));
   const seasons = new Set<number>();
   for (const name of names)
      for (const season of counters.get(name)?.keys() ?? [])
         seasons.add(season);
   const sorted = [...seasons].sort();
   const lines: string[] = [];
   lines.push(
      `| Season | ${names.map((n) => n.slice(prefix.length)).join(' | ')} |`,
   );
   lines.push(`|---|${names.map(() => '---').join('|')}|`);
   const totals = names.map(() => ({ n: 0, hit: 0 }));
   for (const season of sorted) {
      const cells = names.map((name, i) => {
         const c = counters.get(name)?.get(season);
         if (!c) return '';
         const t = totals[i];
         if (t) {
            t.n += c.n;
            t.hit += c.hit;
         }
         return c.n === 0 ? String(c.hit) : `${c.hit}/${c.n}`;
      });
      lines.push(`| ${seasonLabel(season)} | ${cells.join(' | ')} |`);
   }
   lines.push(
      `| **All** | ${totals
         .map((t) => (t.n === 0 ? String(t.hit) : `${t.hit}/${t.n}`))
         .join(' | ')} |`,
   );
   return lines.join('\n');
}

export function exampleList(prefix: string): string {
   return [...examples.entries()]
      .filter(([m]) => m.startsWith(prefix))
      .map(([m, list]) => `- ${m}: ${list.join(', ')}`)
      .join('\n');
}

export function metricNames(): string[] {
   return [...counters.keys()];
}

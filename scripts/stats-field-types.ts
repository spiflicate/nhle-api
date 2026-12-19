/**
 * Regenerate src/api/edge-stats/field-types.ts: whether each Stats API
 * report column that `factCayenneExp` can filter on (`/config`'s
 * `resultFilters`) holds whole numbers or decimals.
 *
 *    bun scripts/stats-field-types.ts
 *
 * The report endpoints truncate a fractional bound on a whole-number
 * column (`gamesPlayed>=20.5` acts as `>=20`) but compare decimals
 * exactly, and reject `>` and `<`; query.ts needs the column type to
 * rewrite those (docs/STATS_API_QUIRKS.md). `/config` gives no types, so
 * this reads them from the JSON of live rows: decimal columns are written
 * with a decimal point (`0.50000`), whole-number ones without.
 *
 * The type belongs to a report's column, not the field name
 * (`timeOnIcePerGame` is a decimal in skater `summary`, a whole number in
 * skater `penalties`), so each report is typed separately: sampled for a
 * regular season, the playoffs before it, per-game rows and 2003-04 (the
 * last season with ties). A column seen
 * with a decimal point in any sample is a decimal; decimal columns print
 * one even for whole values (`1290.0000`). Columns with no data keep their
 * previous type, or stay untyped (query.ts then leaves them alone).
 * The weekly discovery check (`bun run discover`) lists `resultFilters`
 * that have no type, which is the cue to run this again.
 *
 * The table is a workaround for the API, meant to be revisited: see "Why
 * the column-type table exists, and when to remove it" in
 * docs/STATS_API_QUIRKS.md.
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { StatFieldType } from '#/api/edge-stats/field-types.ts';

const OUT = join(
   import.meta.dir,
   '..',
   'src/api/edge-stats/field-types.ts',
);
const BASE = 'https://api.nhle.com/stats/rest/en';
const HEADERS = { 'User-Agent': 'nhle-api field types' };
const ENTITIES = {
   playerReportData: { path: 'skater', id: 'playerId' },
   goalieReportData: { path: 'goalie', id: 'playerId' },
   teamReportData: { path: 'team', id: 'teamId' },
} as const;

/** The season the samples come from: the last finished regular season */
const SEASON = 20252026;
const SAMPLES = [
   { gameType: 2, season: SEASON, isGame: false },
   { gameType: 3, season: SEASON - 10001, isGame: false },
   { gameType: 2, season: SEASON, isGame: true },
   // The last season with ties, so the `ties` columns have data
   { gameType: 2, season: 20032004, isGame: false },
];

interface ReportConfig {
   resultFilters?: string[];
}

async function get(url: string): Promise<string> {
   const response = await fetch(url, { headers: HEADERS });
   if (!response.ok) throw new Error(`${response.status} for ${url}`);
   return response.text();
}

/**
 * Number literals of every top-level row field, as written in the JSON.
 * Report rows are flat, so a regex over `"field":value` pairs is enough.
 */
function literals(body: string): Array<[field: string, literal: string]> {
   return [...body.matchAll(/"(\w+)":(-?\d+(?:\.\d+)?)(?=[,}])/g)].map(
      (m) => [m[1] as string, m[2] as string],
   );
}

type TypeMap = Record<string, StatFieldType>;

/** The types currently in field-types.ts, as `report -> field -> type` */
async function previousTypes(): Promise<Map<string, TypeMap>> {
   const out = new Map<string, TypeMap>();
   try {
      const mod = (await import('#/api/edge-stats/field-types.ts')) as {
         STAT_FIELD_TYPES?: Readonly<TypeMap>;
         STAT_FIELD_TYPE_EXCEPTIONS?: Readonly<
            Record<string, Readonly<TypeMap>>
         >;
         REPORT_FIELDS?: Readonly<Record<string, readonly string[]>>;
      };
      for (const [report, fields] of Object.entries(
         mod.REPORT_FIELDS ?? {},
      )) {
         const types: TypeMap = {};
         for (const field of fields) {
            const type =
               mod.STAT_FIELD_TYPE_EXCEPTIONS?.[report]?.[field] ??
               mod.STAT_FIELD_TYPES?.[field];
            if (type) types[field] = type;
         }
         out.set(report, types);
      }
   } catch {
      // first run
   }
   return out;
}

function sampleQuery(id: string, sample: (typeof SAMPLES)[number]): string {
   return new URLSearchParams({
      isAggregate: 'false',
      isGame: String(sample.isGame),
      sort: JSON.stringify([{ property: id, direction: 'ASC' }]),
      start: '0',
      limit: '100',
      cayenneExp: `gameTypeId=${sample.gameType} and seasonId<=${sample.season} and seasonId>=${sample.season}`,
   }).toString();
}

async function main(): Promise<void> {
   const config = JSON.parse(await get(`${BASE}/config`)) as Record<
      string,
      Record<string, Record<string, ReportConfig>> | undefined
   >;
   const previous = await previousTypes();

   /** report -> field -> type, for each report's `resultFilters` */
   const byReport = new Map<string, TypeMap>();
   const untyped: string[] = [];
   const untypedByReport: Record<string, string[]> = {};
   const modeConflicts: string[] = [];
   let maxDecimals = 0;

   for (const [key, { path, id }] of Object.entries(ENTITIES)) {
      const reports = config[key];
      if (!reports) throw new Error(`/config has no ${key}`);
      for (const [report, modes] of Object.entries(reports)) {
         const name = `${path}/${report}`;
         const filters = new Set<string>();
         for (const mode of Object.values(modes)) {
            for (const f of mode.resultFilters ?? []) filters.add(f);
         }
         if (filters.size === 0) continue;

         // field -> type seen, per sample mode (season rows / game rows)
         const seen = {
            season: new Map<string, StatFieldType>(),
            game: new Map<string, StatFieldType>(),
         };
         for (const sample of SAMPLES) {
            const body = await get(
               `${BASE}/${name}?${sampleQuery(id, sample)}`,
            );
            const into = sample.isGame ? seen.game : seen.season;
            for (const [field, literal] of literals(body)) {
               const decimals = literal.split('.')[1]?.length ?? 0;
               maxDecimals = Math.max(maxDecimals, decimals);
               if (decimals > 0) into.set(field, 'decimal');
               else if (!into.has(field)) into.set(field, 'integer');
            }
            await new Promise((resolve) => setTimeout(resolve, 150));
         }

         const types: TypeMap = {};
         for (const field of [...filters].sort()) {
            const s = seen.season.get(field);
            const g = seen.game.get(field);
            if (s && g && s !== g)
               modeConflicts.push(
                  `${name}.${field} (season ${s}, game ${g})`,
               );
            const now =
               s === 'decimal' || g === 'decimal' ? 'decimal' : (s ?? g);
            const before = previous.get(name)?.[field];
            const type =
               now === 'decimal' || before === 'decimal'
                  ? 'decimal'
                  : (now ?? before);
            if (type) types[field] = type;
            else {
               untyped.push(`${name}.${field}`);
               untypedByReport[name] = [
                  ...(untypedByReport[name] ?? []),
                  field,
               ];
            }
         }
         byReport.set(name, types);
      }
   }

   // One type per field (the most common), plus per-report exceptions
   const counts = new Map<string, Record<StatFieldType, number>>();
   for (const types of byReport.values()) {
      for (const [field, type] of Object.entries(types)) {
         const c = counts.get(field) ?? { integer: 0, decimal: 0 };
         c[type]++;
         counts.set(field, c);
      }
   }
   const defaults: TypeMap = {};
   for (const [field, c] of [...counts].sort(([a], [b]) =>
      a < b ? -1 : 1,
   )) {
      defaults[field] = c.decimal > c.integer ? 'decimal' : 'integer';
   }
   const exceptions: Record<string, TypeMap> = {};
   for (const [report, types] of [...byReport].sort(([a], [b]) =>
      a < b ? -1 : 1,
   )) {
      for (const [field, type] of Object.entries(types)) {
         if (defaults[field] === type) continue;
         exceptions[report] = { ...exceptions[report], [field]: type };
      }
   }

   const obj = (entries: Array<[string, string]>, indent: string) =>
      entries
         .map(
            ([k, v]) => `${indent}${/^\w+$/.test(k) ? k : `'${k}'`}: ${v},`,
         )
         .join('\n');
   const reportFields = [...byReport]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([report, types]): [string, string] => [
         report,
         `[${Object.keys(types)
            .map((f) => `'${f}'`)
            .join(', ')}]`,
      ]);

   writeFileSync(
      OUT,
      `/**
 * Whether each Stats API report column that \`factCayenneExp\` filters on
 * holds whole numbers or decimals. Generated from live rows by
 * scripts/stats-field-types.ts; run that rather than editing by hand.
 *
 * The type belongs to a report's column, not to the field name: e.g.
 * \`timeOnIcePerGame\` is a decimal in skater \`summary\` but a whole number
 * in skater \`penalties\`. Look a field up with \`statFieldType\`.
 *
 * Why this exists: the report endpoints reject \`>\`/\`<\` in
 * \`factCayenneExp\` and truncate fractional bounds on whole-number columns
 * (since December 2026), so query.ts needs column types to rewrite bounds
 * exactly, and \`/config\` publishes none. It is a workaround meant to be
 * revisited if the API changes; see "Why the column-type table exists, and
 * when to remove it" in docs/STATS_API_QUIRKS.md.
 */

export type StatFieldType = 'integer' | 'decimal';

/** Most decimal places a decimal column's value had when generated */
export const MAX_STAT_DECIMALS = ${maxDecimals};

/** The type of each field in most reports */
export const STAT_FIELD_TYPES: Readonly<Record<string, StatFieldType>> = {
${obj(
   Object.entries(defaults).map(([k, v]) => [k, `'${v}'`]),
   '   ',
)}
};

/** Reports (\`skater/penalties\`) whose column type differs from STAT_FIELD_TYPES */
export const STAT_FIELD_TYPE_EXCEPTIONS: Readonly<
   Record<string, Readonly<Record<string, StatFieldType>>>
> = {
${Object.entries(exceptions)
   .map(
      ([report, types]) =>
         `   '${report}': {\n${obj(
            Object.entries(types).map(([k, v]) => [k, `'${v}'`]),
            '      ',
         )}\n   },`,
   )
   .join('\n')}
};

/** The typed \`resultFilters\` of each report */
export const REPORT_FIELDS: Readonly<Record<string, readonly string[]>> = {
${obj(reportFields, '   ')}
};

/**
 * \`resultFilters\` that had no data to type them from (query.ts leaves
 * them alone). The discovery check lists any \`resultFilters\` in neither
 * REPORT_FIELDS nor here, meaning \`/config\` changed since generation.
 */
export const UNTYPED_STAT_FIELDS: Readonly<Record<string, readonly string[]>> = {
${obj(
   Object.entries(untypedByReport)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([report, fields]): [string, string] => [
         report,
         `[${fields.map((f) => `'${f}'`).join(', ')}]`,
      ]),
   '   ',
)}
};

/**
 * The type of a report's column, or undefined when the report doesn't
 * list it or it couldn't be typed.
 *
 * @param report - \`{skater|goalie|team}/{report}\`, e.g. \`'skater/summary'\`
 */
export function statFieldType(
   report: string,
   field: string,
): StatFieldType | undefined {
   if (!REPORT_FIELDS[report]?.includes(field)) return undefined;
   return STAT_FIELD_TYPE_EXCEPTIONS[report]?.[field] ?? STAT_FIELD_TYPES[field];
}
`,
   );

   execFileSync('bunx', ['biome', 'format', '--write', OUT], {
      stdio: 'ignore',
   });

   const total = [...byReport.values()].reduce(
      (n, t) => n + Object.keys(t).length,
      0,
   );
   console.log(
      `${byReport.size} reports, ${total} typed columns, ${Object.keys(defaults).length} fields, ${Object.values(exceptions).reduce((n, t) => n + Object.keys(t).length, 0)} exceptions; at most ${maxDecimals} decimal places`,
   );
   if (untyped.length)
      console.log(`untyped (no data): ${untyped.join(', ')}`);
   if (modeConflicts.length)
      console.log(
         `season/game type conflicts (typed as decimal): ${modeConflicts.join(', ')}`,
      );
}

await main();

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
 * How a type is inferred (each rule exists because of a way this went
 * wrong or could):
 *
 * - Per report, not per field name: `timeOnIcePerGame` is a decimal in
 *   skater `summary`, a whole number in skater `penalties`.
 * - Samples: the last finished regular season, the playoffs of the season
 *   before it, per-game rows (`isGame=true`) and 2003-04 (the last season
 *   with ties, so the `ties` columns have data). The seasons are derived
 *   from `componentSeason` at run time, so the script doesn't go stale.
 * - Decimal columns always print a decimal point, even for whole values
 *   (`1290.0000`), so a column seen with a decimal point in any sample is
 *   a decimal, and a column with data but no decimal point anywhere is a
 *   whole-number column. Season rows and game rows can disagree; the
 *   decimal wins (an integer rewrite of a decimal column would be wrong,
 *   the reverse only costs precision nobody has) and the conflict is
 *   printed.
 * - What a run observed beats what the file said before. A column that
 *   had data this run takes the type this run saw, so a column the NHL
 *   changes from decimal to integer is corrected, not kept decimal
 *   forever. Only a column with no data this run (an empty report, a
 *   stat no sampled season has) keeps its previous type, or stays untyped
 *   (query.ts then leaves it alone).
 * - Every column whose type changed against the previous file is printed
 *   (report, field, old -> new): check them when reviewing the diff.
 * - The table is rebuilt from `/config`, so a column or report that
 *   `/config`'s `resultFilters` no longer lists is dropped from the file.
 *
 * The weekly discovery check (`bun run discover`) lists `resultFilters`
 * that are in neither the typed nor the untyped table, which is the cue
 * to run this again.
 *
 * The table is a workaround for the API, meant to be revisited: see "Why
 * the column-type table exists, and when to remove it" in
 * docs/STATS_API_QUIRKS.md.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { StatFieldType } from '#/api/edge-stats/field-types.ts';
import {
   fetchStatsConfig,
   isRecord,
   type ReportEntity,
   resultFiltersFromConfig,
} from './discover/sources.ts';

const OUT = join(
   import.meta.dir,
   '..',
   'src/api/edge-stats/field-types.ts',
);
const BASE = 'https://api.nhle.com/stats/rest/en';
const HEADERS = { 'User-Agent': 'nhle-api field types' };

/** The column report rows are sorted by, per entity */
const ID_FIELD: Record<ReportEntity, string> = {
   skater: 'playerId',
   goalie: 'playerId',
   team: 'teamId',
};

/** One season's id is `startYear` then `startYear + 1`: 20252026 */
const SEASON_STEP = 10001;

export interface Sample {
   gameType: number;
   season: number;
   isGame: boolean;
}

export type TypeMap = Record<string, StatFieldType>;

/** Total order for sorting keys (a bare `a < b ? -1 : 1` never returns 0) */
export function compareKeys(a: string, b: string): number {
   return a < b ? -1 : a > b ? 1 : 0;
}

/** Sort `[key, value]` entries by key */
export function byKey(
   [a]: [string, unknown],
   [b]: [string, unknown],
): number {
   return compareKeys(a, b);
}

export function isStatFieldType(value: unknown): value is StatFieldType {
   return value === 'integer' || value === 'decimal';
}

/**
 * The seasons to sample, from `componentSeason`'s response
 * (`{data: [{seasonId, ...}]}`). Its newest `seasonId` is the season in
 * progress (or about to start), so the last finished regular season is the
 * one before it, and the playoffs sampled are the ones before that (the
 * newest playoffs are certainly over, but two seasons back keeps the
 * choice independent of whether the current playoffs have started).
 */
export function sampleSeasons(body: unknown): {
   regular: number;
   playoffs: number;
} {
   const rows = isRecord(body) ? body.data : undefined;
   if (!Array.isArray(rows) || rows.length === 0) {
      throw new Error('componentSeason has no data rows');
   }
   let current = 0;
   for (const row of rows) {
      const id = isRecord(row) ? row.seasonId : undefined;
      if (typeof id !== 'number' || !Number.isInteger(id)) {
         throw new Error('componentSeason row has no integer seasonId');
      }
      const start = Math.floor(id / 10000);
      if (id % 10000 !== start + 1) {
         throw new Error(`componentSeason seasonId ${id} is not YYYYYYYY`);
      }
      current = Math.max(current, id);
   }
   return {
      regular: current - SEASON_STEP,
      playoffs: current - 2 * SEASON_STEP,
   };
}

export function buildSamples(seasons: {
   regular: number;
   playoffs: number;
}): Sample[] {
   return [
      { gameType: 2, season: seasons.regular, isGame: false },
      { gameType: 3, season: seasons.playoffs, isGame: false },
      { gameType: 2, season: seasons.regular, isGame: true },
      // The last season with ties, so the `ties` columns have data
      { gameType: 2, season: 20032004, isGame: false },
   ];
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
export function literals(
   body: string,
): Array<[field: string, literal: string]> {
   return [...body.matchAll(/"(\w+)":(-?\d+(?:\.\d+)?)(?=[,}])/g)].map(
      (m) => [m[1] as string, m[2] as string],
   );
}

/**
 * Record what a sample's literals say about each column in `into`: a
 * decimal point anywhere makes it `decimal`, otherwise it's `integer`.
 * @returns the most decimal places seen
 */
export function observe(
   into: Map<string, StatFieldType>,
   found: Array<[field: string, literal: string]>,
): number {
   let maxDecimals = 0;
   for (const [field, literal] of found) {
      const decimals = literal.split('.')[1]?.length ?? 0;
      maxDecimals = Math.max(maxDecimals, decimals);
      if (decimals > 0) into.set(field, 'decimal');
      else if (!into.has(field)) into.set(field, 'integer');
   }
   return maxDecimals;
}

/** Season rows and game rows of one column combined: a decimal wins */
export function combineModes(
   season: StatFieldType | undefined,
   game: StatFieldType | undefined,
): StatFieldType | undefined {
   return season === 'decimal' || game === 'decimal'
      ? 'decimal'
      : (season ?? game);
}

/**
 * The type to write: what this run observed, else (no data this run) the
 * previous one. Never "decimal once, decimal forever": see the header.
 */
export function resolveType(
   observed: StatFieldType | undefined,
   before: StatFieldType | undefined,
): StatFieldType | undefined {
   return observed ?? before;
}

type PreviousExports = {
   STAT_FIELD_TYPES: Readonly<TypeMap>;
   STAT_FIELD_TYPE_EXCEPTIONS: Readonly<Record<string, Readonly<TypeMap>>>;
   REPORT_FIELDS: Readonly<Record<string, readonly string[]>>;
};

function isTypeMap(value: unknown): value is TypeMap {
   return isRecord(value) && Object.values(value).every(isStatFieldType);
}

/** Check the exports of an existing field-types.ts have the expected shape */
export function isPreviousExports(mod: unknown): mod is PreviousExports {
   if (!isRecord(mod)) return false;
   const { STAT_FIELD_TYPES, STAT_FIELD_TYPE_EXCEPTIONS, REPORT_FIELDS } =
      mod;
   return (
      isTypeMap(STAT_FIELD_TYPES) &&
      isRecord(STAT_FIELD_TYPE_EXCEPTIONS) &&
      Object.values(STAT_FIELD_TYPE_EXCEPTIONS).every(isTypeMap) &&
      isRecord(REPORT_FIELDS) &&
      Object.values(REPORT_FIELDS).every(
         (fields) =>
            Array.isArray(fields) &&
            fields.every((f) => typeof f === 'string'),
      )
   );
}

/** The types in a field-types.ts's exports, as `report -> field -> type` */
export function previousTypesOf(mod: unknown): Map<string, TypeMap> {
   if (!isPreviousExports(mod)) {
      throw new Error(
         'field-types.ts does not export STAT_FIELD_TYPES, STAT_FIELD_TYPE_EXCEPTIONS and REPORT_FIELDS in the expected shape',
      );
   }
   const out = new Map<string, TypeMap>();
   for (const [report, fields] of Object.entries(mod.REPORT_FIELDS)) {
      const types: TypeMap = {};
      for (const field of fields) {
         const type =
            mod.STAT_FIELD_TYPE_EXCEPTIONS[report]?.[field] ??
            mod.STAT_FIELD_TYPES[field];
         if (type) types[field] = type;
      }
      out.set(report, types);
   }
   return out;
}

/**
 * The types currently in field-types.ts. Only a missing file (the first
 * run) is tolerated; a file that fails to import or has the wrong shape
 * throws, so a broken file isn't silently regenerated from nothing.
 */
async function previousTypes(): Promise<Map<string, TypeMap>> {
   if (!existsSync(OUT)) return new Map();
   return previousTypesOf(await import('#/api/edge-stats/field-types.ts'));
}

function sampleQuery(id: string, sample: Sample): string {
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
   const config = await fetchStatsConfig();
   const filtersByReport = resultFiltersFromConfig(config);
   const samples = buildSamples(
      sampleSeasons(JSON.parse(await get(`${BASE}/componentSeason`))),
   );
   console.log(
      `sampling ${samples.map((x) => `${x.isGame ? 'game ' : ''}type ${x.gameType} ${x.season}`).join(', ')}`,
   );
   const previous = await previousTypes();

   /** report -> field -> type, for each report's `resultFilters` */
   const byReport = new Map<string, TypeMap>();
   const untyped: string[] = [];
   const untypedByReport: Record<string, string[]> = {};
   const modeConflicts: string[] = [];
   const changes: string[] = [];
   let maxDecimals = 0;

   for (const [name, fields] of Object.entries(filtersByReport)) {
      if (fields.length === 0) continue;
      const entity = name.slice(0, name.indexOf('/')) as ReportEntity;
      const id = ID_FIELD[entity];

      // field -> type seen, per sample mode (season rows / game rows)
      const seen = {
         season: new Map<string, StatFieldType>(),
         game: new Map<string, StatFieldType>(),
      };
      for (const sample of samples) {
         const body = await get(
            `${BASE}/${name}?${sampleQuery(id, sample)}`,
         );
         maxDecimals = Math.max(
            maxDecimals,
            observe(
               sample.isGame ? seen.game : seen.season,
               literals(body),
            ),
         );
         await new Promise((resolve) => setTimeout(resolve, 150));
      }

      const types: TypeMap = {};
      for (const field of fields) {
         const s = seen.season.get(field);
         const g = seen.game.get(field);
         if (s && g && s !== g)
            modeConflicts.push(`${name}.${field} (season ${s}, game ${g})`);
         const before = previous.get(name)?.[field];
         const type = resolveType(combineModes(s, g), before);
         if (type) {
            types[field] = type;
            if (before && before !== type)
               changes.push(`${name}.${field}: ${before} -> ${type}`);
         } else {
            untyped.push(`${name}.${field}`);
            untypedByReport[name] = [
               ...(untypedByReport[name] ?? []),
               field,
            ];
         }
      }
      byReport.set(name, types);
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
   for (const [field, c] of [...counts].sort(byKey)) {
      defaults[field] = c.decimal > c.integer ? 'decimal' : 'integer';
   }
   const exceptions: Record<string, TypeMap> = {};
   for (const [report, types] of [...byReport].sort(byKey)) {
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
      .sort(byKey)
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
      .sort(byKey)
      .map(([report, fields]): [string, string] => [
         report,
         `[${fields.map((f) => `'${f}'`).join(', ')}]`,
      ]),
   '   ',
)}
};

/** Whether a report's column is listed in this table, typed or not */
export function isKnownStatField(report: string, field: string): boolean {
   return (
      (REPORT_FIELDS[report]?.includes(field) ?? false) ||
      (UNTYPED_STAT_FIELDS[report]?.includes(field) ?? false)
   );
}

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
   if (changes.length)
      console.log(
         `types changed since the previous file (check the diff):\n  ${changes.join('\n  ')}`,
      );
   if (modeConflicts.length)
      console.log(
         `season/game type conflicts (typed as decimal): ${modeConflicts.join(', ')}`,
      );
}

if (import.meta.main) await main();

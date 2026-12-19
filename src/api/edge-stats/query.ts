/**
 * Query parameter helpers shared by the Stats API report functions.
 *
 * Since December 2026 the report endpoints (`/{skater,goalie,team}/{report}`)
 * only answer requests shaped like the ones nhl.com sends, and reject
 * anything else with HTTP 400 `Unsupported request (<RULE>)`:
 *
 * - `cayenneExp` must hold a season range (`seasonId<=X and seasonId>=Y`) or
 *   a `gameDate` range; `seasonId=X` is rejected (SEASON, MISSING_RANGE).
 * - Its conditions must be joined with lower-case ` and `, written without
 *   spaces around the operator, with double-quoted strings, and sorted by
 *   field name, `<=` before `>=` (CANONICAL_ORDER, CANONICAL). `or`, groups,
 *   `in` and `!=` are rejected (OPERATOR).
 * - `isAggregate`, `isGame`, `sort`, `start` and `limit` are all required,
 *   and no other parameter but `factCayenneExp` is allowed (PARAM).
 * - `sort` must be a JSON array with upper-case directions that includes the
 *   row id: `playerId`, `teamId`, or `franchiseId` for aggregated team
 *   reports (SORT).
 * - `limit` must be 1-100 and `start` a multiple of it (PAGINATION).
 * - `playerId`, `gameId` and `teamId` filters are rejected
 *   (GAME_OR_PLAYER_ID, TEAM); filter teams by `franchiseId`.
 * - Values must match their field's type: numbers unquoted, strings quoted
 *   (`isRookie="1"`) (VALUE).
 * - `factCayenneExp` (stat thresholds) takes `=`, `<=` and `>=` without
 *   spaces; `<` and `>` are rejected (FACT_FILTER). A fractional bound on a
 *   whole-number column is truncated (`gamesPlayed>=20.5` acts as `>=20`).
 *
 * `reportParams` rewrites the caller's parameters into that shape where it
 * can, so `seasonId=20242025 and gameTypeId=2` and `sort: 'points'` keep
 * working. docs/STATS_API_QUIRKS.md lists every rule, with the error each
 * one gives and whether the library handles it.
 */
import { buildCayenneExp } from '#/utils/cayenne-query-builder.ts';
import { MAX_STAT_DECIMALS, statFieldType } from './field-types.ts';
import type {
   StatsFilters,
   StatsPagination,
   StatsQueryParams,
   StatsSorting,
} from './types.ts';

/** Which kind of report a request is for; decides the sort id field */
export type ReportKind = 'skater' | 'goalie' | 'team';

/** Largest page the report endpoints return */
export const REPORT_PAGE_SIZE = 100;

/** Query string the report endpoints accept */
export interface ReportQuery extends Record<string, unknown> {
   cayenneExp: string;
   isAggregate: boolean;
   isGame: boolean;
   sort: string;
   start: number;
   limit: number;
}

interface Condition {
   field: string;
   operator: string;
   /** The value as sent; empty for conditions kept as written */
   value: string;
   /** The whole condition, for ones that couldn't be parsed (`in`, `like`) */
   raw?: string;
}

const CONDITION = /^([A-Za-z_][\w.]*)\s*(<=|>=|!=|=|<|>)\s*(.+)$/;
const NUMBER = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/;

/**
 * Value types of the `cayenneExp` filter fields the report endpoints
 * accept (docs/STATS_API_QUIRKS.md). Values must match: numbers unquoted,
 * strings double-quoted, or the request fails with VALUE. `isRookie` is a
 * string field (`"1"`) even though its values look like numbers.
 */
const FILTER_FIELD_TYPES: Readonly<Record<string, 'number' | 'string'>> = {
   birthStateProvinceCode: 'string',
   decision: 'string',
   draftRound: 'number',
   draftYear: 'number',
   franchiseId: 'number',
   gameDate: 'string',
   gameTypeId: 'number',
   homeRoad: 'string',
   isRookie: 'string',
   nationalityCode: 'string',
   opponentFranchiseId: 'number',
   positionCode: 'string',
   seasonId: 'number',
   shootsCatches: 'string',
};

/** Split on ` and ` outside quoted values */
function splitAnd(exp: string): string[] {
   const parts: string[] = [];
   let quote: string | null = null;
   let start = 0;
   for (let i = 0; i < exp.length; i++) {
      const ch = exp[i];
      if (quote) {
         if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
         quote = ch;
      } else if (/\s/.test(ch ?? '')) {
         const match = /^\s+and\s+/i.exec(exp.slice(i));
         if (match) {
            parts.push(exp.slice(start, i));
            i += match[0].length - 1;
            start = i + 1;
         }
      }
   }
   parts.push(exp.slice(start));
   return parts.map((part) => part.trim()).filter((part) => part !== '');
}

function parseCondition(part: string): Condition {
   const match = CONDITION.exec(part);
   if (!match) {
      // e.g. `in` or `like`: keep the text, order by its leading field
      const field = /^[\w.]+/.exec(part)?.[0] ?? part;
      return { field, operator: '', value: '', raw: part };
   }
   const [, field = '', operator = '', value = ''] = match;
   return { field, operator, value: doubleQuoted(value.trim()) };
}

/** The endpoints only accept double-quoted strings (`'C'` is rejected) */
function doubleQuoted(value: string): string {
   const single = /^'([^'"]*)'$/.exec(value);
   return single ? `"${single[1]}"` : value;
}

/** Quote or unquote a filter value to the type its field needs */
function typedValue(field: string, value: string): string {
   const quoted = /^"([^"]*)"$/.exec(value);
   const type = FILTER_FIELD_TYPES[field];
   if (type === 'number' && quoted && NUMBER.test(quoted[1] ?? '')) {
      return quoted[1] ?? value;
   }
   if (!quoted && (type === 'string' || !NUMBER.test(value))) {
      return `"${value}"`;
   }
   return value;
}

function text(c: Condition): string {
   return c.raw ?? `${c.field}${c.operator}${c.value}`;
}

function compare(a: string, b: string): number {
   if (a < b) return -1;
   return a > b ? 1 : 0;
}

/** Parse, rewrite, sort and join an `and`-only expression */
function canonical(
   exp: string,
   rewrite: (condition: Condition) => Condition[],
): string {
   const trimmed = exp.trim();
   if (trimmed === '') return '';
   if (/[()]/.test(trimmed) || /\sor\s/i.test(trimmed)) return trimmed;

   const seen = new Set<string>();
   return splitAnd(trimmed)
      .map(parseCondition)
      .flatMap((c) => (c.raw === undefined ? rewrite(c) : [c]))
      .sort(
         (a, b) =>
            compare(a.field, b.field) || compare(a.operator, b.operator),
      )
      .map(text)
      .filter((t) => !seen.has(t) && seen.add(t))
      .join(' and ');
}

/**
 * Rewrite a cayenne expression into the canonical form the report
 * endpoints accept: `seasonId=X` becomes `seasonId<=X and seasonId>=X`,
 * spaces around operators go, values get the quoting their field needs
 * (`positionCode=C` → `positionCode="C"`, `isRookie=1` →
 * `isRookie="1"`), and conditions are sorted by field name with `<=`
 * before `>=`.
 *
 * Expressions with `or` or parentheses are returned unchanged; the
 * endpoints reject them anyway.
 *
 * @example
 * canonicalCayenneExp('seasonId=20242025 and gameTypeId=2')
 * // 'gameTypeId=2 and seasonId<=20242025 and seasonId>=20242025'
 */
export function canonicalCayenneExp(exp: string): string {
   return canonical(exp, (c) => {
      const value = typedValue(c.field, c.value);
      if (c.field === 'seasonId' && c.operator === '=') {
         return [
            { field: c.field, operator: '<=', value },
            { field: c.field, operator: '>=', value },
         ];
      }
      return [{ ...c, value }];
   });
}

/** Parse a decimal string into an integer scaled by 10^places */
function scaled(value: string, places: number): bigint {
   const negative = value.startsWith('-');
   const [whole = '', fraction = ''] = value.replace('-', '').split('.');
   const digits = BigInt(`${whole || '0'}${fraction.padEnd(places, '0')}`);
   return negative ? -digits : digits;
}

/** Format an integer scaled by 10^places as a decimal string */
function unscaled(value: bigint, places: number): string {
   const sign = value < 0n ? '-' : '';
   const digits = (value < 0n ? -value : value)
      .toString()
      .padStart(places + 1, '0');
   const whole = digits.slice(0, digits.length - places);
   const fraction = digits.slice(digits.length - places).replace(/0+$/, '');
   return `${sign}${whole}${fraction ? `.${fraction}` : ''}`;
}

function decimalPlaces(value: string): number {
   return value.split('.')[1]?.length ?? 0;
}

/** Round a decimal string down (-1) or up (+1) to a whole number */
function toWhole(value: string, direction: -1 | 1): bigint {
   const places = decimalPlaces(value);
   const n = scaled(value, places);
   const unit = 10n ** BigInt(places);
   let whole = n / unit; // truncates toward zero
   if (whole * unit !== n) {
      if (direction === 1 && n > 0n) whole += 1n;
      if (direction === -1 && n < 0n) whole -= 1n;
   }
   return whole;
}

/**
 * Rewrite one `factCayenneExp` condition so the endpoint compares what
 * was asked. The endpoints reject `>` and `<`, and truncate a fractional
 * bound on a whole-number column (`gamesPlayed>=20.5` acts as `>=20`):
 *
 * - whole-number column: `>x` → `>=floor(x)+1`, `<x` → `<=ceil(x)-1`,
 *   `>=x` → `>=ceil(x)`, `<=x` → `<=floor(x)`
 * - decimal column: `>x` → `>=x+step`, `<x` → `<=x-step`, with `step`
 *   finer than any stored value, so no value falls between the two
 *
 * Columns without a known type are left as written.
 *
 * This and field-types.ts are a workaround meant to be revisited if the
 * API accepts `>`/`<` again; see "Why the column-type table exists, and
 * when to remove it" in docs/STATS_API_QUIRKS.md.
 */
function factCondition(
   c: Condition,
   report: string | undefined,
): Condition {
   if (!report || !NUMBER.test(c.value)) return c;
   const type = statFieldType(report, c.field);
   const { field, operator, value } = c;
   if (type === 'integer') {
      if (operator === '>' || operator === '>=') {
         const bound =
            operator === '>' ? toWhole(value, -1) + 1n : toWhole(value, 1);
         return { field, operator: '>=', value: bound.toString() };
      }
      if (operator === '<' || operator === '<=') {
         const bound =
            operator === '<' ? toWhole(value, 1) - 1n : toWhole(value, -1);
         return { field, operator: '<=', value: bound.toString() };
      }
   }
   if (type === 'decimal' && (operator === '>' || operator === '<')) {
      const places = Math.max(MAX_STAT_DECIMALS + 3, decimalPlaces(value));
      const step = operator === '>' ? 1n : -1n;
      return {
         field,
         operator: `${operator}=`,
         value: unscaled(scaled(value, places) + step, places),
      };
   }
   return c;
}

/**
 * Rewrite a `factCayenneExp` for a report: spaces around operators go,
 * and `>`, `<` and fractional bounds on whole-number columns are turned
 * into the `>=`/`<=` bounds that select the same rows (see
 * `factCondition`), using the column types in field-types.ts.
 *
 * @param report - `{skater|goalie|team}/{report}`, e.g. `'skater/summary'`
 *
 * @example
 * canonicalFactCayenneExp('gamesPlayed>20', 'goalie/summary')
 * // 'gamesPlayed>=21'
 */
export function canonicalFactCayenneExp(
   exp: string,
   report?: string,
): string {
   return canonical(exp, (c) => [factCondition(c, report)]);
}

interface SortItem {
   property: string;
   direction: 'ASC' | 'DESC';
}

function isSortList(
   value: unknown,
): value is Array<Record<string, unknown>> {
   return (
      Array.isArray(value) &&
      value.every((item) => typeof item === 'object' && item !== null)
   );
}

function direction(value: unknown): 'ASC' | 'DESC' {
   return String(value).toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
}

/**
 * Build the JSON `sort` the report endpoints require from a field name
 * (with `dir`) or a JSON array, adding the row id as the final key.
 *
 * @param sort - A field name, or a JSON array of `{property, direction}`
 * @param dir - Direction for a plain field name (default 'asc')
 * @param idField - The row id the endpoint requires in every sort
 */
export function reportSort(
   sort: string | undefined,
   dir: string | undefined,
   idField: string,
): string {
   let items: SortItem[] = [];
   const trimmed = sort?.trim() ?? '';
   if (trimmed.startsWith('[')) {
      let parsed: unknown;
      try {
         parsed = JSON.parse(trimmed);
      } catch {
         return trimmed;
      }
      if (!isSortList(parsed)) return trimmed;
      items = parsed.map((item) => ({
         property: String(item.property),
         direction: direction(item.direction),
      }));
   } else if (trimmed !== '') {
      items = [{ property: trimmed, direction: direction(dir) }];
   }

   const seen = new Set<string>();
   items = items.filter(
      ({ property }) => !seen.has(property) && seen.add(property),
   );
   if (!seen.has(idField))
      items.push({ property: idField, direction: 'ASC' });
   return JSON.stringify(items);
}

/** The id field a report's sort must include */
export function reportIdField(
   kind: ReportKind,
   isAggregate: boolean,
): string {
   if (kind !== 'team') return 'playerId';
   return isAggregate ? 'franchiseId' : 'teamId';
}

/**
 * Rewrite report parameters into the shape the report endpoints accept.
 * `dir` is folded into `sort`; `limit` defaults to 100 and `start` to 0,
 * since the endpoints require both. Other limits are sent as given.
 */
export function reportParams(
   params: StatsQueryParams = {},
   kind: ReportKind = 'skater',
   report?: string,
): ReportQuery {
   const {
      cayenneExp,
      factCayenneExp,
      sort,
      dir,
      isAggregate,
      isGame,
      start,
      limit,
      ...rest
   } = params;
   const aggregate = isAggregate ?? false;
   return {
      ...rest,
      ...(factCayenneExp === undefined
         ? {}
         : {
              factCayenneExp: canonicalFactCayenneExp(
                 factCayenneExp,
                 report === undefined ? undefined : `${kind}/${report}`,
              ),
           }),
      cayenneExp: canonicalCayenneExp(cayenneExp ?? ''),
      isAggregate: aggregate,
      isGame: isGame ?? false,
      sort: reportSort(sort, dir, reportIdField(kind, aggregate)),
      start: start ?? 0,
      limit: limit ?? REPORT_PAGE_SIZE,
   };
}

/** Turn the convenience filters, sorting and pagination into query params */
export function filterParams(
   filters: StatsFilters = {},
   sorting: StatsSorting = {},
   pagination: StatsPagination = {},
): StatsQueryParams {
   const conditions: Record<string, string | number> = {};
   for (const [field, value] of Object.entries(filters)) {
      if (value !== undefined && value !== '') conditions[field] = value;
   }

   const params: StatsQueryParams = {
      cayenneExp: buildCayenneExp(conditions),
   };
   if (sorting.sortBy) params.sort = sorting.sortBy;
   if (sorting.direction) params.dir = sorting.direction;
   if (pagination.limit !== undefined) params.limit = pagination.limit;
   if (pagination.start !== undefined) params.start = pagination.start;
   return params;
}

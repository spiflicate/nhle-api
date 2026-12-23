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
 *   whole-number column is truncated toward zero (`gamesPlayed>=20.5` acts
 *   as `>=20`, `plusMinus<=-2.8` as `<=-2`).
 *
 * `reportParams` rewrites the caller's parameters into that shape where it
 * can, so `seasonId=20242025 and gameTypeId=2` and `sort: 'points'` keep
 * working. docs/STATS_API_QUIRKS.md lists every rule, with the error each
 * one gives and whether the library handles it.
 */
import { ValidationError } from '#/errors/index.ts';
import { buildCayenneExp } from '#/utils/cayenne-query-builder.ts';
import {
   ceilToInteger,
   decimalPlaces,
   floorToInteger,
   fromScaledInteger,
   hasFraction,
   toScaledInteger,
} from './decimal.ts';
import { MAX_STAT_DECIMALS, statFieldType } from './field-types.ts';
import type {
   StatsFilters,
   StatsPagination,
   StatsQueryParams,
   StatsSorting,
} from './types.ts';

/** Which kind of report a request is for; decides the sort id field */
export type ReportKind = 'skater' | 'goalie' | 'team';

/**
 * A report as `field-types.ts` keys it: `'skater/summary'`. Build one with
 * `reportRef`.
 */
export type ReportRef = `${ReportKind}/${string}`;

export function reportRef(kind: ReportKind, report: string): ReportRef {
   return `${kind}/${report}`;
}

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

type Operator = '<=' | '>=' | '!=' | '=' | '<' | '>';

interface Condition {
   field: string;
   /** `''` for a condition that couldn't be parsed (see `raw`) */
   operator: Operator | '';
   /** The value as sent; empty for conditions kept as written */
   value: string;
   /**
    * The whole condition, for ones that couldn't be parsed (`in`, `like`).
    * Kept in the expression as written, so the endpoint answers with its
    * own OPERATOR error instead of the library silently dropping the
    * condition and returning rows the caller didn't ask for.
    */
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
   return {
      field,
      operator: operator as Operator,
      value: doubleQuoted(value.trim()),
   };
}

/** The endpoints only accept double-quoted strings (`'C'` is rejected) */
function doubleQuoted(value: string): string {
   const single = /^'([^'"]*)'$/.exec(value);
   return single ? `"${single[1]}"` : value;
}

/**
 * Quote or unquote a filter value to the type its field needs (VALUE rule:
 * numbers unquoted, strings double-quoted).
 *
 * For a field not in `FILTER_FIELD_TYPES`, a non-numeric unquoted value is
 * quoted. Why this guess is safe: live probing (2026-12-18) showed the
 * report endpoints reject every unquoted non-numeric value with VALUE
 * (`nationalityCode=CAN`, `positionCode=C`, `homeRoad=H`, `isRookie=true`),
 * so quoting can only turn a request that was certain to be rejected into
 * a valid one, or into the same rejection. It never changes the meaning of
 * a request that would have worked. Numeric values of unknown fields are
 * left alone, because they may be numbers or numeric strings and we can't
 * tell which. See docs/STATS_API_QUIRKS.md (VALUE).
 */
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

function conditionText(c: Condition): string {
   return c.raw ?? `${c.field}${c.operator}${c.value}`;
}

function compare(a: string, b: string): number {
   if (a < b) return -1;
   return a > b ? 1 : 0;
}

/**
 * The operators outside quoted values that no report accepts (`or`, `in`
 * and groups), in the order they appear. Quoted values may contain them
 * (`skaterFullName="Jack or Jill"`, `teamFullName="X (Y)"`) and must not
 * stop the rewriting.
 */
function rejectedOperators(exp: string): string[] {
   const found: string[] = [];
   let quote: string | null = null;
   let inList = false;
   for (let i = 0; i < exp.length; i++) {
      const ch = exp[i] ?? '';
      if (quote) {
         if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
         quote = ch;
      } else if (ch === '(') {
         inList = /\sin\s*$/i.test(exp.slice(0, i));
         found.push(inList ? '`in`' : 'parentheses');
      } else if (ch === ')') {
         if (!inList) found.push('parentheses');
         inList = false;
      } else if (
         /[\s)]/.test(exp[i - 1] ?? '') &&
         /^or[\s(]/i.test(exp.slice(i))
      ) {
         found.push('`or`');
      }
   }
   return unique(found);
}

/**
 * Split an `and`-only expression into conditions. `null` for an expression
 * with `or` or groups: the endpoints reject those (OPERATOR) and there is
 * no way to rewrite them without changing what they mean. In `cayenneExp`,
 * `cayenneOperatorError` refuses them before any request.
 */
function parseConditions(exp: string): Condition[] | null {
   if (rejectedOperators(exp).length) return null;
   return splitAnd(exp).map(parseCondition);
}

function unique<T>(items: T[]): T[] {
   return [...new Set(items)];
}

/**
 * Parse, rewrite, sort and join an `and`-only expression. Sorting is the
 * CANONICAL_ORDER rule (`cayenneExp` must be ordered by field, `<=` before
 * `>=`); duplicates are dropped because rewriting can produce repeats.
 */
function rewriteConditions(
   exp: string,
   rewrite: (condition: Condition) => Condition[],
): string {
   const trimmed = exp.trim();
   if (trimmed === '') return '';
   const conditions = parseConditions(trimmed);
   if (conditions === null) return trimmed;

   return unique(
      conditions
         .flatMap((c) => (c.raw === undefined ? rewrite(c) : [c]))
         .sort(
            (a, b) =>
               compare(a.field, b.field) || compare(a.operator, b.operator),
         )
         .map(conditionText),
   ).join(' and ');
}

/**
 * Rewrite a cayenne expression into the canonical form the report
 * endpoints accept: `seasonId=X` becomes `seasonId<=X and seasonId>=X`,
 * spaces around operators go, values get the quoting their field needs
 * (`positionCode=C` → `positionCode="C"`, `isRookie=1` →
 * `isRookie="1"`), and conditions are sorted by field name with `<=`
 * before `>=`.
 *
 * Expressions with `or` or parentheses outside quoted values are
 * returned unchanged; `getStats` refuses them (`cayenneOperatorError`).
 *
 * @example
 * canonicalCayenneExp('seasonId=20242025 and gameTypeId=2')
 * // 'gameTypeId=2 and seasonId<=20242025 and seasonId>=20242025'
 */
export function canonicalCayenneExp(exp: string): string {
   return rewriteConditions(exp, (c) => {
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
 * `=` on a whole-number column is not rewritten (there is no `>=`/`<=`
 * pair to turn a truncated match into the right one without changing the
 * condition's shape); a fractional `=` is rejected by `factFilterError`
 * before any request instead.
 *
 * Columns without a known type are left as written.
 *
 * This and field-types.ts are a workaround meant to be revisited if the
 * API accepts `>`/`<` again; see "Why the column-type table exists, and
 * when to remove it" in docs/STATS_API_QUIRKS.md.
 */
function factCondition(
   c: Condition,
   report: ReportRef | undefined,
): Condition {
   if (!report || !NUMBER.test(c.value)) return c;
   const type = statFieldType(report, c.field);
   const { field, operator, value } = c;
   if (type === 'integer') {
      if (operator === '>' || operator === '>=') {
         const bound =
            operator === '>'
               ? floorToInteger(value) + 1n
               : ceilToInteger(value);
         return { field, operator: '>=', value: bound.toString() };
      }
      if (operator === '<' || operator === '<=') {
         const bound =
            operator === '<'
               ? ceilToInteger(value) - 1n
               : floorToInteger(value);
         return { field, operator: '<=', value: bound.toString() };
      }
   }
   if (type === 'decimal' && (operator === '>' || operator === '<')) {
      const places = Math.max(MAX_STAT_DECIMALS + 3, decimalPlaces(value));
      const step = operator === '>' ? 1n : -1n;
      return {
         field,
         operator: `${operator}=`,
         value: fromScaledInteger(
            toScaledInteger(value, places) + step,
            places,
         ),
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
 * @param report - The report, e.g. `'skater/summary'` (see `reportRef`)
 *
 * @example
 * canonicalFactCayenneExp('gamesPlayed>20', 'goalie/summary')
 * // 'gamesPlayed>=21'
 */
export function canonicalFactCayenneExp(
   exp: string,
   report?: ReportRef,
): string {
   return rewriteConditions(exp, (c) => [factCondition(c, report)]);
}

/**
 * Message for a `factCayenneExp` the library refuses to send, or
 * `undefined` when it can be sent.
 *
 * API behaviour worked around: on a whole-number column the endpoints
 * truncate a fractional bound instead of comparing it (`gamesPlayed=20.5`
 * matches `gamesPlayed=20`), with no error, so the caller gets wrong rows.
 * `>=`/`<=` bounds can be rewritten into the equivalent whole bound
 * (`factCondition`), but `=` has no equivalent: 20.5 matches no row, and
 * sending it as 20 or dropping it would change what was asked. So it is
 * rejected client-side, before any request. Only columns typed 'integer'
 * in field-types.ts are checked; untyped and decimal columns are left
 * alone. See docs/STATS_API_QUIRKS.md (`factCayenneExp`).
 */
export function factFilterError(
   exp: string | undefined,
   report: ReportRef,
): string | undefined {
   const conditions = parseConditions(exp?.trim() ?? '');
   for (const { field, operator, value, raw } of conditions ?? []) {
      if (
         raw === undefined &&
         operator === '=' &&
         NUMBER.test(value) &&
         hasFraction(value) &&
         statFieldType(report, field) === 'integer'
      ) {
         return `factCayenneExp ${field}=${value}: ${field} is a whole-number column in the ${report} report and the API would truncate ${value} to a whole number instead of comparing it, returning the wrong rows. Use a whole number.`;
      }
   }
   return undefined;
}

/**
 * Message for a `cayenneExp` that uses `or`, a group or `in`, or
 * `undefined`. The endpoints reject all three, but not always by name:
 * `seasonId=X` can't be rewritten into a range in such an expression, so
 * the API would answer SEASON instead of OPERATOR (#103).
 */
export function cayenneOperatorError(
   exp: string | undefined,
): string | undefined {
   const operators = rejectedOperators(exp?.trim() ?? '');
   return operators.length
      ? `cayenneExp can't use ${operators.join(' or ')}: reports only accept conditions joined with \`and\`. Make one request per value instead.`
      : undefined;
}

/**
 * The failure to return for report parameters that must not be sent, or
 * `undefined`. `getStats` in skaters/goalies/teams calls this before
 * fetching and returns the error without making a request.
 *
 * @param endpoint - The report's path, for the error's context
 */
export function reportParamsError(
   params: StatsQueryParams,
   kind: ReportKind,
   report: string,
   endpoint: string,
): ValidationError | undefined {
   const message =
      cayenneOperatorError(params.cayenneExp) ??
      factFilterError(params.factCayenneExp, reportRef(kind, report));
   return message === undefined
      ? undefined
      : new ValidationError(message, { endpoint });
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
      // An item without a string `property` can't be made valid without
      // inventing a value. Pass the caller's sort through unchanged and let
      // the endpoint reject it (SORT) rather than send `"undefined"`.
      if (!parsed.every((item) => typeof item.property === 'string')) {
         return trimmed;
      }
      items = parsed.map((item) => ({
         property: String(item.property),
         direction: direction(item.direction),
      }));
   } else if (trimmed !== '') {
      items = [{ property: trimmed, direction: direction(dir) }];
   }

   // SORT rule: a property listed twice is rejected, so keep the first
   const seen = new Set<string>();
   items = items.filter(({ property }) => {
      if (seen.has(property)) return false;
      seen.add(property);
      return true;
   });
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
 *
 * `dir` is never sent: the endpoints reject it (PARAM) and the only place
 * it is meaningful is next to a plain `sort` field name, where it becomes
 * that item's direction. A `dir` given without a `sort` has no property to
 * apply to, so it is dropped silently (the request sorts by the row id,
 * ascending) rather than failing the request.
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
                 report === undefined ? undefined : reportRef(kind, report),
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

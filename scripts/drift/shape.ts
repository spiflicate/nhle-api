/**
 * Structural shapes of JSON values, for spotting API drift.
 *
 * A shape flattens a value into paths, each with the set of JSON kinds
 * seen there: `$.games[].homeTeam` → `object`, `$.games[].homeTeam.id`
 * → `number`. Array items merge under `[]`, object keys made only of
 * digits (ids used as keys) merge under `{id}`, and the translations in
 * a localized string (`{ default, fr, cs, ... }`) merge under `{lang}`,
 * so the shape depends on the API's structure rather than on the data in
 * it (which players happen to have a Czech or Finnish spelling).
 */

export type Kind =
   | 'string'
   | 'number'
   | 'boolean'
   | 'null'
   | 'object'
   | 'array';

/** Path → kinds seen there, joined with `|` in sorted order */
export type Shape = Record<string, string>;

export function kindOf(value: unknown): Kind {
   if (value === null) return 'null';
   if (Array.isArray(value)) return 'array';
   const t = typeof value;
   if (t === 'string' || t === 'number' || t === 'boolean') return t;
   return 'object';
}

/** Two-letter keys beside `default` are translations of one string */
function keyName(key: string, siblings: object): string {
   if (/^\d+$/.test(key)) return '{id}';
   if (/^[a-z]{2}$/.test(key) && 'default' in siblings) return '{lang}';
   return key;
}

/** Flatten a JSON value into its shape */
export function shapeOf(value: unknown): Shape {
   const kinds = new Map<string, Set<Kind>>();
   const walk = (v: unknown, path: string) => {
      const kind = kindOf(v);
      const seen = kinds.get(path) ?? new Set<Kind>();
      kinds.set(path, seen.add(kind));
      if (kind === 'array') {
         for (const item of v as unknown[]) walk(item, `${path}[]`);
      } else if (kind === 'object') {
         for (const [k, child] of Object.entries(v as object)) {
            walk(child, `${path}.${keyName(k, v as object)}`);
         }
      }
   };
   walk(value, '$');
   return fromKinds(kinds);
}

function fromKinds(kinds: Map<string, Set<string>>): Shape {
   const shape: Shape = {};
   for (const path of [...kinds.keys()].sort()) {
      shape[path] = [...(kinds.get(path) ?? [])].sort().join('|');
   }
   return shape;
}

/**
 * Every path and kind seen in either shape. Date-dependent checks
 * accumulate their baseline this way, since one day's data (no live
 * games, no shootout) rarely shows every field.
 */
export function mergeShapes(a: Shape, b: Shape): Shape {
   const kinds = new Map<string, Set<string>>();
   for (const shape of [a, b]) {
      for (const [path, k] of Object.entries(shape)) {
         const seen = kinds.get(path) ?? new Set<string>();
         for (const kind of k.split('|')) seen.add(kind);
         kinds.set(path, seen);
      }
   }
   return fromKinds(kinds);
}

/**
 * The baseline to save after pruning a check (`--prune`): the live
 * kinds, without the paths `diffShapes` reports as removed or anything
 * under them. It keeps what that diff ignores: `null` on a path whose
 * sample happened to have none, items under a list that came back
 * empty, and translations. Replacing the baseline outright would forget
 * those, so a field that can be null would stop looking nullable after
 * a run on a sample without one.
 *
 * `--update` never prunes: it merges (`mergeShapes`), so a field that is
 * only sometimes present can't be dropped by accepting other changes.
 */
export function pruneShape(before: Shape, live: Shape): Shape {
   const removed = new Set(
      diffShapes(before, live)
         .filter((c) => c.kind === 'removed')
         .map((c) => c.path),
   );
   const kinds = new Map<string, Set<string>>();
   for (const [path, k] of Object.entries(live)) {
      const seen = new Set(k.split('|'));
      if (before[path]?.split('|').includes('null')) seen.add('null');
      kinds.set(path, seen);
   }
   for (const [path, k] of Object.entries(before)) {
      if (kinds.has(path) || isWithin(path, removed)) continue;
      kinds.set(path, new Set(k.split('|')));
   }
   return fromKinds(kinds);
}

/** Whether `path` is one of `paths` or under one of them */
function isWithin(path: string, paths: Set<string>): boolean {
   for (let p: string | undefined = path; p; p = parentOf(p)) {
      if (paths.has(p)) return true;
   }
   return false;
}

export type Change =
   | { kind: 'added'; path: string; live: string }
   | { kind: 'removed'; path: string; baseline: string }
   | { kind: 'changed'; path: string; baseline: string; live: string };

/** The path a value at `path` sits under, or undefined for the root */
export function parentOf(path: string): string | undefined {
   const m = /^(.*)(\[\]|\.[^.[\]]+)$/.exec(path);
   return m?.[1] || undefined;
}

/**
 * Compare a live shape with its baseline.
 *
 * - added: a path the baseline never saw.
 * - removed: a baseline path missing from live data, reported only when
 *   its parent is present in live data and could have held it (an empty
 *   list says nothing about what its items look like).
 * - changed: a path with a kind the baseline never saw there. A `null`
 *   where the baseline only had other kinds is not counted, since the
 *   API blanks fields with null freely.
 *
 * Translations (`{lang}`) of a localized string the baseline knows are
 * neither added nor removed: which players or teams have a French or
 * Czech spelling is data, not structure.
 */
export function diffShapes(baseline: Shape, live: Shape): Change[] {
   const changes: Change[] = [];
   for (const [path, kinds] of Object.entries(live)) {
      const before = baseline[path];
      if (before === undefined) {
         if (!isUnder(path, baseline)) continue;
         if (isTranslation(path, baseline)) continue;
         changes.push({ kind: 'added', path, live: kinds });
         continue;
      }
      const known = new Set(before.split('|'));
      const fresh = kinds
         .split('|')
         .filter((k) => !known.has(k) && k !== 'null');
      if (fresh.length > 0) {
         changes.push({
            kind: 'changed',
            path,
            baseline: before,
            live: kinds,
         });
      }
   }
   for (const [path, kinds] of Object.entries(baseline)) {
      if (path in live) continue;
      if (!isExpected(path, live)) continue;
      changes.push({ kind: 'removed', path, baseline: kinds });
   }
   return changes.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Whether `shape` should have `path`, so that its absence means the field
 * is missing. Not so for list items, id-keyed entries and translations,
 * which depend on the data, or under a parent that is absent or null.
 */
export function isExpected(path: string, shape: Shape): boolean {
   return couldHold(path, shape) && !isTranslation(path, shape);
}

/** Whether `path` is a `{lang}` translation of a string `shape` knows */
function isTranslation(path: string, shape: Shape): boolean {
   if (!path.endsWith('.{lang}')) return false;
   return `${path.slice(0, -'{lang}'.length)}default` in shape;
}

/**
 * Report an added path only at its top: when `$.a` is new, `$.a.b` is
 * part of the same change, and so are the children of a path that just
 * became an object or list (reported as changed).
 */
function isUnder(path: string, baseline: Shape): boolean {
   const parent = parentOf(path);
   if (parent === undefined) return true;
   const kinds = baseline[parent];
   if (kinds === undefined) return false;
   return kinds
      .split('|')
      .includes(path.endsWith('[]') ? 'array' : 'object');
}

/**
 * Whether live data could have held a baseline path: its parent was an
 * object in live data. List items and id-keyed entries are never
 * "removed", since an empty list or map is not a shape change.
 */
function couldHold(path: string, live: Shape): boolean {
   if (path.endsWith('[]') || path.endsWith('.{id}')) return false;
   const parent = parentOf(path);
   if (parent === undefined) return false;
   return (live[parent] ?? '').split('|').includes('object');
}

/**
 * Which checks `bun run drift` may write to the baseline.
 *
 *    --update [check ...]   merge live shapes into the named checks, or
 *                           every check without names; never drops a path
 *    --prune check ...      also drop the paths the named checks report
 *                           as removed, and take their live kinds
 *
 * Both can be given in one run. The names are the check names in
 * `scripts/drift/checks.ts`, e.g. `gc.player.v2.home (goalie)`.
 */

export interface UpdateArgs {
   update: Set<string>;
   prune: Set<string>;
}

/** The names following `flag`, up to the next `--` flag */
function namesAfter(args: string[], flag: string): string[] | undefined {
   const at = args.indexOf(flag);
   if (at < 0) return undefined;
   const names: string[] = [];
   for (const arg of args.slice(at + 1)) {
      if (arg.startsWith('--')) break;
      names.push(arg);
   }
   return names;
}

/** Parse `--update` and `--prune`; undefined when neither is given */
export function updateArgs(
   args: string[],
   checkNames: string[],
): UpdateArgs | undefined {
   const update = namesAfter(args, '--update');
   const prune = namesAfter(args, '--prune');
   if (update === undefined && prune === undefined) return undefined;
   if (prune?.length === 0) {
      throw new Error('--prune needs at least one check name');
   }
   const known = new Set(checkNames);
   const unknown = [...(update ?? []), ...(prune ?? [])].filter(
      (name) => !known.has(name),
   );
   if (unknown.length > 0) {
      throw new Error(`Unknown check: ${unknown.join(', ')}`);
   }
   return {
      update: new Set(
         update === undefined
            ? []
            : update.length > 0
              ? update
              : checkNames,
      ),
      prune: new Set(prune ?? []),
   };
}

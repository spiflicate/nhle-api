/**
 * Issue #54: reads `records.json` (from collect.ts) and prints the
 * frequency tables and the source comparison as Markdown.
 */
import { readdir, readFile } from 'node:fs/promises';
import {
   CACHE_DIR,
   type Cells,
   type Cnt,
   eq,
   fmt,
   type GameRecord,
   type PlayerRecord,
   STRENGTHS,
   type Strength,
   zero,
   zeroCells,
} from './lib.ts';

const records = JSON.parse(
   await readFile(`${CACHE_DIR}/records.json`, 'utf8'),
) as GameRecord[];
const good = records.filter((g) => g.ok);
const players = good.flatMap((g) => g.players);
const pct = (n: number, d: number): string =>
   d ? `${((100 * n) / d).toFixed(1)}%` : '-';
const cellsList = ['EV', 'PP', 'SH', 'TOT'] as const;

function row(cols: (string | number)[]): string {
   return `| ${cols.join(' | ')} |`;
}
function table(head: string[], body: (string | number)[][]): void {
   console.log(row(head));
   console.log(row(head.map(() => '---')));
   for (const b of body) console.log(row(b));
   console.log();
}

const posGroup = (p: PlayerRecord): string =>
   p.position === 'G'
      ? 'G'
      : p.position === 'D'
        ? 'D'
        : p.position
          ? 'F'
          : '?';

function group(
   title: string,
   keyOf: (p: PlayerRecord) => string,
   keys: string[],
): void {
   console.log(`### ${title}\n`);
   table(
      ['Group', 'Players', 'Affected', 'Rate', 'EV', 'PP', 'SH', 'TOT'],
      keys.map((k) => {
         const ps = players.filter((p) => keyOf(p) === k);
         const bad = ps.filter((p) => p.badCells.length);
         return [
            k,
            ps.length,
            bad.length,
            pct(bad.length, ps.length),
            ...cellsList.map(
               (c) => bad.filter((p) => p.badCells.includes(c)).length,
            ),
         ];
      }),
   );
}

console.log('## Sample\n');
console.log(
   `${records.length} games read, ${records.length - good.length} unreadable, ${players.length} player rows.\n`,
);
console.log('## Per season\n');
const seasons = [...new Set(good.map((g) => g.season))].sort();
table(
   [
      'Season',
      'Games (reg+po)',
      'Games affected',
      'Players',
      'Affected',
      'Rate',
      'EV',
      'PP',
      'SH',
      'TOT',
      'Own-sum off',
      'Team TOT row off',
   ],
   seasons.map((s) => {
      const gs = good.filter((g) => g.season === s);
      const ps = gs.flatMap((g) => g.players);
      const bad = ps.filter((p) => p.badCells.length);
      return [
         `${s}-${String(s + 1).slice(2)}`,
         `${gs.length} (${gs.filter((g) => g.gameType === 2).length}+${gs.filter((g) => g.gameType === 3).length})`,
         gs.filter((g) => g.players.some((p) => p.badCells.length)).length,
         ps.length,
         bad.length,
         pct(bad.length, ps.length),
         ...cellsList.map(
            (c) => bad.filter((p) => p.badCells.includes(c)).length,
         ),
         ps.filter((p) => p.totInternalMismatch).length,
         gs.filter((g) => g.teamTotMismatch).length,
      ];
   }),
);
console.log('## Breakdown\n');
group('Game type', (p) => (p.gameType === 2 ? 'regular' : 'playoff'), [
   'regular',
   'playoff',
]);
group('Position', posGroup, ['F', 'D', 'G', '?']);
group('Side', (p) => p.side, ['away', 'home']);
const withShots = (p: PlayerRecord): boolean => p.periodSum.TOT.s > 0;
group('Has shots (period sum)', (p) => (withShots(p) ? 'yes' : 'no'), [
   'yes',
   'no',
]);
group(
   'Shots by player (period sum)',
   (p) =>
      p.periodSum.TOT.s === 0
         ? '0'
         : p.periodSum.TOT.s <= 2
           ? '1-2'
           : p.periodSum.TOT.s <= 5
             ? '3-5'
             : '6+',
   ['0', '1-2', '3-5', '6+'],
);

console.log('## Affected players per game\n');
const per = good.map(
   (g) => g.players.filter((p) => p.badCells.length).length,
);
const maxPer = Math.max(...per);
table(
   ['Affected players in game', 'Games'],
   Array.from({ length: maxPer + 1 }, (_, n) => [
      n,
      per.filter((x) => x === n).length,
   ]),
);
console.log(
   `Players with more than one bad cell: ${players.filter((p) => p.badCells.length > 1).length} of ${players.filter((p) => p.badCells.length).length} affected.\n`,
);
const combos = new Map<string, number>();
for (const p of players.filter((x) => x.badCells.length))
   combos.set(
      p.badCells.join('+'),
      (combos.get(p.badCells.join('+')) ?? 0) + 1,
   );
table(
   ['Bad cells', 'Players'],
   [...combos].sort((a, b) => b[1] - a[1]),
);

console.log('## Shape of the discrepancy\n');
const deltas = new Map<string, number>();
const kinds = new Map<string, number>();
for (const p of players.filter((x) => x.badCells.length)) {
   for (const c of p.badCells) {
      const printed = p.printedTot[c];
      const sum = p.periodSum[c];
      const d = `${printed.g - sum.g}g/${printed.s - sum.s}s`;
      deltas.set(`${c} ${d}`, (deltas.get(`${c} ${d}`) ?? 0) + 1);
      const others = STRENGTHS.filter((s) => s !== c && c !== 'TOT');
      const copy = others.find((o) => eq(printed, p.periodSum[o]));
      const kind = printed.s < sum.s ? 'printed lower' : 'printed higher';
      const k = `${c}: ${kind}${copy ? ` (equals ${copy} period sum)` : ''}${p.totInternalMismatch ? ', TOT row internally inconsistent' : ', TOT row sums to its own TOT cell'}`;
      kinds.set(k, (kinds.get(k) ?? 0) + 1);
   }
}
table(
   ['Cell and delta (printed - period sum)', 'Count'],
   [...deltas].sort((a, b) => b[1] - a[1]),
);
table(
   ['Kind', 'Count'],
   [...kinds].sort((a, b) => b[1] - a[1]),
);

console.log('## Team TOT row vs the players\n');
const tv = good.flatMap((g) => g.teamVsPlayerTot.map((t) => ({ g, t })));
console.log(
   `${tv.length} team cells (of ${good.length * 6}) where the team TOT cell, the players' printed TOT cells and the players' period sums are not all equal.\n`,
);
const kindCount = new Map<string, number>();
for (const { t } of tv) {
   const k =
      t.team === t.periodsSum
         ? 'players printed TOT differs; period sums match team'
         : t.team === t.players
           ? 'period sums differ; printed TOTs match team'
           : 'neither matches team';
   kindCount.set(k, (kindCount.get(k) ?? 0) + 1);
}
table(['Kind', 'Cells'], [...kindCount]);

console.log('## Which source agrees\n');
function expand(
   per: Record<string, Cells> | null,
): Record<string, Cells> | null {
   return per;
}
function sumAll(per: Record<string, Cells>): Cells {
   const out = zeroCells();
   for (const c of Object.values(per))
      for (const s of STRENGTHS) {
         out[s].g += c[s].g;
         out[s].s += c[s].s;
      }
   return out;
}
/** Printed period rows (goals-shots excluding goalie rows) vs a source. */
function rowsAgree(p: PlayerRecord, src: Record<string, Cells>): boolean {
   const periods = new Set([
      ...p.periods.map((r) => (r.label === 'OT' ? '4' : r.label)),
      ...Object.keys(src),
   ]);
   for (const per of periods) {
      const printed =
         p.periods.find((r) => (r.label === 'OT' ? '4' : r.label) === per)
            ?.cells ?? zeroCells();
      const other = src[per] ?? zeroCells();
      for (const s of STRENGTHS)
         if (!eq(printed[s], other[s])) return false;
   }
   return true;
}
function totAgree(p: PlayerRecord, src: Record<string, Cells>): Strength[] {
   const t = sumAll(src);
   return STRENGTHS.filter((s) => !eq(p.printedTot[s], t[s]));
}
for (const name of ['pl', 'json'] as const) {
   const label =
      name === 'pl'
         ? 'PL (HTML play-by-play)'
         : 'JSON play-by-play (situationCode)';
   const rowsOf = (f: (p: PlayerRecord) => boolean) =>
      players.filter((p) => p[name] && f(p));
   const aff = rowsOf(
      (p) => p.badCells.length > 0 && p.badCells.some((c) => c !== 'TOT'),
   );
   const unaff = rowsOf((p) => p.badCells.length === 0);
   console.log(`### ${label}\n`);
   const stat = (ps: PlayerRecord[]) => {
      const periodOk = ps.filter(
         (p) => p[name] && rowsAgree(p, p[name] as Record<string, Cells>),
      ).length;
      const totOk = ps.filter(
         (p) =>
            p[name] &&
            totAgree(p, p[name] as Record<string, Cells>).length === 0,
      ).length;
      return [
         ps.length,
         `${periodOk} (${pct(periodOk, ps.length)})`,
         `${totOk} (${pct(totOk, ps.length)})`,
      ];
   };
   table(
      [
         'Players',
         'n',
         'Period rows match source',
         'Printed TOT cells match source',
      ],
      [
         ['unaffected', ...stat(unaff)],
         ['strength-cell affected', ...stat(aff)],
      ],
   );
   // Per bad cell: does the source support the period sum or the printed TOT?
   let supportsPeriod = 0;
   let supportsTot = 0;
   let neither = 0;
   const cellsNeither: string[] = [];
   for (const p of aff) {
      const src = p[name];
      if (!src) continue;
      const t = sumAll(src);
      for (const c of p.badCells) {
         if (c === 'TOT') continue;
         if (eq(t[c], p.periodSum[c])) supportsPeriod++;
         else if (eq(t[c], p.printedTot[c])) supportsTot++;
         else {
            neither++;
            cellsNeither.push(
               `${p.gameId} #${p.sweater} ${p.name} ${c}: period ${fmt(p.periodSum[c])} printed ${fmt(p.printedTot[c])} source ${fmt(t[c])}`,
            );
         }
      }
   }
   console.log(
      `Bad strength cells: source matches period sum ${supportsPeriod}, matches printed TOT ${supportsTot}, matches neither ${neither}.\n`,
   );
   for (const l of cellsNeither.slice(0, 15)) console.log(`- ${l}`);
   console.log();
}
void expand;
void zero;
type _ = Cnt;

console.log('## Which cell is wrong, by season (PL as reference)\n');
type Verdict =
   | 'ok'
   | 'TOT row stray'
   | 'period rows stray'
   | 'both differ from PL';
function verdict(p: PlayerRecord, s: Strength): Verdict | null {
   if (!p.pl) return null;
   const t = sumAll(p.pl)[s];
   const periodOk = eq(p.periodSum[s], t);
   const totOk = eq(p.printedTot[s], t);
   return periodOk && totOk
      ? 'ok'
      : periodOk
        ? 'TOT row stray'
        : totOk
          ? 'period rows stray'
          : 'both differ from PL';
}
const VERDICTS: Verdict[] = [
   'ok',
   'TOT row stray',
   'period rows stray',
   'both differ from PL',
];
function verdictTable(gs: GameRecord[], title: string): void {
   console.log(`### ${title}\n`);
   const ss = [...new Set(gs.map((g) => g.season))].sort();
   table(
      [
         'Season',
         'Games',
         'Player-cells',
         ...VERDICTS.slice(1),
         'Games with a TOT-row stray',
         'Games with a period-row stray',
      ],
      ss.map((s) => {
         const games = gs.filter((g) => g.season === s && g.ok);
         const counts = new Map<Verdict, number>();
         let cellsN = 0;
         for (const g of games)
            for (const p of g.players)
               for (const k of STRENGTHS) {
                  const v = verdict(p, k);
                  if (!v) continue;
                  cellsN++;
                  counts.set(v, (counts.get(v) ?? 0) + 1);
               }
         const hasGames = (v: Verdict): number =>
            games.filter((g) =>
               g.players.some((p) =>
                  STRENGTHS.some((k) => verdict(p, k) === v),
               ),
            ).length;
         return [
            `${s}-${String(s + 1).slice(2)}`,
            games.length,
            cellsN,
            ...VERDICTS.slice(1).map((v) => counts.get(v) ?? 0),
            hasGames('TOT row stray'),
            hasGames('period rows stray'),
         ];
      }),
   );
}
verdictTable(good, 'Main sample');
const scanFiles = (await readdir(CACHE_DIR))
   .filter((f) => /^scan-\d+-.*\.json$/.test(f))
   .sort();
for (const file of scanFiles) {
   const scanned = JSON.parse(
      await readFile(`${CACHE_DIR}/${file}`, 'utf8'),
   ) as GameRecord[];
   verdictTable(
      scanned,
      `Scan ${file.replace(/^scan-|\.json$/g, '')} (season-from-to-step of the game number)`,
   );
   const strays = (g: GameRecord, v: Verdict): number =>
      g.players.filter((p) => STRENGTHS.some((k) => verdict(p, k) === v))
         .length;
   const list = (v: Verdict): string =>
      scanned
         .filter((g) => strays(g, v))
         .map((g) => `${g.gameId % 10000}(${strays(g, v)})`)
         .join(' ') || 'none';
   console.log(
      `Game numbers with TOT-row strays (players): ${list('TOT row stray')}\n`,
   );
   console.log(
      `Game numbers with period-row strays (players): ${list('period rows stray')}\n`,
   );
   console.log(
      `Clean games: ${scanned
         .filter(
            (g) =>
               !strays(g, 'TOT row stray') &&
               !strays(g, 'period rows stray'),
         )
         .map((g) => g.gameId % 10000)
         .join(' ')}\n`,
   );
}

console.log('## Can the printed figures flag the strays themselves?\n');
const periodInner = (p: PlayerRecord): boolean =>
   p.periods.some(
      (r) =>
         !eq(
            {
               g: r.cells.EV.g + r.cells.PP.g + r.cells.SH.g,
               s: r.cells.EV.s + r.cells.PP.s + r.cells.SH.s,
            },
            r.tot,
         ),
   );
const flagTable = new Map<string, number>();
for (const p of players) {
   if (!p.pl) continue;
   const vs = STRENGTHS.map((k) => verdict(p, k));
   const bad = vs.some(
      (v) => v === 'TOT row stray' || v === 'period rows stray',
   );
   const flagged = p.totInternalMismatch || periodInner(p);
   const k = `${bad ? 'stray cell vs PL' : 'no stray'}; ${flagged ? 'flagged by a row-sum check' : 'not flagged'}`;
   flagTable.set(k, (flagTable.get(k) ?? 0) + 1);
}
table(['Case', 'Players'], [...flagTable].sort());

console.log('## Affected examples\n');
for (const p of players
   .filter((x) => x.badCells.some((c) => c !== 'TOT'))
   .slice(0, 400)) {
   if (p.season !== 2024 && p.season % 3 !== 0) continue;
   const cells = p.badCells
      .map(
         (c) =>
            `${c} printed ${fmt(p.printedTot[c])} vs periods ${fmt(p.periodSum[c])}`,
      )
      .join('; ');
   const pl = p.pl ? sumAll(p.pl) : null;
   console.log(
      `- ${p.gameId} ${p.side} #${p.sweater} ${p.name} (${p.position}): ${cells}${pl ? `; PL EV ${fmt(pl.EV)} PP ${fmt(pl.PP)} SH ${fmt(pl.SH)}` : ''}`,
   );
}

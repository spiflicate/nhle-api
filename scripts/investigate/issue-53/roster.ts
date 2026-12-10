/**
 * Roster, position, name, official, coach, score and PIM comparisons between
 * the RO / ES / GS reports and the JSON feeds.
 */
import { type Game, ok } from './load.ts';
import { tally } from './stats.ts';

/** Upper case letters only, accents folded: `Dan O'Rourke` -> `DANOROURKE`. */
function letters(text: string): string {
   return text
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toUpperCase()
      .replace(/[^A-Z]/g, '');
}

/** `LAST, FIRST` (ES, FC) to `FIRST LAST`. */
function firstLast(printed: string): string {
   const [last, ...rest] = printed.split(', ');
   return rest.length ? `${rest.join(', ')} ${last}` : printed;
}

function spotName(game: Game, playerId: number): string | null {
   const spot = game.pbp.rosterSpots.find((s) => s.playerId === playerId);
   return spot
      ? `${spot.firstName.default ?? ''} ${spot.lastName.default ?? ''}`
      : null;
}

function spotPosition(game: Game, playerId: number): string | null {
   return (
      game.pbp.rosterSpots.find((s) => s.playerId === playerId)
         ?.positionCode ?? null
   );
}

/** Positions the PL report shows each player on the ice at. */
function plPositions(game: Game): Map<number, Set<string>> {
   const m = new Map<number, Set<string>>();
   const pl = ok(game.pl);
   for (const event of pl?.events ?? [])
      for (const p of [...event.onIce.away, ...event.onIce.home]) {
         const set = m.get(p.playerId) ?? new Set<string>();
         set.add(p.position);
         m.set(p.playerId, set);
      }
   return m;
}

export function analyzeRoster(game: Game): void {
   const s = game.season;
   const id = game.id;
   const ro = ok(game.ro);
   const es = ok(game.es);
   const gs = ok(game.gs);
   const plPos = plPositions(game);

   for (const [code, p] of [
      ['RO', game.ro],
      ['ES', game.es],
      ['GS', game.gs],
      ['PL', game.pl],
   ] as const) {
      if (p.present)
         tally(`parse.${code}`, s, !p.result?.success, String(id));
   }
   if (es) tally('warn.ES', s, es.warnings.length > 0, String(id));

   // --- Positions and names: RO and ES players vs the JSON roster ---
   const printed: [
      string,
      { playerId: number; position: string; name: string }[],
   ][] = [];
   if (ro)
      printed.push([
         'RO',
         [...ro.awayTeam.players, ...ro.homeTeam.players],
      ]);
   if (es)
      printed.push([
         'ES',
         [...es.awayTeam.players, ...es.homeTeam.players],
      ]);
   for (const [code, players] of printed) {
      for (const p of players) {
         const jsonPos = spotPosition(game, p.playerId);
         const differ = jsonPos !== null && jsonPos !== p.position;
         tally(
            `${code.toLowerCase()}.position.vsJson`,
            s,
            differ,
            `${id} #${p.playerId} ${p.name}: ${code} ${p.position} json ${jsonPos}`,
         );
         if (differ) {
            const seen = plPos.get(p.playerId);
            const hasPl = seen !== undefined;
            tally(
               `${code.toLowerCase()}.position.diff.plAgreesReport`,
               s,
               hasPl && seen.has(p.position) && !seen.has(jsonPos ?? ''),
               `${id} ${p.name}`,
            );
            tally(
               `${code.toLowerCase()}.position.diff.plAgreesJson`,
               s,
               hasPl && seen.has(jsonPos ?? '') && !seen.has(p.position),
               `${id} ${p.name}`,
            );
            tally(
               `${code.toLowerCase()}.position.diff.noPlEvidence`,
               s,
               !hasPl,
               `${id} ${p.name}`,
            );
            tally(
               `${code.toLowerCase()}.position.diff.goalieVsSkater`,
               s,
               (p.position === 'G') !== (jsonPos === 'G'),
               `${id} ${p.name}`,
            );
         }
         const jsonName = spotName(game, p.playerId);
         if (jsonName) {
            const printedName = code === 'ES' ? firstLast(p.name) : p.name;
            tally(
               `${code.toLowerCase()}.name.vsJson`,
               s,
               letters(printedName) !== letters(jsonName),
               `${id}: ${printedName} / ${jsonName}`,
            );
         }
      }
   }
   if (ro && es) {
      const esPos = new Map(
         [...es.awayTeam.players, ...es.homeTeam.players].map((p) => [
            p.playerId,
            p.position,
         ]),
      );
      for (const p of [...ro.awayTeam.players, ...ro.homeTeam.players]) {
         const e = esPos.get(p.playerId);
         if (e)
            tally(
               'roVsEs.position',
               s,
               e !== p.position,
               `${id} ${p.name}`,
            );
      }
   }

   // --- Scratches and coaches: RO vs right-rail gameInfo ---
   const rail = game.rail?.gameInfo;
   if (ro && rail) {
      for (const side of ['awayTeam', 'homeTeam'] as const) {
         const roTeam = ro[side];
         const railTeam = rail[side];
         const railCount = railTeam?.scratches?.length ?? 0;
         const roCount = roTeam.scratches.length;
         tally(
            'scratch.countDiffers',
            s,
            railCount !== roCount,
            `${id} ${side}: RO ${roCount} rail ${railCount}`,
         );
         tally(
            'scratch.railMoreThanRo',
            s,
            railCount > roCount,
            `${id} ${side}: RO ${roCount} rail ${railCount}`,
         );
         tally(
            'scratch.railOver10',
            s,
            railCount > 10,
            `${id} ${side}: rail ${railCount}`,
         );
         tally(
            'scratch.railOver6',
            s,
            railCount > 6,
            `${id} ${side}: rail ${railCount}`,
         );
         tally(
            'scratch.roOver6',
            s,
            roCount > 6,
            `${id} ${side}: RO ${roCount}`,
         );
         const railCoach = railTeam?.headCoach?.default;
         tally('coach.jsonMissing', s, !railCoach, `${id} ${side}`);
         tally(
            'coach.roMultiple',
            s,
            roTeam.headCoaches.length > 1,
            `${id} ${side}: ${roTeam.headCoaches.join(' / ')}`,
         );
         if (railCoach && roTeam.headCoaches.length > 0)
            tally(
               'coach.nameDiffers',
               s,
               !roTeam.headCoaches.some(
                  (c) => letters(c) === letters(railCoach),
               ),
               `${id}: RO ${roTeam.headCoaches.join(' / ')} json ${railCoach}`,
            );
      }
   }

   // --- Officials: RO vs right-rail vs GS ---
   if (ro && rail) {
      const railOfficials = [
         ...(rail.referees ?? []),
         ...(rail.linesmen ?? []),
      ].map((o) => ({
         name: letters(o.fullName?.default ?? ''),
         number: o.sweaterNumber,
         raw: o.fullName?.default ?? '',
      }));
      const roOfficials = [
         ...ro.officials.referees,
         ...ro.officials.linespeople,
      ].map((o) => ({
         name: letters(o.name),
         number: o.sweaterNumber,
         raw: o.name,
      }));
      const gsNames = gs
         ? [...gs.officials.referees, ...gs.officials.linespeople].map(
              (o) => letters(o.replace(/#?\d+/g, '')),
           )
         : null;
      const inRoNotRail = roOfficials.filter(
         (o) => !railOfficials.some((r) => r.name === o.name),
      );
      const inRailNotRo = railOfficials.filter(
         (r) => !roOfficials.some((o) => o.name === r.name),
      );
      tally(
         'official.roHasMoreNames',
         s,
         inRoNotRail.length > 0,
         `${id}: ${inRoNotRail.map((o) => o.raw).join(', ')}`,
      );
      tally(
         'official.jsonHasMoreNames',
         s,
         inRailNotRo.length > 0,
         `${id}: ${inRailNotRo.map((o) => o.raw).join(', ')}`,
      );
      const noNumbers =
         railOfficials.length > 0 &&
         railOfficials.every((o) => o.number === undefined);
      tally('official.jsonNoNumbers', s, noNumbers, String(id));
      if (!noNumbers) {
         for (const o of roOfficials) {
            const r = railOfficials.find((x) => x.name === o.name);
            if (!r || r.number === undefined) continue;
            const differ = r.number !== o.number;
            tally(
               'official.numberDiffers',
               s,
               differ,
               `${id}: ${o.raw} RO ${o.number} json ${r.number}`,
            );
            if (differ && gs) {
               const gsRaw = [
                  ...gs.officials.referees,
                  ...gs.officials.linespeople,
               ].find((g) => letters(g.replace(/#?\d+/g, '')) === o.name);
               const gsNumber = gsRaw ? /\d+/.exec(gsRaw)?.[0] : undefined;
               tally(
                  'official.numberDiffers.gsAgreesRo',
                  s,
                  gsNumber === String(o.number),
                  `${id}: ${o.raw} GS "${gsRaw}"`,
               );
               tally(
                  'official.numberDiffers.gsAgreesJson',
                  s,
                  gsNumber === String(r.number),
                  `${id}: ${o.raw} GS "${gsRaw}"`,
               );
            }
         }
      }
      if (gsNames) {
         const roSet = new Set(roOfficials.map((o) => o.name));
         const railSet = new Set(railOfficials.map((o) => o.name));
         const gsSet = new Set(gsNames);
         const eq = (a: Set<string>, b: Set<string>): boolean =>
            a.size === b.size && [...a].every((x) => b.has(x));
         if (!eq(roSet, railSet)) {
            tally(
               'official.diff.gsAgreesRo',
               s,
               eq(gsSet, roSet),
               String(id),
            );
            tally(
               'official.diff.gsAgreesJson',
               s,
               eq(gsSet, railSet),
               String(id),
            );
         }
      }
   }

   // --- Scores: ES team goals and GS score vs the JSON score ---
   const box = game.boxscore;
   const jsonAway = box?.awayTeam.score ?? game.pbp.awayTeam.score;
   const jsonHome = box?.homeTeam.score ?? game.pbp.homeTeam.score;
   const lastPeriod =
      box?.gameOutcome?.lastPeriodType ??
      game.pbp.gameOutcome?.lastPeriodType;
   const shootout = lastPeriod === 'SO';
   if (es && jsonAway !== undefined && jsonHome !== undefined) {
      const differ =
         es.awayTeam.totals.goals !== jsonAway ||
         es.homeTeam.totals.goals !== jsonHome;
      tally(
         'score.es.vsJson',
         s,
         differ,
         `${id}: ES ${es.awayTeam.totals.goals}-${es.homeTeam.totals.goals} json ${jsonAway}-${jsonHome}`,
      );
      if (shootout) {
         tally('score.shootoutGames', s, true, String(id));
         tally('score.es.shootoutDiffers', s, differ, String(id));
         const off =
            Math.abs(es.awayTeam.totals.goals - jsonAway) +
            Math.abs(es.homeTeam.totals.goals - jsonHome);
         tally('score.es.shootoutOffByOne', s, off === 1, String(id));
      } else {
         tally(
            'score.es.nonShootoutDiffers',
            s,
            differ,
            `${id}: ES ${es.awayTeam.totals.goals}-${es.homeTeam.totals.goals} json ${jsonAway}-${jsonHome}`,
         );
      }
   }
   if (gs && jsonAway !== undefined && jsonHome !== undefined) {
      tally(
         'score.gs.vsJson',
         s,
         gs.awayTeam.score !== jsonAway || gs.homeTeam.score !== jsonHome,
         `${id}: GS ${gs.awayTeam.score}-${gs.homeTeam.score} json ${jsonAway}-${jsonHome}`,
      );
   }

   // --- Goalie PIM: ES vs boxscore ---
   const boxGoalies = [
      ...(box?.playerByGameStats?.awayTeam.goalies ?? []),
      ...(box?.playerByGameStats?.homeTeam.goalies ?? []),
   ];
   if (es && boxGoalies.length) {
      for (const p of [...es.awayTeam.players, ...es.homeTeam.players]) {
         if (p.position !== 'G') continue;
         const g = boxGoalies.find((x) => x.playerId === p.playerId);
         if (!g) continue;
         tally(
            'pim.goalie.jsonUndefined',
            s,
            g.pim === undefined,
            `${id} ${p.name}: ES ${p.penaltyMinutes}`,
         );
         if (g.pim !== undefined)
            tally(
               'pim.goalie.differs',
               s,
               g.pim !== p.penaltyMinutes,
               `${id} ${p.name}: ES ${p.penaltyMinutes} json ${g.pim}`,
            );
      }
   }
}

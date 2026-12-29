/**
 * Strength / situation comparisons: the JSON play-by-play `situationCode`,
 * the PL report's on-ice players and strength column, and the SS, FS and FC
 * reports' own figures.
 */
import type { ReportEvent } from '../../../src/api/reports/play-by-play.ts';
import { type Game, type JsonPlay, ok } from './load.ts';
import { tally } from './stats.ts';

interface Side {
   skaters: number;
   goalie: boolean;
}
/** The state of the game from the credited team's point of view. */
interface Sit {
   own: Side;
   opp: Side;
}

type Zone = 'O' | 'D' | 'N';
type Kind = 'FAC' | 'SOG';

interface Ev {
   kind: Kind;
   period: number;
   time: string;
   team: number;
   /** Null when the JSON has no situationCode. */
   json: Sit | null;
   pl: Sit | null;
   plStrength: string | null;
   zone: Zone | null;
   /** Faceoffs: winner and loser player ids. */
   winner: number | null;
   loser: number | null;
   /** The side of the event that exists in each source. */
   hasJson: boolean;
   hasPl: boolean;
   goal: boolean;
}

const asZone = (z: string | undefined): Zone | null =>
   z === 'O' || z === 'D' || z === 'N' ? z : null;

/** `awayGoalie awaySkaters homeSkaters homeGoalie`, e.g. `1551`. */
function jsonSit(
   code: string | undefined,
   teamIsAway: boolean,
): Sit | null {
   if (!code || !/^\d{4}$/.test(code)) return null;
   const [ag, as, hs, hg] = [...code].map(Number) as [
      number,
      number,
      number,
      number,
   ];
   const away: Side = { skaters: as, goalie: ag === 1 };
   const home: Side = { skaters: hs, goalie: hg === 1 };
   return teamIsAway ? { own: away, opp: home } : { own: home, opp: away };
}

const isPenaltyShot = (s: Sit): boolean =>
   s.own.skaters <= 1 || s.opp.skaters <= 1;

/** Raw `ownVopp` skaters, as the JSON / on-ice list gives them. */
function rawLabel(s: Sit): string {
   return `${s.own.skaters}v${s.opp.skaters}`;
}

/**
 * The reports' convention: an extra attacker (no goalie on the ice) is
 * counted as the goalie he replaced, so 6v5 is 5v5; a penalty shot is 5v5.
 */
function convLabel(s: Sit): string {
   if (isPenaltyShot(s)) return '5v5';
   const own = s.own.skaters - (s.own.goalie ? 0 : 1);
   const opp = s.opp.skaters - (s.opp.goalie ? 0 : 1);
   return `${own}v${opp}`;
}

function strengthOf(label: string): string {
   const [a, b] = label.split('v').map(Number) as [number, number];
   return a > b ? 'PP' : a < b ? 'SH' : 'EV';
}

const sameSit = (a: Sit, b: Sit): boolean =>
   a.own.skaters === b.own.skaters &&
   a.opp.skaters === b.opp.skaters &&
   a.own.goalie === b.own.goalie &&
   a.opp.goalie === b.opp.goalie;

function plSit(event: ReportEvent, teamIsAway: boolean): Sit {
   const side = (players: typeof event.onIce.away): Side => ({
      skaters: players.filter((p) => p.position !== 'G').length,
      goalie: players.some((p) => p.position === 'G'),
   });
   const away = side(event.onIce.away);
   const home = side(event.onIce.home);
   return teamIsAway ? { own: away, opp: home } : { own: home, opp: away };
}

function plTeam(
   description: string,
   away: string,
   home: string,
): 'away' | 'home' | null {
   if (description.startsWith(`${away} `)) return 'away';
   if (description.startsWith(`${home} `)) return 'home';
   return null;
}

function sweaterId(
   game: Game,
   team: number,
   sweater: number,
): number | null {
   const ids = new Set(
      game.pbp.rosterSpots
         .filter((s) => s.teamId === team && s.sweaterNumber === sweater)
         .map((s) => s.playerId),
   );
   const [id] = ids;
   return ids.size === 1 && id !== undefined ? id : null;
}

/** Events of one game from both sources, paired by period, time, kind, team. */
function buildEvents(game: Game): {
   events: Ev[];
   unmatched: [number, number];
} {
   const pl = ok(game.pl);
   const awayId = game.pbp.awayTeam.id;
   const homeId = game.pbp.homeTeam.id;
   const jsonByKey = new Map<string, Ev[]>();
   const plByKey = new Map<string, Ev[]>();
   const key = (e: Ev): string =>
      `${e.period}|${e.time}|${e.kind}|${e.team}`;
   const push = (map: Map<string, Ev[]>, e: Ev): void => {
      const list = map.get(key(e)) ?? [];
      list.push(e);
      map.set(key(e), list);
   };

   for (const play of game.pbp.plays as JsonPlay[]) {
      if (play.periodDescriptor.periodType === 'SO') continue;
      const kind: Kind | null =
         play.typeDescKey === 'faceoff'
            ? 'FAC'
            : play.typeDescKey === 'shot-on-goal' ||
                play.typeDescKey === 'goal'
              ? 'SOG'
              : null;
      const team = play.details?.eventOwnerTeamId;
      if (!kind || team === undefined) continue;
      push(jsonByKey, {
         kind,
         period: play.periodDescriptor.number,
         time: play.timeInPeriod,
         team,
         json: jsonSit(play.situationCode, team === awayId),
         pl: null,
         plStrength: null,
         zone: asZone(play.details?.zoneCode),
         winner: play.details?.winningPlayerId ?? null,
         loser: play.details?.losingPlayerId ?? null,
         hasJson: true,
         hasPl: false,
         goal: play.typeDescKey === 'goal',
      });
   }

   if (pl) {
      for (const event of pl.events) {
         if (game.kind === 'regular' && event.period >= 5) continue;
         const kind: Kind | null =
            event.type === 'FAC'
               ? 'FAC'
               : event.type === 'SHOT' || event.type === 'GOAL'
                 ? 'SOG'
                 : null;
         if (!kind || event.elapsed === null) continue;
         const side = plTeam(
            event.description,
            pl.awayTeam.abbrev,
            pl.homeTeam.abbrev,
         );
         if (!side) continue;
         const away = side === 'away';
         let zone: Zone | null = null;
         let winner: number | null = null;
         let loser: number | null = null;
         if (kind === 'FAC') {
            const m =
               /^\S+ won (Off|Def|Neu)\. Zone - \S+ #(\d+) .* vs \S+ #(\d+) /.exec(
                  event.description,
               );
            if (m) {
               zone = m[1] === 'Off' ? 'O' : m[1] === 'Def' ? 'D' : 'N';
               // The away player is printed first, whoever won.
               const awayPlayer = sweaterId(game, awayId, Number(m[2]));
               const homePlayer = sweaterId(game, homeId, Number(m[3]));
               winner = away ? awayPlayer : homePlayer;
               loser = away ? homePlayer : awayPlayer;
            }
         }
         push(plByKey, {
            kind,
            period: event.period,
            time: event.elapsed,
            team: away ? awayId : homeId,
            json: null,
            pl: plSit(event, away),
            plStrength: event.strength,
            zone,
            winner,
            loser,
            hasJson: false,
            hasPl: true,
            goal: event.type === 'GOAL',
         });
      }
   }

   const events: Ev[] = [];
   const unmatched: [number, number] = [0, 0];
   const keys = new Set([...jsonByKey.keys(), ...plByKey.keys()]);
   for (const k of keys) {
      const a = jsonByKey.get(k) ?? [];
      const b = plByKey.get(k) ?? [];
      const n = Math.max(a.length, b.length);
      for (let i = 0; i < n; i++) {
         const j = a[i];
         const p = b[i];
         if (j && p) {
            events.push({
               ...j,
               pl: p.pl,
               plStrength: p.plStrength,
               hasPl: true,
               goal: j.goal,
               zone: j.zone ?? p.zone,
               winner: j.winner ?? p.winner,
               loser: j.loser ?? p.loser,
            });
         } else if (j) {
            unmatched[0]++;
            events.push(j);
         } else if (p) {
            unmatched[1]++;
            events.push(p);
         }
      }
   }
   return { events, unmatched };
}

type Variant = 'raw' | 'conv';
const label = (s: Sit, v: Variant): string =>
   v === 'raw' ? rawLabel(s) : convLabel(s);

/** `team|label` -> `goals,shots` */
function shotCounts(
   events: Ev[],
   source: 'json' | 'pl',
   variant: Variant,
): Map<string, string> {
   const m = new Map<string, [number, number]>();
   for (const e of events) {
      if (e.kind !== 'SOG') continue;
      const sit = source === 'json' ? e.json : e.pl;
      if (!sit || (source === 'json' ? !e.hasJson : !e.hasPl)) continue;
      const k = `${e.team}|${label(sit, variant)}`;
      const c = m.get(k) ?? [0, 0];
      c[1]++;
      if (e.goal) c[0]++;
      m.set(k, c);
   }
   return new Map([...m].map(([k, c]) => [k, `${c[0]},${c[1]}`]));
}

const NINE = new Set([
   '5v5',
   '5v4',
   '5v3',
   '4v5',
   '4v4',
   '4v3',
   '3v5',
   '3v4',
   '3v3',
]);

/** Print the differences between two maps when DEBUG_GAME is set. */
export function debugDiff(
   title: string,
   gameId: number,
   a: Map<string, string>,
   b: Map<string, string>,
): void {
   const want = process.env.DEBUG_GAME;
   if (want !== String(gameId) && want !== 'all') return;
   const keys = new Set([...a.keys(), ...b.keys()]);
   for (const k of [...keys].sort())
      if (a.get(k) !== b.get(k))
         console.log(
            `${title} ${gameId} ${k}: derived ${a.get(k)} report ${b.get(k)}`,
         );
}

function sameMap(a: Map<string, string>, b: Map<string, string>): boolean {
   if (a.size !== b.size) return false;
   for (const [k, v] of a) if (b.get(k) !== v) return false;
   return true;
}

const seconds = (clock: string): number => {
   const [m, sec] = clock.split(':').map(Number) as [number, number];
   return m * 60 + sec;
};

/** Is `time` within 10 s of a JSON penalty's start or nominal expiry? */
function nearPenaltyEdge(
   game: Game,
   period: number,
   time: string,
): boolean {
   const t = seconds(time);
   return game.pbp.plays.some((p) => {
      if (p.typeDescKey !== 'penalty') return false;
      if (p.periodDescriptor.number !== period) return false;
      const start = seconds(p.timeInPeriod);
      const length = (p.details?.duration ?? 0) * 60;
      return (
         Math.abs(t - start) <= 10 ||
         (length > 0 && Math.abs(t - (start + length)) <= 10)
      );
   });
}

/** Event-level and report-level strength checks for one game. */
export function analyzeStrength(game: Game): void {
   const s = game.season;
   const id = game.id;
   const { events, unmatched } = buildEvents(game);
   const pl = ok(game.pl);
   if (pl) {
      tally('match.jsonEventsWithoutPl', s, unmatched[0] > 0, String(id));
      tally('match.plEventsWithoutJson', s, unmatched[1] > 0, String(id));
   }

   if (process.env.DEBUG_GAME === String(id))
      for (const e of events) {
         const j = e.json ? convLabel(e.json) : '-';
         const p = e.pl ? convLabel(e.pl) : '-';
         if (j !== '5v5' || p !== '5v5')
            console.log(
               `EV ${e.kind} p${e.period} ${e.time} team ${e.team} json ${j} (${e.json ? rawLabel(e.json) : '-'}) pl ${p} (${e.pl ? rawLabel(e.pl) : '-'}) col ${e.plStrength}`,
            );
      }

   // --- Event level: JSON situationCode vs PL on-ice, per event ---
   for (const kind of ['FAC', 'SOG'] as const) {
      const name = kind === 'FAC' ? 'faceoff' : 'shot';
      const all = events.filter((e) => e.kind === kind && e.hasJson);
      const noCode = all.filter((e) => e.json === null);
      if (all.length) {
         tally(
            `code.${name}.missingCode`,
            s,
            noCode.length > 0,
            noCode.length < all.length ? `${id} (partial)` : String(id),
         );
         if (noCode.length > 0 && noCode.length < all.length)
            tally(`code.${name}.partialCode`, s, true, String(id));
      }
      for (const e of all) {
         tally(
            `codeEv.${name}.noCode`,
            s,
            e.json === null,
            `${id} p${e.period} ${e.time}`,
         );
         tally(
            `codeEv.${name}.noCodeNotAtPeriodStart`,
            s,
            e.json === null && e.time !== '00:00',
            `${id} p${e.period} ${e.time}`,
         );
      }
      for (const e of events) {
         if (e.kind !== kind || !e.hasJson || !e.hasPl || !e.json || !e.pl)
            continue;
         const cat = isPenaltyShot(e.json)
            ? 'penaltyShot'
            : !e.json.own.goalie || !e.json.opp.goalie
              ? 'extraAttacker'
              : 'normal';
         tally(
            `ev.${name}.penaltyShot`,
            s,
            cat === 'penaltyShot',
            `${id} ${e.period} ${e.time}`,
         );
         tally(
            `ev.${name}.extraAttacker`,
            s,
            cat === 'extraAttacker',
            `${id} ${e.period} ${e.time}`,
         );
         if (cat === 'penaltyShot') {
            tally(`ps.${name}.plLabelIs5v5`, s, convLabel(e.pl) === '5v5');
            continue;
         }
         const differ = !sameSit(e.json, e.pl);
         tally(
            `ev.${name}.jsonVsPlOnIce`,
            s,
            differ,
            `${id} p${e.period} ${e.time} json ${rawLabel(e.json)} pl ${rawLabel(e.pl)}`,
         );
         if (!differ) continue;
         tally(
            `edge.${name}.withinTenSecondsOfPenaltyStartOrExpiry`,
            s,
            nearPenaltyEdge(game, e.period, e.time),
            `${id} p${e.period} ${e.time}`,
         );
         const sj = strengthOf(convLabel(e.json));
         const sp = strengthOf(convLabel(e.pl));
         const col = e.plStrength;
         const verdict =
            sj === sp
               ? 'sameStrengthClass'
               : col === sj
                 ? 'plColumnSupportsJson'
                 : col === sp
                   ? 'plColumnSupportsPlOnIce'
                   : 'neither';
         for (const v of [
            'sameStrengthClass',
            'plColumnSupportsJson',
            'plColumnSupportsPlOnIce',
            'neither',
         ])
            tally(
               `ev.${name}.diffVerdict.${v}`,
               s,
               v === verdict,
               `${id} p${e.period} ${e.time} json ${rawLabel(e.json)} pl ${rawLabel(e.pl)} col ${col}`,
            );
      }
   }

   // --- JSON: is each goal also listed as a shot-on-goal at the same time? ---
   {
      const plays = game.pbp.plays.filter(
         (p) => p.periodDescriptor.periodType !== 'SO',
      );
      const goalsJson = plays.filter((p) => p.typeDescKey === 'goal');
      let dup = 0;
      for (const g of goalsJson)
         if (
            plays.some(
               (p) =>
                  p.typeDescKey === 'shot-on-goal' &&
                  p.periodDescriptor.number === g.periodDescriptor.number &&
                  p.timeInPeriod === g.timeInPeriod &&
                  p.details?.eventOwnerTeamId ===
                     g.details?.eventOwnerTeamId,
            )
         )
            dup++;
      if (goalsJson.length)
         tally(
            'dupGoal.gameHasGoalAlsoAsShot',
            s,
            dup > 0,
            `${id} ${game.kind} (${dup}/${goalsJson.length})`,
         );
   }

   // --- PL strength column vs the two situation sources, per event ---
   for (const e of events) {
      if (!e.hasPl || !e.plStrength) continue;
      const name = e.kind === 'FAC' ? 'faceoff' : 'shot';
      if (e.pl)
         tally(
            `col.${name}.plOnIceDiffers`,
            s,
            strengthOf(convLabel(e.pl)) !== e.plStrength,
            `${id} p${e.period} ${e.time}`,
         );
      if (e.json && e.hasJson)
         tally(
            `col.${name}.jsonDiffers`,
            s,
            strengthOf(convLabel(e.json)) !== e.plStrength,
            `${id} p${e.period} ${e.time}`,
         );
   }
   for (const kind of ['FAC', 'SOG'] as const) {
      const name = kind === 'FAC' ? 'faceoff' : 'shot';
      const withCol = events.filter(
         (e) =>
            e.kind === kind &&
            e.hasPl &&
            e.hasJson &&
            e.json &&
            e.plStrength,
      );
      if (withCol.length) {
         const bad = withCol.filter(
            (e) => e.json && strengthOf(convLabel(e.json)) !== e.plStrength,
         ).length;
         tally(
            `colGame.${name}.jsonDiffersGame`,
            s,
            bad > 0,
            `${id} (${bad}/${withCol.length})`,
         );
      }
      for (const e of events) {
         if (e.kind !== kind || !e.hasPl || !e.pl || !e.plStrength)
            continue;
         const j = e.json;
         if (j && e.hasJson) {
            tally(
               `colSpecial.${name}.extraAttackerColDiffersFromConv`,
               s,
               strengthOf(convLabel(j)) !== e.plStrength &&
                  !isPenaltyShot(j) &&
                  (!j.own.goalie || !j.opp.goalie),
               `${id} p${e.period} ${e.time} ${rawLabel(j)} col ${e.plStrength}`,
            );
            tally(
               `colSpecial.${name}.penaltyShotColIsEV`,
               s,
               isPenaltyShot(j) && e.plStrength === 'EV',
               `${id} p${e.period} ${e.time} col ${e.plStrength}`,
            );
         }
      }
   }
   const flip = (c: string): string =>
      c === 'PP' ? 'SH' : c === 'SH' ? 'PP' : c;
   type Cls = Record<string, number>;
   /** EV/PP/SH counts for one team from the three sources. */
   const classCounts = (
      kind: Kind,
      team: number,
      source: 'json' | 'pl' | 'col',
   ): Cls => {
      const out: Cls = { EV: 0, PP: 0, SH: 0 };
      for (const e of events) {
         if (e.kind !== kind) continue;
         if (kind === 'SOG' && e.team !== team) continue;
         if (source === 'json' ? !e.hasJson || !e.json : !e.hasPl) continue;
         let cls: string | null;
         // For faceoffs both teams count the faceoff; the loser has the mirror strength.
         const mine = e.team === team;
         if (source === 'col') cls = e.plStrength;
         else {
            const sit = source === 'json' ? e.json : e.pl;
            cls = sit ? strengthOf(convLabel(sit)) : null;
         }
         if (!cls) continue;
         if (kind === 'FAC' && !mine) cls = flip(cls);
         out[cls] = (out[cls] ?? 0) + 1;
      }
      return out;
   };
   const sameCls = (a: Cls, b: Cls): boolean =>
      a.EV === b.EV && a.PP === b.PP && a.SH === b.SH;

   // --- SS ---
   const ss = ok(game.ss);
   if (game.ss.present) {
      tally('parse.SS', s, !ss, String(id));
      if (ss) tally('warn.SS', s, ss.warnings.length > 0, String(id));
   }
   if (ss) {
      const jsonComplete = events
         .filter((e) => e.kind === 'SOG' && e.hasJson)
         .every((e) => e.json !== null);
      const jsonHas = events.some((e) => e.kind === 'SOG' && e.hasJson);
      const reportMap = new Map<string, string>();
      for (const team of [ss.awayTeam, ss.homeTeam])
         for (const [lab, c] of Object.entries(team.total.situations))
            if (c.shots > 0)
               reportMap.set(`${team.id}|${lab}`, `${c.goals},${c.shots}`);
      const restrict = (m: Map<string, string>): Map<string, string> =>
         new Map([...m].filter(([k]) => NINE.has(k.split('|')[1] ?? '')));
      const sources: ('json' | 'pl')[] = [];
      if (jsonHas && jsonComplete) sources.push('json');
      if (pl) sources.push('pl');
      const results: Record<string, boolean> = {};
      for (const src of sources) {
         for (const variant of ['conv', 'raw'] as const) {
            const derived = shotCounts(events, src, variant);
            const eq = sameMap(restrict(derived), reportMap);
            results[`${src}.${variant}`] = eq;
            tally(`ss.eq.${src}.${variant}`, s, !eq, `${id}`);
            if (variant === 'conv')
               debugDiff(`SS ${src}`, id, restrict(derived), reportMap);
         }
      }
      const j = results['json.conv'];
      const p = results['pl.conv'];
      if (j !== undefined && p !== undefined && (!j || !p))
         tally(
            `ss.siding.${j ? 'json' : p ? 'pl' : 'neither'}`,
            s,
            true,
            String(id),
         );
      // EV/PP/SH totals per team vs each source
      const jsonCodes = jsonHas && jsonComplete;
      for (const team of [ss.awayTeam, ss.homeTeam]) {
         const rep: Cls = {
            EV: team.total.EV.shots,
            PP: team.total.PP.shots,
            SH: team.total.SH.shots,
         };
         if (pl)
            tally(
               'ss.classVsPlColumn',
               s,
               !sameCls(rep, classCounts('SOG', team.id, 'col')),
               `${id} team ${team.id}`,
            );
         if (pl)
            tally(
               'ss.classVsPlOnIce',
               s,
               !sameCls(rep, classCounts('SOG', team.id, 'pl')),
               `${id} team ${team.id}`,
            );
         if (jsonCodes)
            tally(
               'ss.classVsJson',
               s,
               !sameCls(rep, classCounts('SOG', team.id, 'json')),
               `${id} team ${team.id}`,
            );
      }
      // Empty-net goals: does SS leave them out?
      for (const team of [ss.awayTeam, ss.homeTeam]) {
         const plShots = events.filter(
            (e) => e.kind === 'SOG' && e.hasPl && e.team === team.id,
         );
         const emptyNet = plShots.filter(
            (e) => e.goal && e.pl && !e.pl.opp.goalie,
         ).length;
         if (pl) {
            tally(
               'ss.totalVsPlShots',
               s,
               team.total.total.shots !== plShots.length,
               `${id} team ${team.id} report ${team.total.total.shots} pl ${plShots.length}`,
            );
            tally(
               'ss.totalVsPlShotsExclEmptyNet',
               s,
               team.total.total.shots !== plShots.length - emptyNet,
               `${id} team ${team.id} report ${team.total.total.shots} pl-excl-EN ${plShots.length - emptyNet}`,
            );
            tally(
               'ss.emptyNetGoalsInPl',
               s,
               emptyNet > 0,
               `${id} team ${team.id} (${emptyNet})`,
            );
         }
      }
      // total shots per team vs JSON shots on goal + goals
      for (const team of [ss.awayTeam, ss.homeTeam]) {
         const jsonShots = events.filter(
            (e) => e.kind === 'SOG' && e.hasJson && e.team === team.id,
         ).length;
         tally(
            'ss.totalShotsVsJson',
            s,
            team.total.total.shots !== jsonShots,
            `${id} team ${team.id} report ${team.total.total.shots} json ${jsonShots}`,
         );
      }
   }

   // --- FS ---
   const fs = ok(game.fs);
   if (game.fs.present) {
      tally('parse.FS', s, !fs, String(id));
      if (fs) tally('warn.FS', s, fs.warnings.length > 0, String(id));
   }
   if (fs) {
      const sixes = [fs.awayTeam, fs.homeTeam].flatMap((t) =>
         t.strengths
            .filter((r) => /6/.test(r.strength))
            .map((r) => r.strength),
      );
      tally(
         'fs.printsSixSkaterLabel',
         s,
         sixes.length > 0,
         `${id} ${sixes.join(',')}`,
      );
      const faceoffCounts = (
         source: 'json' | 'pl',
         variant: Variant,
      ): Map<string, string> => {
         const m = new Map<string, number[]>();
         const bump = (
            team: number,
            sit: Sit,
            zone: Zone,
            won: boolean,
         ): void => {
            const k = `${team}|${label(sit, variant)}`;
            const c = m.get(k) ?? [0, 0, 0, 0, 0, 0];
            const base = zone === 'O' ? 0 : zone === 'D' ? 2 : 4;
            c[base + 1] = (c[base + 1] ?? 0) + 1;
            if (won) c[base] = (c[base] ?? 0) + 1;
            m.set(k, c);
         };
         for (const e of events) {
            if (e.kind !== 'FAC' || !e.zone) continue;
            const sit = source === 'json' ? e.json : e.pl;
            if (!sit || (source === 'json' ? !e.hasJson : !e.hasPl))
               continue;
            const other =
               e.team === game.pbp.awayTeam.id
                  ? game.pbp.homeTeam.id
                  : game.pbp.awayTeam.id;
            const flip: Zone =
               e.zone === 'O' ? 'D' : e.zone === 'D' ? 'O' : 'N';
            bump(e.team, sit, e.zone, true);
            bump(other, { own: sit.opp, opp: sit.own }, flip, false);
         }
         return new Map([...m].map(([k, c]) => [k, c.join(',')]));
      };
      const reportMap = new Map<string, string>();
      for (const team of [fs.awayTeam, fs.homeTeam])
         for (const row of team.strengths) {
            const z = row;
            const c = [
               z.offensive.won,
               z.offensive.total,
               z.defensive.won,
               z.defensive.total,
               z.neutral.won,
               z.neutral.total,
            ];
            if (c.some((x) => x > 0))
               reportMap.set(`${team.id}|${row.strength}`, c.join(','));
         }
      const jsonHas = events.some((e) => e.kind === 'FAC' && e.hasJson);
      const jsonComplete = events
         .filter((e) => e.kind === 'FAC' && e.hasJson)
         .every((e) => e.json !== null);
      const sources: ('json' | 'pl')[] = [];
      if (jsonHas && jsonComplete) sources.push('json');
      if (pl) sources.push('pl');
      const results: Record<string, boolean> = {};
      for (const src of sources)
         for (const variant of ['conv', 'raw'] as const) {
            const eq = sameMap(faceoffCounts(src, variant), reportMap);
            results[`${src}.${variant}`] = eq;
            tally(`fs.eq.${src}.${variant}`, s, !eq, String(id));
            if (variant === 'conv')
               debugDiff(
                  `FS ${src}`,
                  id,
                  faceoffCounts(src, variant),
                  reportMap,
               );
         }
      const j = results['json.conv'];
      const p = results['pl.conv'];
      if (j !== undefined && p !== undefined && (!j || !p))
         tally(
            `fs.siding.${j ? 'json' : p ? 'pl' : 'neither'}`,
            s,
            true,
            String(id),
         );
      for (const team of [fs.awayTeam, fs.homeTeam]) {
         const rep: Cls = {
            EV: team.periodTotals.ev.total,
            PP: team.periodTotals.pp.total,
            SH: team.periodTotals.sh.total,
         };
         if (pl)
            tally(
               'fs.classVsPlColumn',
               s,
               !sameCls(rep, classCounts('FAC', team.id, 'col')),
               `${id} team ${team.id}`,
            );
         if (pl)
            tally(
               'fs.classVsPlOnIce',
               s,
               !sameCls(rep, classCounts('FAC', team.id, 'pl')),
               `${id} team ${team.id}`,
            );
         if (jsonHas && jsonComplete)
            tally(
               'fs.classVsJson',
               s,
               !sameCls(rep, classCounts('FAC', team.id, 'json')),
               `${id} team ${team.id}`,
            );
      }
      // faceoff totals regardless of strength
      for (const team of [fs.awayTeam, fs.homeTeam]) {
         const jsonTotal = events.filter(
            (e) => e.kind === 'FAC' && e.hasJson,
         ).length;
         const plTotal = events.filter(
            (e) => e.kind === 'FAC' && e.hasPl,
         ).length;
         if (team === fs.awayTeam) {
            tally(
               'fs.totalVsPl',
               s,
               team.totals.total.total !== plTotal,
               `${id} report ${team.totals.total.total} pl ${plTotal}`,
            );
            if (jsonHas)
               tally(
                  'fs.totalVsJson',
                  s,
                  team.totals.total.total !== jsonTotal,
                  `${id} report ${team.totals.total.total} json ${jsonTotal}`,
               );
         }
      }
   }

   // --- FC: per-player totals ---
   const fc = ok(game.fc);
   if (game.fc.present) {
      tally('parse.FC', s, !fc, String(id));
      if (fc) tally('warn.FC', s, fc.warnings.length > 0, String(id));
   }
   if (fc) {
      const playerMap = (source: 'json' | 'pl'): Map<number, string> => {
         const m = new Map<number, [number, number]>();
         for (const e of events) {
            if (e.kind !== 'FAC') continue;
            if (source === 'json' ? !e.hasJson : !e.hasPl) continue;
            if (e.winner === null || e.loser === null) continue;
            const w = m.get(e.winner) ?? [0, 0];
            w[0]++;
            w[1]++;
            m.set(e.winner, w);
            const l = m.get(e.loser) ?? [0, 0];
            l[1]++;
            m.set(e.loser, l);
         }
         return new Map([...m].map(([k, c]) => [k, c.join('/')]));
      };
      const reportPlayers = new Map<number, string>();
      for (const team of [fc.awayTeam, fc.homeTeam])
         for (const line of team.players)
            if (line.zones.total.total > 0)
               reportPlayers.set(
                  line.player.playerId,
                  `${line.zones.total.won}/${line.zones.total.total}`,
               );
      const same = (
         a: Map<number, string>,
         b: Map<number, string>,
      ): boolean =>
         a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
      const jsonHas = events.some((e) => e.kind === 'FAC' && e.hasJson);
      if (jsonHas)
         tally(
            'fc.eq.json',
            s,
            !same(playerMap('json'), reportPlayers),
            String(id),
         );
      if (pl)
         tally(
            'fc.eq.pl',
            s,
            !same(playerMap('pl'), reportPlayers),
            String(id),
         );
      if (process.env.DEBUG_GAME === String(id)) {
         const d = playerMap('pl');
         for (const k of new Set([...d.keys(), ...reportPlayers.keys()]))
            if (d.get(k) !== reportPlayers.get(k))
               console.log(
                  `FC ${k}: pl ${d.get(k)} report ${reportPlayers.get(k)}`,
               );
      }
   }
}

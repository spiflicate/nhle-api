/**
 * One check per public library function, called with ids that have
 * data. Stable ids point at a finished season, game and draft, so their
 * shapes should only change when the NHL APIs do.
 */
import { reportParams } from '#/api/edge-stats/query.ts';
import { adv, gc, reports, stats, video } from '#/api/index.ts';
import { edgeStatsClient } from '#/client/index.ts';
import type { APIResult } from '#/client/types.ts';
import { ErrorCategory, NHLError } from '#/errors/index.ts';

const SEASON = 20242025;
const REG = 2;
const YEAR = 2025; // 2025 playoffs and draft
const SERIES = 'A';
const GAME = 2024020500; // a 2024-25 regular season game
const DATE = '2025-01-15';
const MONTH = '2025-01';
const TEAM = 'TOR';
const TEAM_ID = 10; // TOR
const FRANCHISE_ID = 5; // TOR
const SKATER = 8478402; // Connor McDavid
const VIDEO = 6366156642112; // first goal of GAME
const GOALIE = 8478048; // Igor Shesterkin
const RETIRED = 8447400; // Wayne Gretzky: no team, no draft, no TOI

export interface DriftCheck {
   /** `namespace.function`, plus a variant in parentheses when needed */
   name: string;
   run: () => Promise<APIResult<unknown>>;
   /**
    * The error class the call must fail with. Checks without one must
    * succeed, and their data shape is compared with the baseline.
    */
   expectError?: string;
   /**
    * Data depends on today's date or the caller's location (current
    * scoreboard, draft tracker), so an empty result is normal, fields
    * missing today are only noted, and `--update` adds to the baseline
    * rather than replacing it.
    */
   volatile?: boolean;
}

// The adv top-10 lists are called without filters, so the checks also
// cover the default filter values.

/** A goal in GAME, for the replay endpoints */
async function goalEventId(): Promise<number> {
   const pbp = await gc.game.playByPlay(GAME);
   const goal = pbp.success
      ? pbp.data.plays.find((play) => play.typeDescKey === 'goal')
      : undefined;
   if (!goal) throw new Error(`no goal found in game ${GAME}`);
   return goal.eventId;
}

const gamecenter: DriftCheck[] = [
   // gc.game
   { name: 'gc.game.boxscore', run: () => gc.game.boxscore(GAME) },
   { name: 'gc.game.landing', run: () => gc.game.landing(GAME) },
   { name: 'gc.game.playByPlay', run: () => gc.game.playByPlay(GAME) },
   { name: 'gc.game.reports', run: () => gc.game.reports(GAME) },
   {
      name: 'gc.game.wsc.gameStory',
      run: () => gc.game.wsc.gameStory(GAME),
   },
   {
      name: 'gc.game.wsc.playByPlay',
      run: () => gc.game.wsc.playByPlay(GAME),
   },
   {
      name: 'gc.game.pptReplay.goal',
      run: async () => gc.game.pptReplay.goal(GAME, await goalEventId()),
   },
   {
      name: 'gc.game.pptReplay.event',
      run: async () => gc.game.pptReplay.event(GAME, await goalEventId()),
   },
   {
      name: 'gc.game.pptReplay.frames',
      run: async () => gc.game.pptReplay.frames(GAME, await goalEventId()),
   },
   {
      name: 'gc.game.officialReport.toiShift',
      run: () => gc.game.officialReport.toiShift(GAME, 'CAR'),
   },
   { name: 'gc.game.schedule', run: () => gc.game.schedule(DATE) },
   {
      name: 'gc.game.scheduleCalendar',
      run: () => gc.game.scheduleCalendar(DATE),
   },
   {
      name: 'gc.game.networkTVSchedule',
      run: () => gc.game.networkTVSchedule(DATE),
   },
   {
      name: 'gc.game.playoffBracket',
      run: () => gc.game.playoffBracket(YEAR),
   },
   {
      name: 'gc.game.playoffSeries',
      run: () => gc.game.playoffSeries(SEASON),
   },
   {
      name: 'gc.game.playoffSeriesSchedule',
      run: () => gc.game.playoffSeriesSchedule(SERIES, SEASON),
   },
   {
      // Retired upstream; this flags the endpoint if it comes back
      name: 'gc.game.whereToWatch',
      run: () => gc.game.whereToWatch(),
      expectError: 'NotFoundError',
   },

   // gc.score, gc.scoreboard
   { name: 'gc.score', run: () => gc.score(DATE) },
   { name: 'gc.scoreboard', run: () => gc.scoreboard(), volatile: true },

   // gc.player
   { name: 'gc.player.landing', run: () => gc.player.landing(SKATER) },
   {
      name: 'gc.player.landing (goalie)',
      run: () => gc.player.landing(GOALIE),
   },
   {
      name: 'gc.player.gameLog',
      run: () => gc.player.gameLog(SKATER, SEASON, REG),
   },
   {
      name: 'gc.player.gameLog (goalie)',
      run: () => gc.player.gameLog(GOALIE, SEASON, REG),
   },
   {
      name: 'gc.player.spotlight',
      run: () => gc.player.spotlight(),
      volatile: true,
   },
   { name: 'gc.player.search', run: () => gc.player.search('mcdavid') },
   {
      name: 'gc.player.statsLeaders.skaters',
      run: () => gc.player.statsLeaders.skaters(SEASON, REG),
   },
   {
      name: 'gc.player.statsLeaders.goalies',
      run: () => gc.player.statsLeaders.goalies(SEASON, REG),
   },
   {
      name: 'gc.player.statsLeaders.skaters (categories, all players)',
      run: () =>
         gc.player.statsLeaders.skaters(SEASON, REG, {
            categories: ['points', 'goals'],
            limit: -1,
         }),
   },
   {
      name: 'gc.player.statsLeaders.goalies (categories, limit)',
      run: () =>
         gc.player.statsLeaders.goalies(SEASON, REG, {
            categories: ['goalsAgainstAverage', 'savePctg'],
            limit: 10,
         }),
   },

   // gc.player.v2: home, bio and stats show this season's games and the
   // current roster, so their shapes for active players change over time.
   // Their baselines also hold the shapes of other active players.
   { name: 'gc.player.v2.header', run: () => gc.player.v2.header(SKATER) },
   {
      name: 'gc.player.v2.header (goalie)',
      run: () => gc.player.v2.header(GOALIE),
   },
   {
      name: 'gc.player.v2.header (retired)',
      run: () => gc.player.v2.header(RETIRED),
   },
   {
      name: 'gc.player.v2.home',
      run: () => gc.player.v2.home(SKATER),
      volatile: true,
   },
   {
      name: 'gc.player.v2.home (goalie)',
      run: () => gc.player.v2.home(GOALIE),
      volatile: true,
   },
   {
      name: 'gc.player.v2.home (retired)',
      run: () => gc.player.v2.home(RETIRED),
   },
   {
      name: 'gc.player.v2.bio',
      run: () => gc.player.v2.bio(SKATER),
      volatile: true,
   },
   {
      name: 'gc.player.v2.bio (goalie)',
      run: () => gc.player.v2.bio(GOALIE),
      volatile: true,
   },
   {
      name: 'gc.player.v2.bio (retired)',
      run: () => gc.player.v2.bio(RETIRED),
   },
   {
      name: 'gc.player.v2.stats',
      run: () => gc.player.v2.stats(SKATER),
      volatile: true,
   },
   {
      name: 'gc.player.v2.stats (goalie)',
      run: () => gc.player.v2.stats(GOALIE),
      volatile: true,
   },
   {
      name: 'gc.player.v2.stats (retired)',
      run: () => gc.player.v2.stats(RETIRED),
   },
   {
      name: 'gc.player.v2.gameLog',
      run: () => gc.player.v2.gameLog(SKATER, SEASON, REG),
   },
   {
      name: 'gc.player.v2.gameLog (goalie)',
      run: () => gc.player.v2.gameLog(GOALIE, SEASON, REG),
   },
   {
      name: 'gc.player.v2.gameLog (retired)',
      run: () => gc.player.v2.gameLog(RETIRED, 19851986, REG),
   },

   // gc.team
   {
      name: 'gc.team.rosterSeasons',
      run: () => gc.team.rosterSeasons(TEAM),
   },
   { name: 'gc.team.roster', run: () => gc.team.roster(TEAM, SEASON) },
   { name: 'gc.team.prospects', run: () => gc.team.prospects(TEAM) },
   { name: 'gc.team.stats', run: () => gc.team.stats(TEAM, SEASON, REG) },
   {
      name: 'gc.team.statsSeason',
      run: () => gc.team.statsSeason(TEAM),
   },
   { name: 'gc.team.standings', run: () => gc.team.standings(DATE) },
   {
      name: 'gc.team.standingsSeason',
      run: () => gc.team.standingsSeason(),
   },
   {
      name: 'gc.team.schedule.season',
      run: () => gc.team.schedule.season(TEAM, SEASON),
   },
   {
      name: 'gc.team.schedule.month',
      run: () => gc.team.schedule.month(TEAM, MONTH),
   },
   {
      // MTL has fields TOR lacks: howToWatch, howToWatchFr, calendarUrlFr
      name: 'gc.team.schedule.month (MTL)',
      run: () => gc.team.schedule.month('MTL', MONTH),
   },
   {
      name: 'gc.team.schedule.week',
      run: () => gc.team.schedule.week(TEAM, DATE),
   },

   // gc.draft
   { name: 'gc.draft.picks', run: () => gc.draft.picks(YEAR, 1) },
   { name: 'gc.draft.picks (all rounds)', run: () => gc.draft.picks(YEAR) },
   {
      name: 'gc.draft.rankings (skatersNA)',
      run: () => gc.draft.rankings(YEAR).skatersNA(),
   },
   {
      name: 'gc.draft.rankings (goaliesIntl)',
      run: () => gc.draft.rankings(YEAR).goaliesIntl(),
   },
   {
      name: 'gc.draft.tracker',
      run: () => gc.draft.tracker(),
      volatile: true,
   },

   // gc.misc
   { name: 'gc.misc.seasons', run: () => gc.misc.seasons() },
   {
      name: 'gc.misc.meta.lookup',
      // Gretzky has no current team, so currentTeams[] is empty for him
      run: () =>
         gc.misc.meta.lookup({
            players: [SKATER, GOALIE, 8447400],
            teams: [TEAM, 'EDM'],
         }),
   },
   { name: 'gc.misc.meta.game', run: () => gc.misc.meta.game(GAME) },
   {
      name: 'gc.misc.meta.playoffSeries',
      run: () => gc.misc.meta.playoffSeries(SERIES, YEAR),
   },
   {
      name: 'gc.misc.postalLookup',
      run: () => gc.misc.postalLookup('M5V3L9'),
   },
   {
      name: 'gc.misc.postalLookup (US)',
      run: () => gc.misc.postalLookup('10001'),
   },
   {
      name: 'gc.misc.location',
      run: () => gc.misc.location(),
      volatile: true,
   },
   {
      name: 'gc.misc.partnerGame',
      run: () => gc.misc.partnerGame('CA'),
      volatile: true,
   },

   // Error behaviour the client depends on
   {
      name: 'gc.game.landing (unknown game)',
      // A valid id past the last game of 2015-16 (1,230 games)
      run: () => gc.game.landing(2015021312),
      expectError: 'NotFoundError',
   },
   {
      name: 'gc.game.pptReplay.frames (no replay)',
      // Event 52 is GAME's first period-start; only goals have a file
      run: () => gc.game.pptReplay.frames(GAME, 52),
      expectError: 'ClientError',
   },
   {
      name: 'gc.game.officialReport.toiShift (team not in game)',
      run: () => gc.game.officialReport.toiShift(GAME, TEAM),
      expectError: 'NotFoundError',
   },
];

const edge: DriftCheck[] = [
   {
      name: 'adv.byTheNumbers',
      run: () => adv.byTheNumbers(),
      volatile: true,
   },

   // adv.skaters
   {
      name: 'adv.skaters.detail',
      run: () => adv.skaters.detail(SKATER, SEASON, REG),
   },
   {
      name: 'adv.skaters.comparison',
      run: () => adv.skaters.comparison(SKATER, SEASON, REG),
   },
   {
      name: 'adv.skaters.leaders',
      run: () => adv.skaters.leaders(SEASON, REG),
   },
   {
      name: 'adv.skaters.shotLocation',
      run: () => adv.skaters.shotLocation(SKATER, SEASON, REG),
   },
   {
      name: 'adv.skaters.shotSpeed',
      run: () => adv.skaters.shotSpeed(SKATER, SEASON, REG),
   },
   {
      name: 'adv.skaters.skatingDistance',
      run: () => adv.skaters.skatingDistance(SKATER, SEASON, REG),
   },
   {
      name: 'adv.skaters.skatingSpeed',
      run: () => adv.skaters.skatingSpeed(SKATER, SEASON, REG),
   },
   {
      name: 'adv.skaters.zoneTime',
      run: () => adv.skaters.zoneTime(SKATER, SEASON, REG),
   },
   {
      name: 'adv.skaters.top10.distance',
      run: () => adv.skaters.top10.distance(SEASON, REG),
   },
   {
      name: 'adv.skaters.top10.shotLocation',
      run: () => adv.skaters.top10.shotLocation(SEASON, REG),
   },
   {
      name: 'adv.skaters.top10.shotSpeed',
      run: () => adv.skaters.top10.shotSpeed(SEASON, REG),
   },
   {
      name: 'adv.skaters.top10.speed',
      run: () => adv.skaters.top10.speed(SEASON, REG),
   },
   {
      name: 'adv.skaters.top10.zoneTime',
      run: () => adv.skaters.top10.zoneTime(SEASON, REG),
   },

   // adv.goalies
   {
      name: 'adv.goalies.player',
      run: () => adv.goalies.player(GOALIE, SEASON, REG),
   },
   {
      name: 'adv.goalies.compare',
      run: () => adv.goalies.compare(GOALIE, SEASON, REG),
   },
   {
      name: 'adv.goalies.leaders',
      run: () => adv.goalies.leaders(SEASON, REG),
   },
   {
      name: 'adv.goalies.savePercentage',
      run: () => adv.goalies.savePercentage(GOALIE, SEASON, REG),
   },
   {
      name: 'adv.goalies.savePercentage5v5',
      run: () => adv.goalies.savePercentage5v5(GOALIE, SEASON, REG),
   },
   {
      name: 'adv.goalies.saveLocation',
      run: () => adv.goalies.saveLocation(GOALIE, SEASON, REG),
   },
   {
      name: 'adv.goalies.top10.savePercentage',
      run: () => adv.goalies.top10.savePercentage(SEASON, REG),
   },
   {
      name: 'adv.goalies.top10.savePercentage5v5',
      run: () => adv.goalies.top10.savePercentage5v5(SEASON, REG),
   },
   {
      name: 'adv.goalies.top10.saveLocation',
      run: () => adv.goalies.top10.saveLocation(SEASON, REG),
   },

   // adv.teams
   {
      name: 'adv.teams.stats',
      run: () => adv.teams.stats(TEAM_ID, SEASON, REG),
   },
   {
      name: 'adv.teams.compare',
      run: () => adv.teams.compare(TEAM_ID, SEASON, REG),
   },
   {
      name: 'adv.teams.leaders',
      run: () => adv.teams.leaders(SEASON, REG),
   },
   {
      name: 'adv.teams.shotLocation',
      run: () => adv.teams.shotLocation(TEAM_ID, SEASON, REG),
   },
   {
      name: 'adv.teams.shotSpeed',
      run: () => adv.teams.shotSpeed(TEAM_ID, SEASON, REG),
   },
   {
      name: 'adv.teams.skatingDistance',
      run: () => adv.teams.skatingDistance(TEAM_ID, SEASON, REG),
   },
   {
      name: 'adv.teams.skatingSpeed',
      run: () => adv.teams.skatingSpeed(TEAM_ID, SEASON, REG),
   },
   {
      name: 'adv.teams.zoneTime',
      run: () => adv.teams.zoneTime(TEAM_ID, SEASON, REG),
   },
   {
      name: 'adv.teams.top10.shotLocation',
      run: () => adv.teams.top10.shotLocation(SEASON, REG),
   },
   {
      name: 'adv.teams.top10.shotSpeed',
      run: () => adv.teams.top10.shotSpeed(SEASON, REG),
   },
   {
      name: 'adv.teams.top10.skatingDistance',
      run: () => adv.teams.top10.skatingDistance(SEASON, REG),
   },
   {
      name: 'adv.teams.top10.skatingSpeed',
      run: () => adv.teams.top10.skatingSpeed(SEASON, REG),
   },
   {
      name: 'adv.teams.top10.zoneTime',
      run: () => adv.teams.top10.zoneTime(SEASON, REG),
   },
];

/** Season filters for the stats API (field names differ per endpoint) */
const STATS_SEASON = `seasonId=${SEASON} and gameTypeId=${REG}`;
const LEADERS_SEASON = `season=${SEASON} and gameType=${REG}`;
const FILTERS = { seasonId: SEASON, gameTypeId: REG };
const PAGE = { limit: 5 };

const statsApi: DriftCheck[] = [
   // stats.skaters
   {
      name: 'stats.skaters.getPlayerInfo',
      run: () =>
         stats.skaters.getPlayerInfo({ cayenneExp: `id=${SKATER}` }),
   },
   {
      name: 'stats.skaters.getLeaders',
      run: () =>
         stats.skaters.getLeaders('points', { cayenneExp: LEADERS_SEASON }),
   },
   {
      name: 'stats.skaters.getMilestones',
      run: () => stats.skaters.getMilestones(),
      volatile: true,
   },
   {
      name: 'stats.skaters.getStats',
      run: () =>
         stats.skaters.getStats('summary', {
            cayenneExp: STATS_SEASON,
            ...PAGE,
         }),
   },
   {
      name: 'stats.skaters.getStatsWithParams',
      run: () =>
         stats.skaters.getStatsWithParams('realtime', {
            cayenneExp: STATS_SEASON,
            ...PAGE,
         }),
   },
   {
      name: 'stats.skaters.getStatsWithBuilder',
      run: () =>
         stats.skaters.getStatsWithBuilder('timeonice', (q) => ({
            cayenneExp: q
               .equals('seasonId', SEASON)
               .equals('gameTypeId', REG)
               .build(),
            ...PAGE,
         })),
   },
   {
      name: 'stats.skaters.getStatsWithFilters',
      run: () =>
         stats.skaters.getStatsWithFilters('bios', FILTERS, {}, PAGE),
   },
   // stats.goalies
   {
      name: 'stats.goalies.getLeaders',
      run: () =>
         stats.goalies.getLeaders('savePctg', {
            cayenneExp: LEADERS_SEASON,
         }),
   },
   {
      name: 'stats.goalies.getMilestones',
      run: () => stats.goalies.getMilestones(),
      volatile: true,
   },
   {
      name: 'stats.goalies.getStats',
      run: () =>
         stats.goalies.getStats('summary', {
            cayenneExp: STATS_SEASON,
            ...PAGE,
         }),
   },
   {
      name: 'stats.goalies.getStatsWithParams',
      run: () =>
         stats.goalies.getStatsWithParams('advanced', {
            cayenneExp: STATS_SEASON,
            ...PAGE,
         }),
   },
   {
      name: 'stats.goalies.getStatsWithBuilder',
      run: () =>
         stats.goalies.getStatsWithBuilder('savesByStrength', (q) => ({
            cayenneExp: q
               .equals('seasonId', SEASON)
               .equals('gameTypeId', REG)
               .build(),
            ...PAGE,
         })),
   },
   {
      name: 'stats.goalies.getStatsWithFilters',
      run: () =>
         stats.goalies.getStatsWithFilters('bios', FILTERS, {}, PAGE),
   },
   // stats.teams
   { name: 'stats.teams.getAll', run: () => stats.teams.getAll() },
   {
      name: 'stats.teams.getById',
      run: () => stats.teams.getById(TEAM_ID, { include: 'logos' }),
   },
   {
      name: 'stats.teams.getStats',
      run: () =>
         stats.teams.getStats('summary', { cayenneExp: STATS_SEASON }),
   },
   {
      name: 'stats.teams.getStatsWithParams',
      run: () =>
         stats.teams.getStatsWithParams('powerplay', {
            cayenneExp: STATS_SEASON,
            ...PAGE,
         }),
   },
   {
      name: 'stats.teams.getStatsWithBuilder',
      run: () =>
         stats.teams.getStatsWithBuilder('realtime', (q) => ({
            cayenneExp: q
               .equals('seasonId', SEASON)
               .equals('gameTypeId', REG)
               .build(),
            ...PAGE,
         })),
   },
   {
      name: 'stats.teams.getStatsWithFilters',
      run: () =>
         stats.teams.getStatsWithFilters('penaltykill', FILTERS, {}, PAGE),
   },
   // Report request shapes. Since December 2026 the report endpoints
   // reject anything but nhl.com's own request shape (see
   // src/api/edge-stats/query.ts and docs/STATS_API_QUIRKS.md), so cover
   // the shapes callers send:
   // season ranges, aggregates, per-game rows, sorts and paging.
   {
      name: 'stats.skaters.getStats (season range, aggregate, sort)',
      run: () =>
         stats.skaters.getStats('summary', {
            cayenneExp: `seasonId>=20202021 and seasonId<=${SEASON} and gameTypeId=${REG}`,
            isAggregate: true,
            sort: 'goals',
            dir: 'desc',
            ...PAGE,
         }),
   },
   {
      name: 'stats.skaters.getStats (per game)',
      run: () =>
         stats.skaters.getStats('summary', {
            cayenneExp: STATS_SEASON,
            isGame: true,
            sort: 'points',
            dir: 'desc',
            ...PAGE,
         }),
   },
   {
      name: 'stats.skaters.getStatsWithFilters (franchise, page 2)',
      run: () =>
         stats.skaters.getStatsWithFilters(
            'summary',
            { ...FILTERS, franchiseId: FRANCHISE_ID },
            { sortBy: 'points', direction: 'desc' },
            { limit: 5, start: 5 },
         ),
   },
   {
      name: 'stats.goalies.getStats (JSON sort)',
      run: () =>
         stats.goalies.getStats('summary', {
            cayenneExp: STATS_SEASON,
            sort: '[{"property":"wins","direction":"desc"},{"property":"savePct","direction":"desc"}]',
            ...PAGE,
         }),
   },
   {
      name: 'stats.goalies.getStats (fact filter, strict bounds)',
      run: () =>
         stats.goalies.getStats('summary', {
            cayenneExp: STATS_SEASON,
            factCayenneExp: 'gamesPlayed>20 and savePct>0.9',
            ...PAGE,
         }),
   },
   // gameDate ranges: per-game rows only (isGame), lower bound a bare date,
   // upper bound a date plus exactly ` 23:59:59`, gameTypeId still
   // required, no season. The library doesn't rewrite dates; the caller
   // writes them this way (docs/STATS_API_QUIRKS.md).
   {
      name: 'stats.skaters.getStats (gameDate range)',
      run: () =>
         stats.skaters.getStats('summary', {
            cayenneExp: `gameDate<="2025-01-31 23:59:59" and gameDate>="2025-01-01" and gameTypeId=${REG}`,
            isGame: true,
            ...PAGE,
         }),
   },
   // Value quoting: the endpoints want string columns and flag columns
   // quoted (positionCode="C", isRookie="1"); the library adds the quotes.
   {
      name: 'stats.skaters.getStatsWithFilters (quoted values)',
      run: () =>
         stats.skaters.getStatsWithFilters(
            'summary',
            { ...FILTERS, positionCode: 'C', isRookie: 1 },
            {},
            PAGE,
         ),
   },
   // A fractional bound on a whole-number column is rejected as sent; the
   // library rewrites `>=20.5` to `>=21`.
   {
      name: 'stats.goalies.getStats (fact filter, fractional bound)',
      run: () =>
         stats.goalies.getStats('summary', {
            cayenneExp: STATS_SEASON,
            factCayenneExp: 'gamesPlayed>=20.5',
            ...PAGE,
         }),
   },
   // isGame with isAggregate: accepted through the library as of
   // December 2026. A raw request with both set was rejected
   // ("Unsupported request (PARAM)"), so the library's request shape
   // matters here.
   {
      name: 'stats.skaters.getStats (per game, aggregate)',
      run: () =>
         stats.skaters.getStats('summary', {
            cayenneExp: STATS_SEASON,
            isGame: true,
            isAggregate: true,
            ...PAGE,
         }),
   },
   // Semantics, not shape: the library rewrites strict bounds
   // (`gamesPlayed>20` to `>=21`, `savePct>0.9` to `>=0.900000001`, `<`
   // likewise), so the totals the endpoint returns must match a local
   // strict comparison over every goalie row. The baseline only compares
   // shapes, so a disagreement is reported as a failure here.
   {
      name: 'stats.goalies.getStats (fact bounds select the right rows)',
      run: async () => {
         // 103 goalies in 2024-25: two pages of up to 100
         const pages = [];
         for (const start of [0, 100]) {
            const page = await stats.goalies.getStats('summary', {
               cayenneExp: STATS_SEASON,
               limit: 100,
               start,
            });
            if (!page.success) return page;
            pages.push(page.data);
         }
         const rows = pages.flatMap((page) => page.data);
         const total = pages[0]?.total ?? 0;
         if (rows.length !== total) {
            return {
               success: false,
               error: new NHLError(
                  `fetched ${rows.length} of ${total} goalies`,
                  ErrorCategory.API_ERROR,
               ),
            };
         }
         // An empty (null) value never matches a fact filter, whatever the
         // bound, so it isn't counted here either: it is not 0.
         const count = (
            field: 'gamesPlayed' | 'savePct',
            test: (value: number) => boolean,
         ): number =>
            rows.filter((r) => {
               const value = r[field];
               return typeof value === 'number' && test(value);
            }).length;
         const local = {
            gamesPlayedOver20: count('gamesPlayed', (v) => v > 20),
            savePctOver900: count('savePct', (v) => v > 0.9),
            gamesPlayedUnder20: count('gamesPlayed', (v) => v < 20),
            savePctUnder900: count('savePct', (v) => v < 0.9),
         };
         const queries = {
            gamesPlayedOver20: 'gamesPlayed>20',
            savePctOver900: 'savePct>0.9',
            gamesPlayedUnder20: 'gamesPlayed<20',
            savePctUnder900: 'savePct<0.9',
         } as const;
         const remote: Record<string, number> = {};
         for (const [key, factCayenneExp] of Object.entries(queries)) {
            const res = await stats.goalies.getStats('summary', {
               cayenneExp: STATS_SEASON,
               factCayenneExp,
               limit: 1,
            });
            if (!res.success) return res;
            remote[key] = res.data.total;
         }
         const mismatches = Object.entries(local).filter(
            ([key, count]) => remote[key] !== count,
         );
         if (mismatches.length > 0) {
            return {
               success: false,
               error: new NHLError(
                  `fact bounds select different rows than a local filter: ${mismatches
                     .map(
                        ([key, count]) =>
                           `${key} local ${count} vs API ${remote[key]}`,
                     )
                     .join(', ')}`,
                  ErrorCategory.API_ERROR,
               ),
            };
         }
         return { success: true, data: { agree: true, ...local } };
      },
   },
   {
      name: 'stats.teams.getStats (aggregate)',
      run: () =>
         stats.teams.getStats('summary', {
            cayenneExp: `seasonId>=20202021 and seasonId<=${SEASON} and gameTypeId=${REG}`,
            isAggregate: true,
            sort: 'points',
            dir: 'desc',
            ...PAGE,
         }),
   },
   // Rules the endpoints enforce; these start passing if the NHL relaxes them
   {
      name: 'stats.skaters.getStats (limit -1)',
      run: () =>
         stats.skaters.getStats('summary', {
            cayenneExp: STATS_SEASON,
            limit: -1,
         }),
      expectError: 'ClientError',
   },
   {
      // Sent raw: the library rewrites `>`. When this starts passing, the
      // column-type table can be revisited (docs/STATS_API_QUIRKS.md)
      name: 'stats report factCayenneExp > (rejected)',
      run: () =>
         edgeStatsClient.get('en/goalie/summary', {
            ...reportParams(
               { cayenneExp: STATS_SEASON, ...PAGE },
               'goalie',
            ),
            factCayenneExp: 'gamesPlayed>20',
         }),
      expectError: 'ClientError',
   },
   {
      name: 'stats.skaters.getStatsWithFilters (teamId filter)',
      run: () =>
         stats.skaters.getStatsWithFilters('summary', {
            ...FILTERS,
            teamId: TEAM_ID,
         }),
      expectError: 'ClientError',
   },
   // stats.season
   {
      name: 'stats.season.getSeasons',
      run: () => stats.season.getSeasons(),
   },
   {
      name: 'stats.season.getActiveSeason',
      run: () => stats.season.getActiveSeason(),
   },
   {
      name: 'stats.season.getGames',
      run: () => stats.season.getGames({ cayenneExp: `id=${GAME}` }),
   },
   {
      name: 'stats.season.getShiftChart',
      run: () => stats.season.getShiftChart(GAME),
   },
   { name: 'stats.season.getDraft', run: () => stats.season.getDraft() },
   // stats.misc
   { name: 'stats.misc.getConfig', run: () => stats.misc.getConfig() },
   {
      name: 'stats.misc.getCountries',
      run: () => stats.misc.getCountries(),
   },
   { name: 'stats.misc.getGlossary', run: () => stats.misc.getGlossary() },
   {
      name: 'stats.misc.getFranchises',
      run: () => stats.misc.getFranchises(),
   },
];

const media: DriftCheck[] = [
   { name: 'video.metadata', run: () => video.metadata(VIDEO) },
   {
      name: 'video.metadata (unknown video)',
      run: () => video.metadata(1),
      expectError: 'NotFoundError',
   },
];

/** Every report of GAME, by the URLs `reports.url` builds */
async function reportStatuses(): Promise<APIResult<unknown>> {
   const missing: string[] = [];
   for (const code of reports.REPORT_CODES) {
      const response = await fetch(reports.url(GAME, code), {
         method: 'HEAD',
      });
      if (!response.ok) missing.push(`${code} ${response.status}`);
   }
   if (missing.length > 0) {
      return {
         success: false,
         error: new NHLError(
            `reports missing: ${missing.join(', ')}`,
            ErrorCategory.CLIENT,
         ),
      };
   }
   return { success: true, data: { codes: [...reports.REPORT_CODES] } };
}

const htmlReports: DriftCheck[] = [
   { name: 'reports.url', run: reportStatuses },
   { name: 'reports.gameTimes', run: () => reports.gameTimes(GAME) },
   {
      name: 'reports.gameSummary (raw)',
      run: () => reports.gameSummary(GAME, { raw: true }),
   },
   { name: 'reports.gameSummary', run: () => reports.gameSummary(GAME) },
   { name: 'reports.shifts', run: () => reports.shifts(GAME) },
   {
      name: 'reports.shifts (raw)',
      run: () => reports.shifts(GAME, { raw: true }),
   },
   { name: 'reports.playByPlay', run: () => reports.playByPlay(GAME) },
   {
      // Overtime and a shootout
      name: 'reports.playByPlay (2010-11)',
      run: () => reports.playByPlay(2010020120),
   },
   {
      // The oldest markup the parser supports
      name: 'reports.playByPlay (2007-08)',
      run: () => reports.playByPlay(2007020120),
   },
   {
      name: 'reports.playByPlay (raw)',
      run: () => reports.playByPlay(GAME, { raw: true }),
   },
   { name: 'reports.eventSummary', run: () => reports.eventSummary(GAME) },
   {
      // The oldest markup the parser supports
      name: 'reports.eventSummary (2008-09)',
      run: () => reports.eventSummary(2008020100),
   },
   {
      name: 'reports.eventSummary (raw)',
      run: () => reports.eventSummary(GAME, { raw: true }),
   },
   {
      name: 'reports.faceoffSummary',
      run: () => reports.faceoffSummary(GAME),
   },
   {
      // Overtime
      name: 'reports.faceoffSummary (2010-11)',
      run: () => reports.faceoffSummary(2010020120),
   },
   {
      // The oldest markup the parser supports
      name: 'reports.faceoffSummary (2007-08)',
      run: () => reports.faceoffSummary(2007020120),
   },
   {
      name: 'reports.faceoffSummary (raw)',
      run: () => reports.faceoffSummary(GAME, { raw: true }),
   },
   {
      name: 'reports.faceoffComparison',
      run: () => reports.faceoffComparison(GAME),
   },
   {
      // The oldest markup the parser supports
      name: 'reports.faceoffComparison (2007-08)',
      run: () => reports.faceoffComparison(2007020120),
   },
   {
      name: 'reports.faceoffComparison (2010-11)',
      run: () => reports.faceoffComparison(2010020120),
   },
   {
      name: 'reports.faceoffComparison (raw)',
      run: () => reports.faceoffComparison(GAME, { raw: true }),
   },
   {
      name: 'reports.playingRoster',
      run: () => reports.playingRoster(GAME),
   },
   {
      // The oldest markup the parser supports (officials beside headings)
      name: 'reports.playingRoster (2007-08)',
      run: () => reports.playingRoster(2007020177),
   },
   {
      name: 'reports.playingRoster (2010-11)',
      run: () => reports.playingRoster(2010020120),
   },
   {
      name: 'reports.playingRoster (raw)',
      run: () => reports.playingRoster(GAME, { raw: true }),
   },
   { name: 'reports.shotSummary', run: () => reports.shotSummary(GAME) },
   {
      // The oldest season the parser supports, with overtime and a shootout
      name: 'reports.shotSummary (2010-11)',
      run: () => reports.shotSummary(2010020120),
   },
   {
      // The oldest markup the parser supports
      name: 'reports.shotSummary (2007-08)',
      run: () => reports.shotSummary(2007020100),
   },
   {
      name: 'reports.shotSummary (raw)',
      run: () => reports.shotSummary(GAME, { raw: true }),
   },
   {
      name: 'reports.gameTimes (unknown game)',
      run: () => reports.gameTimes(2024010999),
      expectError: 'NotFoundError',
   },
];

export const checks: DriftCheck[] = [
   ...gamecenter,
   ...edge,
   ...statsApi,
   ...media,
   ...htmlReports,
];

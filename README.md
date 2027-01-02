# nhle-api

[![npm version](https://img.shields.io/npm/v/nhle-api.svg)](https://www.npmjs.com/package/nhle-api)
[![npm downloads](https://img.shields.io/npm/dm/nhle-api.svg)](https://www.npmjs.com/package/nhle-api)
[![license](https://img.shields.io/github/license/spiflicate/nhle-api.svg)](LICENSE)

Typed TypeScript functions for the NHL's public web APIs: Game Center and Edge (`api-web.nhle.com`), the Stats API behind stats.nhl.com (`api.nhle.com/stats/rest`), the official HTML game reports on nhl.com, and video metadata for highlight clips.

The NHL doesn't document these APIs, so the response types are written against what the endpoints actually return, and a daily job checks them against the live APIs (see [API drift check](CONTRIBUTING.md#api-drift-check)).

## Installation

```bash
npm install nhle-api
```

Ships ESM and CommonJS builds with type declarations. Requires Node 18 or later.

## Quick start

```ts
import { gc } from 'nhle-api';

const result = await gc.game.landing(2023020001);

if (result.success) {
   console.log(result.data.venue.default);
} else {
   console.error(result.error.message);
}
```

Every function returns a promise of an `APIResult`, which is either `{ success: true, data }` or `{ success: false, error }`. Requests don't throw; see [Results and errors](#results-and-errors).

A few more calls:

```ts
await gc.game.playByPlay(2023020001);
await gc.game.boxscore(2023020001);
await gc.score(); // today's scores
await gc.scoreboard();
await gc.team.roster('TOR');
await gc.player.landing(8478402); // Connor McDavid
```

## Namespaces

The package exports five namespaces:

| Namespace | API | Covers |
| --- | --- | --- |
| `gc` | Game Center | Games, schedules, scores, standings, teams, players, draft |
| `adv` | NHL Edge | Puck and player tracking: skating speed, shot speed, zone time |
| `stats` | Stats API | The stats.nhl.com reports, leaders, milestones, shift charts |
| `reports` | Game reports | The official HTML game sheets on nhl.com: report URLs, recorded start and end times |
| `video` | Brightcove | Titles and playable sources for highlight clips |

Seasons are written as `20242025`. Team abbreviations (`'TOR'`) can be given in any case. Game types are `2` (regular season) and `3` (playoffs). Dates default to the NHL date now, which changes at midnight Pacific, after the last games end. To choose a day, pass a `'YYYY-MM-DD'` string, which is used as written. A `Date` is a moment, and gives the NHL date at that moment: midnight on January 5 in Toronto (`new Date(2024, 0, 5)`) is still January 4. A month (`schedule.month`) is only a `'YYYY-MM'` string, such as `'2024-01'`, or left out for the current NHL month. It doesn't take a `Date`, because `new Date(2024, 0, 1)` in Toronto is still December in Pacific time.

### `gc.game`

- `landing(gameId)`, `boxscore(gameId)`, `playByPlay(gameId)`, `reports(gameId)`
- `wsc.gameStory(gameId)`, `wsc.playByPlay(gameId)`
- `pptReplay.goal(gameId, eventId)`, `pptReplay.event(gameId, eventId)`: player and puck tracking for a replay
- `pptReplay.frames(gameId, eventId)`: tracked puck and player positions around a goal, about 10 frames per second (the file behind `pptReplayUrl`)
- `officialReport.toiShift(gameId, team)`: one team's time-on-ice report as JSON (`team` is an abbreviation such as `'TOR'`): every player's shifts with goal and penalty markers, and time on ice by period and strength, in seconds and with NHL player IDs. It has the same shifts as `reports.shifts` without the HTML parsing. Games from 2009-10 on have shifts; older games return an empty `players` list. The header's `puckDropTimeUTC` and `endTimeUTC` are hours off for venues outside the Eastern time zone, and goalies' `timeOnIce` is doubled from 2010-11 to March 2019 (their shifts are right). A team that didn't play in the game, or a game not played yet, gives a `NotFoundError`
- `schedule(date?)`, `scheduleCalendar(date?)`, `networkTVSchedule(date?)`
- `playoffBracket(year?)`, `playoffSeries(season?)`, `playoffSeriesSchedule(seriesLetter, season?)`
- `whereToWatch()`: deprecated. The NHL retired this endpoint and it now returns a `NotFoundError`.

### `gc.score` and `gc.scoreboard`

- `score(date?)`: scores for a date
- `scoreboard()`: the current scoreboard

### `gc.team`

- `roster(team, season?)`, `rosterSeasons(team)`, `prospects(team)`
- `stats(team, season?, gameType?)`, `statsSeason(team)`
- `standings(date?)`, `standingsSeason()`
- `schedule.week(team, date?)`, `schedule.month(team, date?)`, `schedule.season(team, season?)`

Teams are three-letter abbreviations (`'TOR'`, `'TBL'`).

### `gc.player`

- `landing(playerId)`, `gameLog(playerId, season?, gameType?)`
- `statsLeaders.skaters(season?, gameType?, { categories?, limit? }?)`, `statsLeaders.goalies(season?, gameType?, { categories?, limit? }?)`: `limit: -1` returns every player
- `spotlight()`, `search(query)`

`gc.player.v2` is the newer API that nhl.com player pages use:

- `v2.header(playerId)`: name, number, position, badges and current team
- `v2.home(playerId)`: last game, next game (with broadcasts and matchup stats) and current roster
- `v2.bio(playerId)`: vitals, draft, awards, biography and transactions
- `v2.stats(playerId)`: statline with league ranks, last 5 games, career and season totals in every league
- `v2.gameLog(playerId, season?, gameType?)`: game log with home/away teams, scores and results

### `gc.draft`

- `picks(year?, round?)`, `tracker()`
- `rankings(year?)` returns `skatersNA()`, `skatersIntl()`, `goaliesNA()`, `goaliesIntl()` and `all()`

### `gc.misc`

- `seasons()`
- `meta.lookup({ players?, teams? })`: player and team metadata for several ids in one call
- `meta.game(gameId)`, `meta.playoffSeries(seriesLetter, year?)`
- `postalLookup(postalCode)`, `location()`, `partnerGame(countryCode)`

### `adv` (NHL Edge)

- `adv.skaters`: `detail`, `comparison`, `leaders`, `shotLocation`, `shotSpeed`, `skatingDistance`, `skatingSpeed`, `zoneTime`, and `top10.{distance, shotLocation, shotSpeed, speed, zoneTime}`
- `adv.goalies`: `player`, `compare`, `leaders`, `savePercentage`, `savePercentage5v5`, `saveLocation`, and `top10.{savePercentage, savePercentage5v5, saveLocation}`
- `adv.teams`: `stats`, `compare`, `leaders`, `shotLocation`, `shotSpeed`, `skatingDistance`, `skatingSpeed`, `zoneTime`, and `top10.{shotLocation, shotSpeed, skatingDistance, skatingSpeed, zoneTime}`
- `adv.byTheNumbers()`: the daily highlights from the Edge home page

```ts
import { adv } from 'nhle-api';

const result = await adv.skaters.detail(8478402, 20242025, 2);
if (result.success) console.log(result.data.skatingSpeed.speedMax.imperial);
```

### `stats` (Stats API)

- `stats.skaters`, `stats.goalies`, `stats.teams`: `getStats(report, params)` for any report (`'summary'`, `'realtime'`, `'powerplay'`, and the rest listed in `SkaterReport`, `GoalieReport` and `TeamReport`), plus `getStatsWithParams`, `getStatsWithBuilder` and `getStatsWithFilters`
- `stats.skaters.getPlayerInfo(params)`; `getLeaders(category, params)` and `getMilestones()` on skaters and goalies
- `stats.teams.getAll(params)`, `stats.teams.getById(teamId, params)`
- `stats.season`: `getSeasons()`, `getActiveSeason()` (the season and game type the stats site currently shows), `getGames(params)`, `getShiftChart(gameId)` (empty for many games; prefer `gc.game.officialReport.toiShift`), `getDraft()`
- `stats.misc`: `getConfig()` (the columns of every report), `getCountries()`, `getGlossary()`, `getFranchises()`

Report endpoints return `{ data, total }` and take `cayenneExp`, `factCayenneExp`, `sort`, `dir`, `limit`, `start`, `isAggregate` and `isGame`. Since December 2026 they only accept nhl.com's own request shape; the report functions rewrite your parameters into it (a season becomes a `seasonId<=`/`seasonId>=` range, conditions are put in the required order, `sort` becomes a JSON array ending in the row id, `limit` defaults to 100 and `start` to 0). What can't be rewritten is rejected with `ClientError: Unsupported request (<RULE>)`. The main rules are below; [docs/STATS_API_QUIRKS.md](docs/STATS_API_QUIRKS.md) lists every one, with its error and what the library does about it:

- `cayenneExp` needs a season or a `gameDate` range, and only `and`: `or`, groups and `in` give a `ValidationError` without a request. Stat thresholds go in `factCayenneExp`; the endpoints only accept `>=`/`<=`/`=` there and truncate fractional bounds on whole-number columns, so the library rewrites `>`, `<` and fractional bounds into ones that select the same rows (`gamesPlayed>20` is sent as `gamesPlayed>=21`)
- `playerId`, `gameId` and `teamId` filters are rejected; filter teams by `franchiseId`
- `sort` is a field name (with `dir`) or a JSON array; the row id is added as the last key. `dir` is folded into `sort` and never sent, so a `dir` without a `sort` is silently ignored (rows are ordered by the row id)
- `factCayenneExp` `=` with a fractional value on a whole-number column (`gamesPlayed=20.5`) is returned as a `ValidationError` without a request: the endpoints would truncate it to 20 and return the wrong rows, with no error
- `limit` is 1-100 and `start` a multiple of it; page through larger results yourself (`limit: -1` is rejected). At most 10,000 rows can be read: a `total` of exactly 10000 means the query needs narrowing
- Other parameters (`include`, `exclude`) are rejected

```ts
import { stats } from 'nhle-api';

const skaters = await stats.skaters.getStats('summary', {
   cayenneExp: 'seasonId=20242025 and gameTypeId=2',
   sort: 'points',
   dir: 'desc',
   limit: 10,
});

// The same kind of filter, built with the query builder
const goalies = await stats.goalies.getStatsWithBuilder('summary', (q) => ({
   cayenneExp: q.equals('seasonId', 20242025).equals('gameTypeId', 2).build(),
   factCayenneExp: 'gamesPlayed>20',
   sort: 'savePct',
   dir: 'desc',
}));
```

Reports return at most 100 rows per request. To read more, page with `start`:

```ts
const rows: stats.SkaterStats[] = [];
let total = Infinity;
for (let start = 0; start < total; start += 100) {
   const page = await stats.skaters.getStats('summary', {
      cayenneExp: 'seasonId=20242025 and gameTypeId=2',
      sort: 'points',
      dir: 'desc',
      limit: 100,
      start,
   });
   if (!page.success) throw page.error;
   rows.push(...page.data.data);
   total = page.data.total;
}
```

For totals over several seasons, give a season range and `isAggregate`:

```ts
// Most points from 2022-23 to 2024-25, one row per player
const threeSeasons = await stats.skaters.getStats('summary', {
   cayenneExp: 'seasonId>=20222023 and seasonId<=20242025 and gameTypeId=2',
   isAggregate: true,
   sort: 'points',
   dir: 'desc',
   limit: 10,
});
```

For one team, filter by `franchiseId` (`stats.misc.getFranchises()` lists them):

```ts
// Toronto's skaters. A traded player's numbers cover only the Toronto games
const leafs = await stats.skaters.getStats('summary', {
   cayenneExp: 'seasonId=20242025 and gameTypeId=2 and franchiseId=5',
   sort: 'points',
   dir: 'desc',
});
```

The [query builder guide](docs/QUERY_BUILDER_GUIDE.md) shows what works on reports and on the other Stats API endpoints, and [which columns you can sort by](docs/QUERY_BUILDER_GUIDE.md#sort-keys).

### `reports` (game reports)

The official game sheets at `https://www.nhl.com/scores/htmlreports/{season}/{code}{gameNumber}.HTM`. Prefer the JSON APIs for most things: some reports have data the JSON doesn't or that is more accurate, and others are here for completeness. The "Why use it" note in each function's docs says which, and where the JSON has the same data.

- `url(gameId, code)`: the URL of a report. Codes (`REPORT_CODES`): `GS` Game Summary, `ES` Event Summary, `PL` Play-by-Play, `FS` Faceoff Summary, `FC` Faceoff Comparison, `RO` Playing Roster, `SS` Shot Summary, `TV`/`TH` Time on Ice (away/home).
- `gameTimes(gameId, { scheduledStart? })`: when the game actually started and ended, from the Game Summary. The puck usually drops 8–12 minutes after the scheduled `startTimeUTC`. Returns `{ date, start, end, warnings }`; a time in an unknown zone, or a start that isn't near the scheduled one, has `utc: null` and a warning. From 2009-10 on, the `utc` of the first `period-start` event in `gc.game.wsc.playByPlay` gives the start too.
- `gameSummary(gameId, { scheduledStart?, raw? })`: the broader GS sheet: teams/score, `times`, attendance/venue, goals and on-ice sweaters, penalties, period/strength totals, goalie summaries (with each `decision`), officials and stars. Player names/numbers remain as printed—no invented NHL IDs. A printed shootout-deciding scoring entry is preserved, not converted into a regulation goal. Penalty shots are listed among the goals with `penaltyShot: 'scored' | 'missed'`; a missed one has `number: null`. The parsed form requires the sheet's tables to be readable; use raw mode for unsupported/incomplete markup.
- `shifts(gameId, { playByPlay? })`: shifts from both HTML time-on-ice reports, joined by team/sweater to the game's PBP roster. Pass an already-fetched PBP response to save that request. Returns `{ gameId, source: 'html', total, data }`; rows have elapsed period clocks, duration, player/team/sweater IDs, period and shift number. Shift `id` and `eventNumber` are `null`: HTML doesn't publish them. Report rows (including duplicates) are preserved, home then away. Missing/unreadable reports or unresolved sweaters return an error, never partial data or automatic JSON fallback. From 2009-10 on, prefer `gc.game.officialReport.toiShift`, which has the same shifts as JSON.
- `playByPlay(gameId, { playByPlay? })`: every event of the HTML play-by-play report with the players on the ice for both teams, which the JSON play-by-play doesn't carry. Sweater numbers are joined to NHL player IDs with the game's PBP roster, as `shifts` does; pass an already-fetched PBP response to save that request. Returns `{ gameId, source: 'html', awayTeam, homeTeam, total, events, warnings }`; each event has the report's event number, period (overtime is 4 and up, a regular-season shootout 5), strength (`EV`/`PP`/`SH` or `null`), elapsed and remaining clocks (`null` when unreadable, with a warning), event code (`FAC`, `SHOT`, `GOAL`, ...), the description as printed, and `onIce: { away, home }` with player ID, sweater number and position. In a shootout only the goalies are listed. Supported from 2007-08 on; older reports use other markup and give a `ParseError`, as do unreadable rows and unresolved sweaters.
- `eventSummary(gameId, { playByPlay? })` (ES, 2008-09 on): the per-player box score. For each team, every dressed player (goalies too) with goals, assists, points, +/-, penalties and PIM, time on ice (total, shifts, average, PP, SH, EV), shots, attempts blocked, missed shots, hits, giveaways, takeaways, blocked shots and faceoffs, plus team totals, the team penalty row, and shot and faceoff summaries by strength. Regular-season shootout goals aren't printed, so team goals differ from the JSON score by the shootout winner.
- `faceoffSummary(gameId, { playByPlay? })` (FS, 2007-08 on): faceoffs won, lost and taken for each team by period, by strength (EV/PP/SH, and 5v5, 4v5, ...) and by zone, and each faceoff taker's strength × zone breakdown. The report counts an extra attacker as a fifth skater (an empty-net faceoff at 6v4 is printed as 5v4).
- `faceoffComparison(gameId, { playByPlay? })` (FC, 2007-08 on): every faceoff taker's line by zone, and a flat list of player-vs-opponent pairings with won/lost/total by zone. Each pairing appears on both teams' lists, mirrored.
- `playingRoster(gameId, { playByPlay? })` (RO, 2007-08 on): each team's dressed players with sweater number, position, name, starting-lineup flag and captain/alternate marker, the scratches (number, position and name, without player IDs: they aren't in the JSON roster), head coaches, and officials with sweater numbers. The captain markers and scratch numbers/positions aren't in the JSON feeds; the starting lineup can be worked out from the first shifts since 2009-10.
- `shotSummary(gameId, { playByPlay? })` (SS, 2007-08 on): goals and shots on goal for each team and player per period and strength (EV/PP/SH, plus 5v5 through 3v3 for teams). Shootout attempts aren't counted and the report has no goalie lines (use the opposing team's shots). Extra-attacker shots count as 5v5 and penalty shots as even strength. A player's strength totals are summed from the period rows, because the strength cells of the TOT row are sometimes wrong in published reports.

The parsed reports join sweater numbers to NHL player IDs through the game's JSON play-by-play roster; pass an already-fetched PBP response as `playByPlay` to save that request. Markup a parser doesn't recognise, an unreadable row or an unmapped or ambiguous sweater number is a `ParseError`. A published report whose own figures contradict each other (a total that isn't the sum of its rows, a percentage that doesn't match its counts) is still returned as printed, with one message per inconsistency in `warnings` (empty for a consistent report). A few single values that can't be read are `null`, with a warning. Every parsed report has `warnings`: `gameTimes` (times that can't be converted to UTC), `playByPlay` (clocks and strengths), `playingRoster` (a captain marker that doesn't match the printed style), `shifts` (a shift that ends before it starts or after its period, or whose duration isn't end minus start), `gameSummary` (goals listed vs the score and period rows, period rows vs `TOT`, even-strength rows vs `TOT`, goalie lines vs the team totals, the other team's goals and shots, the strength times, and an unreadable attendance), `eventSummary`, `faceoffSummary`, `faceoffComparison` and `shotSummary`. The supported seasons are the ones whose markup the parsers read; some older reports also disagree with the JSON feeds, which are not always the more reliable source.

`gameSummary`, `shifts`, `playByPlay` and the other report parsers accept `{ raw: true }` to skip parsing and return HTML in the usual `APIResult` wrapper. `gameTimes` is a parsed-only convenience method for the GS header; it does not require the rest of the sheet to be readable:

```ts
const shifts = await reports.shifts(2024020500); // parsed by default
const html = await reports.shifts(2024020500, { raw: true });
if (html.success) console.log(html.data.home, html.data.away); // TH / TV HTML
const summary = await reports.gameSummary(2026020180, { raw: true });
if (summary.success) console.log(summary.data); // GS HTML string
```

Raw mode makes only the report requests—no PBP or boxscore lookup—and ignores `playByPlay` / `scheduledStart`. It returns the client's decoded HTML text, not parsed data or exact HTTP wire bytes. Parsed `gameSummary` and `gameTimes` share the same scheduled-start lookup and UTC conversion rules; supplying `scheduledStart` saves the boxscore request.

```ts
const result = await reports.gameTimes(2026020180);
// {
//   date: '2026-10-25',
//   start: { local: '2:16', zone: 'CDT', utc: '2026-10-25T19:16:00Z' },
//   end:   { local: '4:48', zone: 'CDT', utc: '2026-10-25T21:48:00Z' },
//   warnings: [],
// }
```

The report prints 12-hour local times with a zone abbreviation and no am/pm:

- Times convert to UTC for EST/EDT, CST/CDT, MST/MDT, PST/PDT, PCT (Vancouver), ABT (Edmonton, Calgary) and MBT (Winnipeg) since November 1, 2026, GMT/BST, CET/CEST and EET/EEST. Any other abbreviation, a time without one, or a time that doesn't exist gives `utc: null` and a warning rather than a UTC time that could be wrong.
- The start is the am or pm reading that falls between 1 hour before and 6 hours after the scheduled start; when neither does, `utc` is `null`, with a warning. The end is the first matching time after the start, so an end past midnight falls on the next day. Without the start's `utc`, the end has none either.
- The scheduled start comes from the game's boxscore, fetched alongside the report. Pass `scheduledStart` (e.g. `startTimeUTC` from a schedule you already have) to skip that request.

When the times appear, as seen on 2026-10-26:

- The report is published one to two hours before the scheduled start. Before that the call gives a `NotFoundError`.
- Until the puck drops the header reads `Start : EDT`, with no time, so `start` is null. That held past the scheduled start, since pre-game ceremonies push the actual start 8–12 minutes later.
- The start time appears once the game is under way. `end` stays null while the game is in progress, overtime and shootout included.
- The end time appears with the "Final" status within two minutes of the game ending.

### `video`

`video.metadata(videoId)` returns the title, descriptions, duration, poster and sources of a Brightcove video, with the widest MP4 as `url`. The ids come from fields like `highlightClip` on the goals in `gc.game.landing`.

## Results and errors

API failures come back as values, not exceptions:

- `{ success: true, data }` when the request succeeds.
- `{ success: false, error }` otherwise. `error` is an `NHLError`, usually one of its subclasses: `NotFoundError` (404), `RateLimitError` (429), `ClientError` (other 4xx), `ServerError` (5xx), `NetworkError`, `ValidationError` when a parameter is rejected before any request is made, or `ParseError` when a response can't be read (e.g. a game report header).

`error.category` and `error.context` (endpoint, status code, response body) carry the details.

```ts
import { gc, NotFoundError } from 'nhle-api';

const result = await gc.game.landing(2023020001);

if (result.success) {
   console.log(result.data.venue.default);
} else if (result.error instanceof NotFoundError) {
   console.log('No such game');
} else {
   console.error(result.error.category, result.error.message);
}
```

## Types

Response types are exported for every endpoint: Game Center (`GamecenterLanding`, `TeamRoster`, ...), Edge (`EdgeSkaterDetail`, `EdgeTeamZoneTime`, ...) and the Stats API (`stats.SkaterStats`, `stats.Team`, ...). Parameter types (`Season`, `GameId`, `TeamAbbrev`, ...) and shared shapes such as `LocalizedText` are exported too.

```ts
import type { APIResult, GamecenterLanding, Season } from 'nhle-api';
```

## Configuration

`config` holds the shared defaults. Every request reads it, so you can change it at any time:

```ts
import { config } from 'nhle-api';

config.timeout = 10000; // ms, default 5000
config.language = 'fr'; // 'en' (default) or 'fr'
config.logLevel = 'error'; // 'silent' | 'error' | 'warn' (default) | 'info' | 'debug'
```

To use different settings for some requests (base URL, headers, timeout, error logging), create your own `NHLClient` or call `createNHLClient`. [docs/CONFIGURATION.md](docs/CONFIGURATION.md) has the details.

## Toolkit

`nhle-api/toolkit` has the constants and helpers without the API clients:

```ts
import { getCurrentSeason, normalizeAbbrev, resolvePath } from 'nhle-api/toolkit';

const season = getCurrentSeason(); // '20262027' during the 2026-27 season
const team = normalizeAbbrev('TB'); // 'TBL'
const path = resolvePath('/teams/{team}', { team }); // '/teams/TBL'
```

`normalizeAbbrev` knows the team codes used by ESPN, Yahoo, Fantrax, Frozen Tools, CBS, PuckPedia and Hockey-Reference. Some codes depend on the season or the source: `WIN` is the NHL's code for the original Jets, but some sources use it for today's. For those, create a normalizer with settings:

```ts
import { createAbbrevNormalizer } from 'nhle-api/toolkit';

const normalize = createAbbrevNormalizer({
   season: 20262027, // 'WIN' gives 'WPG'
   aliases: { VGS: 'VGK' }, // codes only your source uses
});
```

It exports the `NHL` constants, date helpers, `normalizeAbbrev`, `createAbbrevNormalizer`, `resolvePath`, the Cayenne query builder, team branding (colors, including historical ones) and logo URL helpers. Only CGY and WSH have a secondary logo; `getTeamLogoUrl` throws a `RangeError` if you ask for another team's.

## Docs

- [Configuration](docs/CONFIGURATION.md)
- [Query builder guide](docs/QUERY_BUILDER_GUIDE.md)
- [Changelog](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md)

## Contributing

Issues and PRs are welcome. If an endpoint returns something the types don't match, open an issue with the function you called, its arguments, the library version, and a sample of the response if you can.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the development setup, the API drift check and the release process.

## Support

If this library is useful to you, you can support it here:

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/R6R01DV0JD)

## License

MIT. See [LICENSE](LICENSE).

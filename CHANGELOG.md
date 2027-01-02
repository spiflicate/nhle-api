# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Migration

- `reports.gameSummary`: read a goalie's decision from `decision`, not from the end of `name`. Code that builds `SummaryGoalie` objects must also set `decision` (#111)
- `NHL.TeamsEnum.UTA` is now 68, the Utah Mammoth. For the 2024-25 Utah Hockey Club (59), use `NHL.InactiveTeamsEnum.UTA`
- `getTeamLogoUrl`: ask for `secondary` only for CGY and WSH, or catch the `RangeError` and use the primary logo
- `reports.playByPlay`: check an event's `elapsed` and `remaining` for `null` before using them (#112)
- `reports.gameTimes` and `reports.gameSummary`: check a time's `utc` for `null`. Code that builds `GameTimesReport`, `PlayByPlayReport` or `PlayingRosterReport` objects must also set `warnings`

### Changed

Breaking:

- Some odd values no longer lose a whole report. Each is returned as printed, or as `null` when it can't be read, with a message in `warnings`, which `gameTimes`, `playByPlay` and `playingRoster` now have too:
  - `reports.playByPlay`: an unreadable clock or strength is `null`. 2013020083 can be read again (#112)
  - `reports.gameTimes` and `reports.gameSummary`: a time in an unknown zone, a time that doesn't exist (`2:76`), or a start that isn't near the scheduled one has `utc: null`. So does the end when the start has none
  - `reports.eventSummary`, `faceoffSummary` and `faceoffComparison`: more goals than shots, more faceoffs won than taken, or a percentage over 100
  - `reports.playingRoster`: a captain marker that doesn't match the printed style
  - `reports.gameSummary`: an unreadable attendance is `null`, with a warning, and the venue is still read
- `reports.gameSummary`: a goalie's `name` no longer ends with the decision once the game is final (`SOROKIN, ILYA (W)` is now `SOROKIN, ILYA`), so it is the same during and after the game. The decision is in the new `decision` field: `'W'`, `'L'`, `'OT'` (a regular-season overtime or shootout loss; in the playoffs it is `'L'`), or `null` before the final and for a goalie without one (#111)
- `NHL.TeamsEnum.UTA` is 68 (was 59), and `NHL.TeamsReverseEnum[59]` is gone. 59 is now in `NHL.InactiveTeamsEnum`, also as `UTA`, so an object made by spreading both enums keeps only one of the IDs
- `NHL.SeasonsArray` is typed `readonly number[]`, not a tuple of literal seasons, because it now follows the current season
- `NHL.CURRENT.SEASON` and `NHL.CURRENT.YEAR` are read from the clock each time and can't be assigned. `CURRENT.YEAR` is the year the current season ends in (2027 for 2026-27)
- `getTeamLogoUrl` with `secondary: true` throws a `RangeError` for a team without a secondary logo, which is every team but CGY and WSH. It used to return a URL that gives a 404

Other:

- `gc.draft.picks()` without a year gives the draft held in the year the current season started
- `gc.draft.rankings()` without a year gives the previous year's rankings while the API has none for the current year
- `gc.misc.meta.playoffSeries()` without a year uses the current calendar year, like `gc.game.playoffBracket()`

### Added

- `createAbbrevNormalizer({ season, aliases })` in `nhle-api/toolkit`: a `normalizeAbbrev` for one season or data source. With a season, `WIN` and `WPG` give the code of the Jets who played in it. `aliases` adds a source's own codes and comes before every other rule

### Fixed

- `reports.gameTimes` and `reports.gameSummary` read `MBT`, the zone Winnipeg's reports print since November 2026. They gave a `ParseError` for games played there
- Years and seasons are accepted up to the current season, instead of stopping at 2025-26. `gc.game.playoffBracket(2027)` failed with a `ValidationError`, and `playoffBracket()` would have from January 1, 2027
- Functions that take a team ID accept 68, the Utah Mammoth
- `getSeason` uses a `'YYYY-MM-DD'` or `'YYYY-MM'` string as written, so `'2024-07-01'` gives `20242025` (it gave `20232024`), and an impossible date such as `'2024-02-31'` throws a `RangeError`
- `normalizeAbbrev` recognizes `L.A.`, `N.J.`, `S.J.` and `T.B.` with the final period, and more codes used by CBS, PuckPedia, Hockey-Reference and older Yahoo data: `ANH`, `CLB`, `LV`, `NAS`, `UTH`, `VEG` and `WAS`. It also ignores surrounding spaces
- `resolvePath` replaces every copy of a placeholder, and inserts values as written, including `$&` and `{other}`

## [0.10.1] - 2026-12-22

### Fixed

- `reports.gameSummary` during a game (#43):
  - `stars` is empty until the stars are chosen. It used to hold the three placeholder rows the sheet prints during the game, with `.` as the player
  - `venue` is read before attendance is printed, which can be after the final. It used to be `null` until then
- `reports.faceoffSummary` and `reports.shotSummary` read a report that prints its period rows out of order (2007021076), and return them in order. They used to fail with a `ParseError` (`Unexpected period`) (#64)
- `reports.eventSummary` returns `toi: null` for a skater who dressed but had no shift, printed with `00:00` times and a blank average. It used to fail with a `ParseError` (`Invalid average shift`) (#64)
- `stats.{skaters,goalies,teams}.getStats*`: a `cayenneExp` with `or`, a group or `in` fails with a `ValidationError` that names the operator, without a request. Next to `seasonId=X` it used to fail with `ClientError: Unsupported request (SEASON)`, which blamed the season (#103)

## [0.10.0] - 2026-12-20

### Migration

- Dates (#93, #97): write a chosen day as `'2024-01-05'` and a month as `'2024-01'`. Replace shortened dates, strings with a time, and any `Date` passed to `gc.team.schedule.month`. Check code that passes a `Date` to choose a day: a `Date` is now read in Pacific time, so local midnight anywhere east of Pacific gives the day before, with no error
- `stats.skaters.getLeaders` and `stats.goalies.getLeaders`: pass a `cayenneExp` with a season and game type (#102)
- Response types: several fields became optional or nullable, or got narrower types, to match what the API sends (#71, #77, #88). The requests and the data are the same, but TypeScript code may need new checks. The entries under Changed list each field

### Added

- `gc.game.officialReport.toiShift(gameId, team)` for the JSON time-on-ice report nhl.com's report pages use (`official-report/{gameId}/{team}/toi-shift`), typed as `OfficialReportTOIShift`: each player's shifts, goal and penalty markers, and time on ice by period and strength, with NHL player IDs. Shifts from 2009-10 on
- `gc.score` results declare the fields the API sends once a game starts: `period`, `periodDescriptor`, `clock`, `goals`, `gameOutcome` (with `tie`), the recap and condensed game links, and each team's `score` and `sog`. Also `seriesStatus` and `seriesUrl` on playoff games, and `specialEvent` (#88)
- `gc.team.schedule.*` results declare the rest of what the API sends: `nextSeason` on `season`, `calendarUrlFr` on `month` and `week`, and `howToWatch` and `howToWatchFr` on all three. All are optional: `nextSeason` is missing for the latest season, and only some teams have the others (#95)
- Types for the shapes many responses share are exported, so they can be named: `PeriodDescriptor`, `PeriodType`, `GameOutcome`, `GameClock`, `GameSituation`, `GameSituationTeam`, `SeriesStatus`, `SpecialEvent`, `ThemedLogos`, `TeamBase` (`id` and `abbrev`) and `NamedTeam` (`TeamBase` with the team's names). One endpoint's `periodDescriptor` or `clock` now fits code typed for another's (#77)
- The daily drift workflow records every run's check statuses and response shapes on the `drift-data` branch, and `bun run drift:history <dir>` summarizes them: fields that are only sometimes present or sometimes null, fields not seen for a while, and checks that stopped returning data (#71)

### Changed

Breaking:

- Date strings must be written `YYYY-MM-DD`, and are used as written: a string is an NHL date. Anything else fails with a `ValidationError`. This covers `gc.team.standings`, `gc.team.schedule.week`, `gc.score`, `gc.scoreboard.date` and `gc.game.{schedule,scheduleCalendar,networkTVSchedule}`. Two forms used to be accepted:
  - Shortened dates: `'2024'` and `'2024-01'` were read as `2024-01-01`. Functions that take a year still take `YYYY` (#93)
  - Strings with a time: `'2024-01-05T02:00:00Z'` gave the UTC day. Pass `'2024-01-04'`, or a `Date` for the NHL date at that moment (#97)
- NHL dates change at midnight Pacific, not midnight Eastern, so `gc.score()` keeps returning tonight's games until the last ones end. `NHL_TIMEZONE` is now `America/Los_Angeles`. This applies wherever no date is given, to a `Date` passed to any function that takes one, and to the date, month, year and season helpers in `nhle-api/toolkit`. A `Date` is a moment, so midnight in a zone east of Pacific is now the day before: `new Date(2024, 0, 5)` made in Toronto gives January 4, and used to give January 5. To choose a day, pass `'2024-01-05'`
- `gc.team.schedule.month` takes only a `'YYYY-MM'` string, or no month for the current one in Pacific time. A `Date` fails with a `ValidationError`: read in Pacific time, `new Date(2024, 0, 1)` made in Toronto would be December 2023. Pass `'2024-01'`. The `NHLMonth` type is now `string`, not `string | Date`. `getNHLMonth` in `nhle-api/toolkit` still takes a `Date`, for the month at a moment
- `stats.skaters.getLeaders` and `stats.goalies.getLeaders` require `params` with a `cayenneExp`, e.g. `{ cayenneExp: 'season=20242025 and gameType=2' }`. The API needs both terms, so a call without a filter always failed with a `ClientError`; now it doesn't compile (#102)
- `gc.score`: `teamLeaders`, `ticketsLink`, `ticketsLinkFr` and each team's `record` and `odds` are optional. The API leaves them out once a game starts, so `game.teamLeaders.map(...)` compiled and then threw. Code reading them needs a check under `strict` (#88)
- `situation.timeRemaining` and `situation.secondsRemaining` are optional, in `gc.score`, `gc.scoreboard` and `gc.game.{boxscore,landing,playByPlay,reports}`. The API leaves them out during an intermission when a power play carries over to the next period. Code reading them needs a check under `strict` (#88)
- `adv.goalies.saveLocation` and `adv.goalies.player`: in `shotLocationDetails`, the counts (`saves`, and on `saveLocation` also `shotsAgainst` and `goalsAgainst`), `savePctg`, `savesPercentile` and `savePctgPercentile` are `number | null`. The API sends `null` for an area that faced no shots, as in a backup goalie's season or a playoff run; the shots and goals percentiles stay `0` (#71)
- `gc.player.search` results are typed as `PlayerSearchResult` (`playerId`, `name`, `teamId`, `sweaterNumber`, ...), not `Record<string, unknown>`: a placeholder type exported under the same name had hidden the real one. Code reading fields the interface doesn't declare no longer compiles (#71)
- `periodDescriptor.periodType` and `gameOutcome.lastPeriodType` are typed `PeriodType` (`'REG' | 'OT' | 'SO'`), not `string`, in `gc.game.boxscore`, `gc.game.playoffSeriesSchedule` and the `adv` overlays and period fields. Assigning a plain `string` to them, or comparing them with any other value, no longer compiles (#77)
- `goalModifier` can also be `'penalty-shot'`, `'own-goal'` or `'own-goal-empty-net'`, in `gc.game.landing`, `gc.game.wsc` and `gc.game.pptReplay`. A `switch` meant to cover every value needs the new cases (#88)
- `gc.game.playByPlay`: `strength` and `situationDescriptions` are no longer declared on `awayTeam` and `homeTeam`, and the teams in `situation` declare only `abbrev`, `strength` and `situationDescriptions`. Two interfaces with the same name had been merged, so each declared fields the API sends only on the other (#77)
- `gc.game.schedule`: `homeTeam` declares `homeSplitSquad`, not `awaySplitSquad`, which the API sends only on `awayTeam` (#77)
- `periodDescriptor.number` is required in `gc.team.schedule.*`, where the API always sends it. Code building those objects has to set it (#77)

Other changes:

- Team abbreviations are accepted in any case and sent in upper case (`'tor'` and `'Tor'` work like `'TOR'`), in every function that takes one: `gc.team.*`, `gc.scoreboard.team`, `gc.misc.meta.lookup` and `gc.game.officialReport.toiShift`. They used to fail with a `ValidationError` unless upper case
- `otPeriods` is declared (optional) on every `periodDescriptor` and `gameOutcome`; the API sends it for some overtime games (#77)
- The `arktype` dependency now requires 2.2.10 or later (was 2.2.3). Before 2.2.6, piping a union skipped morphs nested in one of its branches without an error, so an argument schema could validate input without converting it
- The `reports.shotSummary` docs say that in some reports, mostly from 2019-20 to 2022-23, a player's per-strength totals (`total.EV`, `PP`, `SH`) can exceed `total.total`. Nothing changed in the results: the figures are returned as printed, and `warnings` names the rows (#63)

### Fixed

- Dates that don't exist fail with a `ValidationError`. `'2024-02-31'` used to return data for March 2, and `gc.team.schedule.month` sent `'2024-13'` to the API. A date written as `'20240105'` made the function throw instead of returning an error (#93)
- Game IDs with a game number from 1313 to 1344 are accepted, in every function that takes a game ID. The 2026-27 season is the first with 84 games per team (1,344 in all), and its last 32 games failed with a `ValidationError` (#85)
- `gc.game.scheduleCalendar()` without a date uses the current date, as documented. It used to fail with a `ValidationError`
- `reports.gameTimes` and `reports.gameSummary` read the zones `PCT`, `ABT`, `BST` and `GMT`, which failed with `Unknown time zone`. Since November 1, 2026 reports of Vancouver home games print `PCT` (UTC-7) and of Edmonton and Calgary home games `ABT` (UTC-6), so almost every home game of those three teams since then failed (#61). `BST` (UTC+1) is the London games of 2007 (`2007020001`, `2007020002`). `GMT` (UTC+0) has not appeared in a report yet. Any other zone still gives a `ParseError`
- `reports.shotSummary` returns a report that prints a goal without a shot (`1-0`, as in 2020020398, 2020030114 and 2024020794; the cause is not known) as printed, with a `Goals without shots in ...` message in `warnings`, one per row. It used to fail with a `ParseError` (`Invalid goals-shots 1-0`). `ShotCount.goals` can now exceed `ShotCount.shots` (#62)
- `CayenneQueryBuilder.clear()` also drops a pending `or()` and any open groups. A builder reused after `or()` joined the new conditions with `or`, and one cleared inside a group failed on `build()` (#101)
- Fractional years (`2024.5`), player IDs (`8478402.5`) and draft rounds (`1.5`), and game IDs given as a string with a fraction (`'2024020001.5'`), fail with a `ValidationError`. They used to be sent to the API (#89)
- The `ValidationError` for an invalid game ID, season, year, event ID or player ID says what is expected and quotes the argument as passed: `must be a positive integer representing an NHL game ID (was "2024029999")`. For an out-of-range value it used to say `must be valid according to an anonymous predicate`, and quote a numeric string as a number (#89)
- The `ValidationError` for an invalid team abbreviation says what is expected and quotes the argument as passed: `must be a valid NHL team abbreviation, e.g. TOR (was "utah")`. It used to list all 59 codes (#80, #81)
- `bun run drift --update` no longer replaces a baseline with one run's sample, which narrowed `null|number` to `number` and dropped fields that sample lacked. It now only adds to a baseline, and takes check names to update only those. `--prune <check>` drops the fields a check reports as removed (#71)

## [0.9.0] - 2026-12-18

### Migration

- Stats report functions (`stats.{skaters,goalies,teams}.getStats*`): since December 2026 the NHL rejects report requests that aren't shaped like nhl.com's own (#68). The library now rewrites `cayenneExp`, `sort` and paging into that shape, but some requests can no longer be made:
  - `limit: -1` (every row) is rejected, as is any `limit` over 100 or a `start` that isn't a multiple of `limit`. Page through larger results with `start`. Without a `limit`, reports now return the first 100 rows. At most 10,000 rows can be read, and `total` stops at 10000
  - `playerId`, `gameId` and `teamId` filters are rejected; filter teams by `franchiseId` (added to `StatsFilters`; `playerId` and `teamId` are deprecated there)
  - `or`, groups, `in` and `like` in `cayenneExp` are rejected, and stat thresholds must move to `factCayenneExp`
  - `include` and `exclude` are rejected on reports
  - Only some fields can be filtered on and `gameTypeId` must be 2 or 3. [docs/STATS_API_QUIRKS.md](docs/STATS_API_QUIRKS.md) lists every rule

- `SummaryGoal.number` can now be `null` for a missed penalty shot. Skip entries with `goal.number === null` before using the number in arithmetic or counting goals. Code constructing `SummaryGoal` objects must also set `penaltyShot` (`null` for ordinary goals).

### Added

- `stats.season.getActiveSeason()` for the season and game type the stats site currently shows (`/componentSeason`), typed as `ActiveSeason`
- Weekly API endpoint discovery (`bun run discover`, GitHub workflow "API discovery"): lists the paths nhl.com's own apps request that the library doesn't call, per API (api-web v1 and v2 separately, and the Stats API), Stats API reports `/config` names that the report types don't, and any WADL or OpenAPI document that answers again
- `reports.playByPlay(gameId, { playByPlay?, raw? })` parses the HTML play-by-play report (PL): every event with the players on the ice for both teams (player ID, sweater number, position), which the JSON play-by-play doesn't carry. Supported from 2007-08 on, with drift checks for a current, a 2010-11 and a 2007-08 game (#14)
- Parsers for the other HTML game reports, each with player IDs from the game's JSON roster and a `raw` option: `reports.eventSummary` (ES, per-player box score, 2008-09 on), `reports.faceoffSummary` (FS, faceoffs by period, strength and zone, 2007-08 on), `reports.faceoffComparison` (FC, head-to-head faceoff pairings by zone, 2007-08 on), `reports.playingRoster` (RO, starting lineup, captains, scratches, coaches and officials, 2007-08 on) and `reports.shotSummary` (SS, goals and shots by period and strength, 2007-08 on)
- `warnings` on the ES, FS, FC and SS results: a published report whose own figures don't add up is returned as printed, with one message per inconsistency, instead of failing
- `warnings` on `reports.shifts` and `reports.gameSummary` results (#57). The Game Summary is now cross-checked: goals listed vs the score and period rows, period rows vs the TOT row, even-strength rows vs their TOT, goalie lines vs the team totals, the other team's goals and shots, and the strength times
- `last10Games` on `gc.player.v2.home` (`PlayerHomeLast10Games`): the player's last ten games this season with per-game lines, badges and career milestones, and totals (skaters: points, high-danger shots, hardest shot, TOI per game; goalies: record, save %, GAA). Newly returned by the API

### Changed

- `SkaterStats.shootsCatches` and `SkaterStats.timeOnIcePerGame` are typed `| null`: the endpoints return `null` for them (time on ice before 1997-98, and totals across seasons that include such a season). Code that does arithmetic on them needs a null check.
- Report requests always send `isAggregate`, `isGame`, `start`, `limit` and a JSON `sort`: a season filter becomes a `seasonId<=`/`seasonId>=` range, conditions are sorted by field name, `sort`/`dir` become `[{"property":...,"direction":"DESC"},...]` ending in the row id (`playerId`, `teamId`, or `franchiseId` for aggregated team reports), and `dir` is no longer sent. Fixes every `getStats*` call failing with `ClientError: Unsupported request (SEASON)` (#68)
- The skater `bios` report no longer returns `currentTeamName`
- `getStats` on skaters, goalies and teams returns a `ValidationError` without making a request for a `factCayenneExp` `=` with a fractional value on a whole-number column (`gamesPlayed=20.5`). The endpoints truncate such a value to `=20` and return the wrong rows with no error. Whole values (`gamesPlayed=20`, `20.0`) and decimal or untyped columns are unaffected. See docs/STATS_API_QUIRKS.md
- Report `cayenneExp` and `factCayenneExp` are now rewritten when a quoted value contains `or` or parentheses (`skaterFullName="Jack or Jill"`); only `or` and parentheses outside quotes leave the expression untouched
- A JSON `sort` with an item that has no string `property` is passed through as written (the endpoint rejects it with SORT) instead of being sent with `"property":"undefined"`
- A `dir` without a `sort` on a report is ignored (it can't be sent: the endpoints reject `dir`), and rows are ordered by the row id. Documented in the README and docs/STATS_API_QUIRKS.md
- `cayenneExp` values are given the type their field needs: `positionCode=C` is sent as `positionCode="C"`, `isRookie=1` as `isRookie="1"`, `franchiseId="5"` as `franchiseId=5`. Fixes `getStatsWithFilters({ positionCode: 'C' })`, which built an unquoted value the endpoints reject
- `factCayenneExp` bounds are rewritten per report column type, since the endpoints reject `>`/`<` and silently truncate fractional bounds on whole-number columns: `gamesPlayed>20` is sent as `gamesPlayed>=21`, `gamesPlayed>=20.5` as `>=21`, `shootingPct>0.15` as `shootingPct>=0.150000001`. Column types come from `src/api/edge-stats/field-types.ts`, generated from live rows by `bun scripts/stats-field-types.ts`; the discovery check lists report columns it doesn't cover
- Drift checks cover report season ranges, aggregates, per-game rows, JSON sorts, franchise filters and paging, and check that `limit: -1` and `teamId` filters are still rejected

- `penaltyMinutes` on `gc.team.stats` goalies is optional: the API leaves it out for some goalies in older seasons (e.g. 2015-16, 2020-21). It is present for every goalie from 2023-24 on. Code that assigns it to a `number` needs a fallback
- `stats.season.getGames` now needs an `id=` term in `cayenneExp`: since 2026-12-03 the Stats API answers any other filter, or none, with `ClientError: Invalid filter`. The docs and the drift check use `id=<gameId>`; for a day's or a season's games use `gc.game.schedule` or `gc.team.schedule`
- `reports.shifts` returns a shift whose clocks contradict each other (it ends before it starts or after its period, or its duration isn't end minus start) as printed, with a message in `warnings`, instead of failing the whole game with `ParseError: Inconsistent shift clocks`. A shift's end is checked against its period's length (5 minutes for a regular-season overtime, 20 in the playoffs) rather than a fixed 20:00
- `reports.shifts` and `reports.gameSummary` error messages follow the same wording as the other report parsers: `Invalid game-specific roster` (was `... shift roster`), `Unable to parse the time-on-ice report` and `Unable to parse the Game Summary report`. The error types are unchanged

### Fixed

- `gc.player.v2.home` now types team abbreviations in `last10Games.games` as localized text. Use `game.opponent.abbrev.default` for the opponent and `game.team?.abbrev.default` for the player's team, which can be present for skaters as well as goalies (#66)
- `reports.gameSummary` no longer fails on a game with a penalty shot, whose outcome the sheet prints across the two assist columns. Each such entry has `penaltyShot: 'scored' | 'missed'` (null for every other goal) and no assists; a missed one has `number: null` and isn't counted as a goal. `SummaryGoal.number` is now `number | null`

## [0.8.0] - 2026-11-12

### Added

- `gc.misc.meta.lookup({ players, teams })` for bulk player and team metadata (`BulkMeta`, with `isGoalie` on each player)
- `categories` and `limit` options on `gc.player.statsLeaders.skaters` and `.goalies` (`limit: -1` returns every player); the result type narrows to the requested categories
- `gc.player.v2` for the v2 player API that nhl.com player pages use: `header`, `home`, `bio`, `stats` and `gameLog`, with response types (`PlayerHeader`, `PlayerHome`, `PlayerBio`, `PlayerStats`, `PlayerGameLogV2`). `PlayerHeader.age` is optional, since the API leaves it out for some retired players
- `gc.game.pptReplay.frames(gameId, eventId)` for the tracked puck and player positions around a goal (wsr.nhle.com), typed as `PPTReplayFrames`
- `reports.shifts(gameId, { playByPlay? })` parses the home/away HTML time-on-ice reports, resolving player IDs from the game's PBP roster. HTML-only, with explicit errors rather than JSON fallback; source shift/event IDs are `null`.
- `reports.gameSummary(gameId, { scheduledStart?, raw? })` returns the broader parsed GS sheet: teams/score, times, attendance/venue, scoring, penalties, period/strength totals, goalies, officials and stars. `gameTimes` remains a parsed-only convenience function for its header.
- `{ raw: true }` on `reports.shifts` returns `{ home, away }` HTML and on `reports.gameSummary` returns Game Summary HTML, without PBP or boxscore requests. Parsed data remains the default.
- `reports` namespace for the official HTML game reports on www.nhl.com
- `reports.url(gameId, code)` builds a report URL for the nine report codes (`GS`, `ES`, `PL`, `FS`, `FC`, `RO`, `SS`, `TV`, `TH`), listed in `reports.REPORT_CODES`
- `reports.gameTimes(gameId)` returns when a game actually started and ended, read from the Game Summary report, in local time and UTC. The JSON APIs only carry the scheduled start time. A zone abbreviation it doesn't know gives a `ParseError`. The am/pm the report leaves out is decided by the scheduled start, looked up from the boxscore or passed as `scheduledStart`
- `NHLClient.getText(endpoint, params)` for responses that aren't JSON
- `topSeedTeamAbbrev` and `bottomSeedTeamAbbrev` on the `seriesStatus` of team schedule games, newly returned by `team.schedule.season`
- `overlay` on `EdgeByTheNumbers.sogTeam` and `EdgeByTheNumbers.highDangerSavesGoalie`, newly returned by `adv.byTheNumbers`
- `EdgeOverlay.team`, set instead of `player` on overlays for team stats
- `OVER` in `GameState`, the state the API now reports between `LIVE`/`CRIT` and `FINAL`
- The drift check flags game states a response's types don't declare, and `--update` won't accept them
- Live-only fields found by polling the 2026-11-05 slate: `radioLinkFr` on gamecenter team objects; `languageCode`, `parentId` and `logoUrls` on TV broadcasts; `situation` on live `gc.score` games and right-rail `seasonSeries` games; `servedBy` on landing penalties; `goalInGame` on landing, wsc and play-by-play goals

### Changed

- `gameState` on playoff series schedule games and on `GameMeta` is typed as `GameState` instead of `string`
- `summary.shootout` on `gc.game.landing` is typed as a list or, while a shootout is in progress, a `{ liveScore, events }` object, which the API sends then

### Fixed

- **Breaking:** the exported `GameState` type is the gamecenter response union (`FUT`, `PRE`, `LIVE`, `CRIT`, `OVER`, `FINAL`, `OFF`) instead of the stale `'FUT' | 'LIV' | 'FIN'`, which no response ever returned. `NHL.GameStateEnum` lists the same states; `GameStateEnum.LIV` and `GameStateEnum.FIN` are removed, so use `LIVE` and `FINAL`

## [0.7.1] - 2026-10-23

### Fixed

- **Breaking:** `RateLimitError.retryAfter` is `undefined` when the 429 response has no usable `Retry-After` header, instead of `0`. Code that checks `retryAfter === 0` or `retryAfter > 0` should check for `undefined` instead; `retryAfter ?? fallback` now works as expected
- A `Retry-After` header sent as an HTTP date is converted to seconds from now (never below 0) instead of being discarded

## [0.7.0] - 2026-10-19

### Added

- `EdgeByTheNumbers.highDangerSavesGoalie`, the goalie with the most high-danger saves, newly returned by `adv.byTheNumbers`
- Live-game fields on `Scoreboard` games: `clock`, `situation` and each team's `sog`
- `DraftPositionCode` (`C`, `LW`, `RW`, `D`, `G`, `F`, `C/LW`, `C/RW`, `LW/RW`), used by the `draft.picks`, `draft.rankings` and `draft.tracker` response types
- The drift check flags position codes a response's types don't declare, and `--update` won't accept them

### Changed

- `savePctgLast10` and `savePctg5v5Last10` on `adv.goalies.compare` and `adv.goalies.savePercentage5v5` are typed as `EdgeGoalieGame[]` and `EdgeGoalieGameDecision[]` instead of `unknown[]`, now that the API fills them
- **Breaking:** `PositionCode` is now `'C' | 'L' | 'R' | 'D' | 'G'`. Outside the draft endpoints the API sends `L`/`R` for wingers, never `LW`/`RW`

## [0.6.0] - 2026-10-03

### Added

- `stats` namespace for the Stats API (`api.nhle.com/stats/rest`): skater, goalie and team reports, leaders, milestones, teams, seasons, games, shift charts, drafts, config, countries, glossary and franchises
- `getStats(report, params)` for skaters, goalies and teams, with `SkaterReport`, `GoalieReport` and `TeamReport` unions of the report names
- Response types for every `adv` function (`EdgeSkaterDetail`, `EdgeTeamZoneTime`, ...) and `LocalizedText`
- `video.metadata(videoId)` for Brightcove video titles, descriptions and sources
- Root exports: `APIResult`, `NHLClient`, `createNHLClient`, `BASE_URLS`, the error classes (`NHLError`, `NotFoundError`, `ValidationError`...), `ErrorCategory`, `ErrorLogLevel`, and the Cayenne query builder
- `nhle-api/toolkit` entry point with constants, date helpers, `resolvePath`, `normalizeAbbrev`, the Cayenne query builder, and team branding (colors and logo URLs)
- `NHLClient` accepts an options object (`baseUrl`, `timeout`, `language`, `headers`, `errorConfig`)
- Level-aware `logger` and `writeLog`
- Daily API drift check (`bun run drift`, GitHub workflow "API drift") covering every public function
- CI on pull requests (lint, typecheck, tests, build, publint and are-the-types-wrong) and a tag-triggered release workflow that publishes with npm trusted publishing

### Changed

- `config` is read on every request, so changing it at runtime takes effect; environment variable configuration was removed
- Invalid `adv` parameters resolve to a failed result with a `ValidationError` instead of rejecting
- Date parameters use the NHL's timezone (America/New_York)
- `require` resolves `.d.cts` type declarations; the package declares `sideEffects: false` and `engines.node >= 18`
- Stats API: `getPlayerInfo`, `getLeaders`, `getGames`, `teams.getAll` and `teams.getById` take query params before `lang`; `teams.getById` returns a list, matching the API

### Fixed

- The build failed under TypeScript 7; builds use TypeScript 5.9
- Published types left out `config`, `logConfig`, `logger` and `writeLog`
- Edge skater and team paths, goalie top-10 save percentage paths and top-10 filter codes (23 endpoints)
- `postalLookup` sends Canadian postal codes in the only form the API matches
- `stats.skaters.getStats()` requested an unresolved `{report}` path, report functions sent no `cayenneExp` (HTTP 500), and `getStatsWithFilters` dropped most filters
- Functions that default to the current season used 2025-26 (the last hardcoded season); the default now follows today's date

### Deprecated

- `gc.game.whereToWatch()`: the endpoint now returns 404

### Removed

- The unused `NHLScoreboard` type

## [0.5.4] - 2026-02-10

### Added

- Added game report tooling scripts for downloading and parsing summaries to support data collection workflows
- Added PlayerSearchResult response typing for Game Center player search
- Added test utilities for API response validation

### Changed

- Reworked API response handling to use a `success` field instead of `status`, with simpler error handling
- Exported `nhlClient` as a named export and updated consumers
- Renamed the route helper to `resolvePath` and refactored Game Center/Edge Advanced Stats path builders
- Renamed Game Center and Edge Advanced Stats path modules from `_paths` to `paths` and cleaned up path object naming
- Restructured Edge Advanced Stats exports and converted module methods to standalone async functions
- Updated Edge Advanced Stats top10 schema validators to match the new path naming
- Overloaded game log and playoff series schedule helpers for flexible parameter handling
- Updated README usage examples and badges
- Simplified base URL handling in NHL client configuration
- Enhanced endpoint paths documentation for clarity and completeness across edge-adv module

### Fixed

- Corrected rankings response handling to align with `success` response payloads
- Removed a stray console log from `getSeason`

### Deprecated

- Marked the player search endpoint as deprecated; use the team roster endpoints for player information instead

### Technical

- Reorganized edge-stats tests and added edge-adv unit tests for goalies, skaters, summary, and teams
- Updated Game Center test utilities and imports for shared validation helpers
- Updated test coverage to handle error result objects
- Removed an unused Game Center index export
- Updated dependencies and devDependencies (including cheerio and node-html-parser)

## [0.5.3] - 2025-12-03

### Added

- Expanded Game Center response type coverage (player, team, and game detail structures), completing response types for all endpoints

### Changed

- Updated internal API import paths for game, player, and score modules to align with path consolidation work

### Fixed

- Corrected `playoffSeries` path to include missing `carousel` segment
- Updated player spotlight endpoint return type to use an array of `PlayerSpotlight`
- Removed duplicate `PositionCode` import from Game Center types

## [0.5.2] - 2025-12-01

### Release Notes

This release addresses some partial refactors to improve the codebase for myself, as well as a few bug fixes and enhancements. Response types are still a work in progress and will be further improved in future releases - the target for 0.6.0 is to have all endpoints fully typed.

### Added

- Team schedule interfaces for season, month, and week data structures
- PostalCode and PostalCodeInfo type definitions
- GameMeta and PlayoffSeriesMeta interfaces for enhanced game data structures
- PartnerGameInfo interface for partner game data

### Changed

- Refactored API endpoint functions from arrow functions to named function declarations for better debugging
- Consolidated API paths into a single `_paths.ts` file for improved maintainability
- Updated ScheduleParams to include month parameter with default value
- Simplified type definitions and removed DefaultWithTranslations for clarity
- Updated GameScheduleState type definition for improved consistency
- Improved draft rankings function error handling and response structure when using `all()`
- Enhanced Game Center API documentation with detailed JSDoc comments
- Updated team statistics functions for improved clarity and consistency

### Fixed

- Corrected pptReplay endpoints to use correct parameters
- Updated PostalCode validation regex to accommodate optional space
- Changed birthCountry type from CountryTLA to string for simplicity
- Renamed Suggestions type to IncompleteOptions for consistency
- Renamed PartnerGame interface to PartnerGameInfo
- Removed erroneous import from game.ts
- Updated NHL_START_DATE and NHL_END_DATE to reflect accurate season dates
- Improved type validator definitions
- Fixed ScheduleParams handling in team.schedule endpoint
- Removed unused WADL check script from package.json

### Technical

- Added comprehensive schedule endpoint tests
- Enhanced type safety across Game Center responses
- Improved module descriptions and parameter documentation

## [0.5.0] - 2025-11-10

### Added

- TypeScript wrapper for NHLe API with full type safety
- Game Center API support (landing, play-by-play, boxscore)
- Team and player information endpoints
- Score and scoreboard endpoints
- Edge Stats API integration
- Edge Advanced Stats API integration
- Comprehensive TypeScript type definitions
- Query builder for Cayenne queries
- Environment configuration support

### Changed

- Migrated build system to tsup with dedicated config file
- Updated package.json for correct ESM/CJS dual-format output

### Infrastructure

- Added tsup.config.ts for centralized build configuration
- Configured dual ESM/CJS package exports
- Added MIT license
- Added changelog

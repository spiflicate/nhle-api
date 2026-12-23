# Stats API implementation quirks

The NHL Stats API (`https://api.nhle.com/stats/rest/{lang}/…`) has rules that differ from what Cayenne expressions and REST conventions would lead you to expect. Most date from a change around 2026-12-18 (#68), after which the report endpoints accept only requests shaped the way nhl.com's own stats pages send them. The NHL may relax any of these later, so each entry says how it was observed and which drift check notices a change.

Read this before writing or debugging a Stats API request by hand, or before changing `src/api/edge-stats/query.ts`.

- **Applies to:** the report endpoints `/{skater,goalie,team}/{report}`, called through `stats.{skaters,goalies,teams}.getStats*`. The other Stats API endpoints (leaders, milestones, `/players`, `/team`, `/season`, `/config`, …) take ordinary Cayenne expressions unless listed under [Other endpoints](#other-endpoints).
- **Errors:** a rejected request answers HTTP 400 `{"message":"Unsupported request (<RULE>)"}`, which the library returns as `ClientError: Unsupported request (<RULE>)`. The rule name is in the tables below.
- **Library column:** *Rewrites* means `reportParams` turns the usual form into the required one, so callers needn't care. *Caller* means the library can't fix it without changing the request's meaning, so the caller must write it the required way or can't make the request.

All observations: live requests on 2026-12-18.

## Parameters

| Quirk | Rule | Library |
|---|---|---|
| Only `cayenneExp`, `factCayenneExp`, `sort`, `isAggregate`, `isGame`, `start` and `limit` are accepted. Anything else (`dir`, `include`, `exclude`) is rejected | `PARAM` | Rewrites `dir` into `sort` and doesn't send it (a `dir` without a `sort` has no property to apply to and is silently dropped; rows come back ordered by the row id); passes others through to be rejected |
| `isAggregate`, `isGame`, `sort`, `start` and `limit` are all required, even when they would be defaults | `PARAM` | Rewrites: defaults `false`, `false`, row id, `0`, `100` |
| Booleans must be lower-case `true`/`false` (`False` and `0` are rejected) | `PARAM` | Rewrites (sends JS booleans) |
| Order of query parameters doesn't matter | — | — |
| `en` and `fr` follow the same rules | — | — |

## `cayenneExp`

| Quirk | Rule | Library |
|---|---|---|
| A season must be a range, `seasonId<=X and seasonId>=Y`, even for one season. `seasonId=X` is rejected, and so are strict `<`/`>` | `SEASON` | Rewrites `seasonId=X` into `seasonId<=X and seasonId>=X`; strict bounds are left to the caller |
| Both bounds are required: `seasonId>=X` alone is rejected | `SEASON` | Caller |
| A season range or a `gameDate` range is required | `MISSING_RANGE` | Caller |
| `gameTypeId` is required, and only as an exact match (`gameTypeId>=2` is rejected) | `GAME_TYPE` | Caller |
| `gameTypeId` must be `2` (regular season) or `3` (playoffs). Preseason (`1`) and All-Star types (`4`, `19`) are rejected | `GAME_TYPE` | Caller |
| Range operators (`<=`, `>=`) only work on `seasonId` and `gameDate`; `franchiseId>=5` is rejected | `OPERATOR` | Caller |
| Conditions must be sorted by field name, with `<=` before `>=` on the same field, e.g. `franchiseId=25 and gameTypeId=2 and seasonId<=20252026 and seasonId>=20252026` | `CANONICAL_ORDER` | Rewrites |
| No spaces around operators: `gameTypeId = 2` is rejected | `GAME_TYPE`, `SEASON` (named after the field) | Rewrites |
| `and` must be lower case; `AND` is rejected | `GAME_TYPE` | Rewrites |
| Strings must be double-quoted: `positionCode="C"` works, `positionCode='C'` is rejected | `CANONICAL` | Rewrites single quotes when the value contains no quote |
| Values must have their field's type: numbers unquoted (`franchiseId="5"` is rejected), strings quoted (`positionCode=C` is rejected). `isRookie` is a string field whose values look like numbers: only `isRookie="1"` / `"0"` work | `VALUE` | Rewrites for the fields in [Filter fields](#filter-fields) (`isRookie=1` → `isRookie="1"`); for other fields, quotes a non-numeric unquoted value (see [Quoting unknown fields](#quoting-unknown-fields)) |
| `or`, parentheses, `in` and `!=` are rejected | `OPERATOR` | `or`, parentheses and `in` give a `ValidationError` without a request; `!=` is left to the caller. Only `or` and parentheses outside quoted values count: `skaterFullName="Jack or Jill"` is still rewritten |
| `playerId` and `gameId` filters are rejected, also with `isGame`/`isAggregate` | `GAME_OR_PLAYER_ID` | Caller |
| `teamId` filters are rejected; use `franchiseId` | `TEAM` | Caller |
| Stat thresholds (`gamesPlayed>=10`) are rejected here; put them in `factCayenneExp` | `UNSUPPORTED` | Caller |
| Only some fields can be filtered on; see [Filter fields](#filter-fields) | `UNSUPPORTED`, `TEAM`, `VALUE` | Caller |

### Filter fields

Tested on skater `summary` (and goalie `summary` for `decision`). All exact matches.

| Field | Works | Notes |
|---|---|---|
| `franchiseId` | yes | The only team filter. Applies to team reports too |
| `positionCode` | yes | `"C"`, `"L"`, `"R"`, `"D"` only. `"F"` is rejected (`VALUE`), and `in` is rejected, so all forwards take three requests |
| `nationalityCode` | yes | e.g. `"CAN"` |
| `shootsCatches` | yes | `"L"` / `"R"` |
| `draftYear`, `draftRound` | yes | numbers |
| `homeRoad` | yes | `"H"` / `"R"`; with or without `isGame` |
| `isRookie` | yes | The string `"1"` or `"0"`: `isRookie=1`, `true` and `"Y"` are rejected (`VALUE`). The library quotes `1`/`0` |
| `birthStateProvinceCode` | yes | e.g. `"ON"` |
| `opponentFranchiseId` | yes | per-game rows (`isGame=true`) |
| `decision` | yes | goalie per-game rows, e.g. `"W"` |
| `teamId`, `teamAbbrev` | no | `TEAM`; use `franchiseId` |
| `playerId`, `gameId` | no | `GAME_OR_PLAYER_ID` |
| `skaterFullName` | no | `VALUE` for an exact name, `OPERATOR` for `like` |
| `birthCountryCode`, `isActive`, `teamFullName`, `currentTeamAbbrev`, `draftOverall`, `isInHallOfFameYn` | no | `UNSUPPORTED` |

The library's table of these field types is `FILTER_FIELD_TYPES` in `src/api/edge-stats/query.ts`.

#### Quoting unknown fields

For a field that isn't in `FILTER_FIELD_TYPES`, the library double-quotes a non-numeric unquoted value (`someCode=ABC` → `someCode="ABC"`) and leaves numbers alone. Live probing on 2026-12-18 showed every unquoted non-numeric value is rejected with `VALUE` (`nationalityCode=CAN`, `positionCode=C`, `homeRoad=H`, `isRookie=true`), so quoting turns a request that was certain to fail into a valid one, or into the same rejection (for instance when the field can't be filtered at all). It doesn't change a request that would have worked. Numeric values of unknown fields are left as written, since the library can't tell a number from a numeric string such as `isRookie="1"`. This was tested on the fields listed above only, not on every field.

### `gameDate` ranges

Instead of a season, per-game rows can be filtered by date. The format is unusual:

| Quirk | Rule |
|---|---|
| Only with `isGame=true`; with `isGame=false` the request answers as if no range were given | `MISSING_RANGE` |
| The lower bound is a bare date, `gameDate>="2025-10-01"`. Adding a time (`2025-10-01 00:00:00`) is rejected | `GAME_DATE` |
| The upper bound must be a date followed by exactly ` 23:59:59`, `gameDate<="2025-10-31 23:59:59"`. A bare date, another time, a `T` separator, single quotes or strict `<` are rejected | `GAME_DATE` |
| A season range and a date range can't be combined | `SEASON_AND_DATE` |
| `gameTypeId` is still required | `GAME_TYPE` |

The library doesn't rewrite dates; write them as above.

## `factCayenneExp`

Filters on the aggregated stats (e.g. goalies with at least 21 games).

| Quirk | Rule | Library |
|---|---|---|
| Only `>=`, `<=` and `=`: `gamesPlayed>20` is rejected | `FACT_FILTER` | Rewrites `>`/`<` for typed columns (see below) |
| A fractional bound on a whole-number column is truncated toward zero, not compared: `gamesPlayed>=20.5` acts as `>=20`, `<=20.9` as `<=20`, `=20.5` as `=20`; for negatives `plusMinus<=-2.8` acts as `<=-2` and `<=-0.9` as `<=0` (so not rounding: `20.8` and `-2.8` both move toward zero). No error, just the wrong rows | — | Rewrites `>=`/`<=` (see below); **rejects** `=` with a fractional value client-side (see below). Untyped and decimal columns are left alone |
| Decimal columns are compared at the precision the report prints them with: `timeOnIcePerGame=1132.57317` matches in skater `timeonice` (5 decimals) but not in `summary` (4) | — | — |
| Whether a column holds whole numbers or decimals depends on the report, not the field: `timeOnIcePerGame` is a decimal in skater `summary`, `timeonice` and `realtime`, a whole number in `penalties` and `faceoffpercentages` | — | Looks types up per report |
| No spaces around operators | `FACT_FILTER` | Rewrites |
| Only numeric stat columns of the report (`/config`'s `resultFilters`); `playerId` and string columns such as `positionCode` are rejected, and so are columns of other reports (`timeOnIcePerGame` on goalie `summary`) | `FACT_FILTER` | Caller |
| Exponents are rejected (`1e1`); negative and long decimal bounds work | `FACT_FILTER` | — |
| Condition order doesn't matter here (unlike `cayenneExp`) | — | Rewrites into field order anyway |
| A row whose column is empty (`null`) never matches, whatever the bound: `faceoffWinPct>=0` leaves out the 365 skaters (of 920, 2024-25) with no faceoffs. Empty is not 0 (`faceoffWinPct=0` matches the 43 players at exactly 0%) | — | — |
| An empty `factCayenneExp=` is accepted | — | Not sent when not given |

### How the library rewrites bounds

With each report column's type, `canonicalFactCayenneExp` (`src/api/edge-stats/query.ts`) turns every bound into a `>=`/`<=` that selects exactly the rows asked for:

| Column | Written | Sent |
|---|---|---|
| whole number | `gamesPlayed>20` | `gamesPlayed>=21` |
| whole number | `gamesPlayed<20` | `gamesPlayed<=19` |
| whole number | `gamesPlayed>=20.5` | `gamesPlayed>=21` |
| whole number | `gamesPlayed<=20.5` | `gamesPlayed<=20` |
| decimal | `shootingPct>0.15` | `shootingPct>=0.150000001` |
| decimal | `shootingPct<0.15` | `shootingPct<=0.149999999` |
| whole number | `gamesPlayed=20.5` | not sent: `ValidationError` |

The decimal step is 10<sup>-p</sup>, where p is the larger of the bound's own decimal places and the most decimal places any column holds plus 3 (6 + 3 = 9 when generated). Both the stored values and the bound are multiples of the step, so no value lies strictly between `x` and `x + step`, and `>= x + step` is the same as `> x`. The arithmetic is done on the decimal string, so no floating-point error creeps in. Columns without a known type are sent as written, so the worst case is the endpoint's own `FACT_FILTER` error, never different rows.

**Why `=` is rejected instead of rewritten:** `gamesPlayed=20.5` can match no row (a whole-number column never holds 20.5), but the API truncates it to `=20` and returns the 20-game rows (likewise `plusMinus=-2.5` is truncated toward zero to `=-2`). There is no `>=`/`<=` pair that keeps the meaning, and sending `=20` or dropping the condition would silently change what was asked, so the library returns `{ success: false, error: ValidationError }` from `getStats` (and the `getStatsWith*` functions built on it) without making a request. The message names the column and says the API would truncate the value. A whole value written with a fraction (`gamesPlayed=20.0`) is fine, as it truncates to itself. Only columns typed `integer` are checked; a decimal or untyped column's `=` goes out as written. `factFilterError` in `query.ts` does the check.

Checked against the live API on 2026-12-18: for 16 bounds (whole-number, decimal and negative, fractional bounds, and `timeOnIcePerGame` in both `summary` and `penalties`), the `total` of the rewritten request equalled the count of rows matching the strict bound in the full, unfiltered report.

Negative bounds were checked separately (2026-12-18, skater `summary` `plusMinus`, 2024-25). Raw, the API treats `-2.2`, `-2.5` and `-2.8` all as `-2`, and `-0.5` and `-0.9` as `0`: truncation toward zero, not rounding (`.5` values alone can't tell the two apart, `-2.8` can). So `plusMinus<=-2.8` returns 430 rows instead of 374. The library sends whole bounds (`<=-3`): `>`, `<`, `>=` and `<=` at `-2.8`, `-2.5`, `-2.2`, `-2`, `-0.9`, `-0.5`, `-0.1`, `0.1`, `0.5`, `0.9` and `2.8` all matched exact counts over the full report, and `=` at each fractional value was rejected before any request.

### Column types

`/config` gives no types. `bun scripts/stats-field-types.ts` reads them from live rows and writes `src/api/edge-stats/field-types.ts`: decimal columns always print a decimal point, even for whole values (`1290.0000`), and whole-number columns never do. When generated: 924 typed columns in 50 reports, 516 field names, 3 per-report exceptions, and 2 columns with no data to type them from (`skater/shottype` `shootingPctCradle`, `team/shootout` `ties`). No naming rule predicts the type (`satRelative` and `timeOnIcePerShift` are decimals; `penaltySecondsPerGame` is whole), hence the table.

The weekly discovery check (`bun run discover`) lists `resultFilters` the table doesn't have, which is the cue to regenerate it.

### Why the column-type table exists, and when to remove it

The table is a workaround, kept deliberately for now (decided 2026-12-18) and meant to be revisited.

- **Why:** since the December 2026 change the endpoints reject `>`/`<` in `factCayenneExp` and truncate fractional bounds on whole-number columns. Rewriting a strict bound exactly needs each column's type, `/config` doesn't give types, and the type can differ between reports for the same field. Without the table, callers must write `>=21` for `>20` and know which columns are whole numbers.
- **Cost:** a generated file of about 1,600 lines that ships in the package, and has to be regenerated when `/config` gains or changes columns. If a column were misread as whole-number while holding fractional values, a rewritten bound would select the wrong rows without an error. (Misreading whole-valued data is harmless: rewriting `>20` as `>=21` is exact when every value is whole.)
- **Revisit when:**
  - the drift check `stats report factCayenneExp > (rejected)` starts failing: the endpoints accept a raw `>` again, so the rewrite (and probably the table) can go;
  - the endpoints stop truncating fractional bounds, or publish column types;
  - the discovery issue keeps listing untyped columns, i.e. the upkeep becomes a burden.
- **To remove:** delete `src/api/edge-stats/field-types.ts` and `scripts/stats-field-types.ts`, make `canonicalFactCayenneExp` in `src/api/edge-stats/query.ts` stop calling `factCondition` (keep the space and order normalisation), drop the `factField` finding from `scripts/check-discover.ts`, and update this doc, the README and the changelog.

## `sort`

| Quirk | Rule | Library |
|---|---|---|
| Must be a JSON array, `[{"property":"points","direction":"DESC"}, …]`. A plain field name (`sort=points`) is rejected | `SORT` | Rewrites a field name (with `dir`) into the array |
| Must include the row id: `playerId` on skater and goalie reports, `teamId` on team reports, `franchiseId` on team reports with `isAggregate=true`. Its position doesn't matter | `SORT` | Rewrites: appends the id ascending when missing |
| Directions must be upper case (`desc` is rejected) | `SORT` | Rewrites |
| The JSON must be compact, with `property` before `direction`: a space after the comma, or `{"direction":…,"property":…}`, is rejected | `SORT` | Rewrites (sends `JSON.stringify` output) |
| A property listed twice is rejected | `SORT` | Rewrites (drops repeats) |
| Unknown properties are rejected | `SORT` | Caller |
| Player name columns are rejected (`skaterFullName`, `goalieFullName`, `lastName`), even though `/config` lists `skaterFullName` and `goalieFullName` as the `bios` reports' sort keys. Team `teamFullName` works, except with `isAggregate=true` | `SORT` | Caller |
| With `isAggregate=true`, columns the rows no longer have are rejected: `seasonId`, `teamAbbrevs`, `teamId`, `teamFullName` (also on `daysbetweengames`, whose `/config` sort key it is). Aggregated team rows have `franchiseName` instead (checked 2026-12-20: every report's aggregated rows lack these columns; the rejection was tested on the `summary` reports and `daysbetweengames`) | `SORT` | Caller |
| Empty (`null`) values sort below every value, 0 included: first with `ASC`, last with `DESC`. `faceoffWinPct` `ASC` (2024-25 skaters) starts with the 365 players who took no faceoffs, then the 43 at exactly 0% | — | Caller |
| Any other column of the report works, whatever `/config`'s `sortKeys` say: stats (`shots`, `plusMinus`, `savePct`), strings (`teamAbbrevs`, `positionCode`, `nationalityCode`), `seasonId`, bio columns (`birthDate`, `height`, `draftOverall`), and on per-game rows `gameId`, `gameDate`, `opponentTeamAbbrev` | — | — |

## Paging

| Quirk | Rule | Library |
|---|---|---|
| `limit` must be 1–100. `limit=-1` (all rows) and `0` are rejected | `PAGINATION` | Caller; defaults to 100. Doesn't page for you |
| `start` must be a multiple of `limit` (`start=50&limit=50` works, `start=10&limit=50` doesn't) | `PAGINATION` | Caller; defaults to 0 |
| At most 10,000 rows can be read. When more match, `total` is exactly `10000` (not the real count) and pages from `start=10000` on are empty. Narrow the query (one season, a `gameDate` range, a franchise or position) until `total` is under 10,000 | — | Caller |
| Below that cap, `total` is the real count, so `ceil(total / limit)` pages | — | — |

## Empty values

Report columns can be `null`: a percentage with nothing to divide by (`faceoffWinPct` for a player who took no faceoffs, `savePct`, `powerPlayPct`), a stat not tracked in the season (`timeOnIcePerGame` before 1997-98, `otLosses` and `ties` by era), and some bio columns (`shootsCatches`). The endpoints keep `null` apart from 0 everywhere, so don't substitute 0 when filtering, sorting or summing rows yourself.

| Where | Behaviour (checked 2026-12-18) |
|---|---|
| `factCayenneExp` | A `null` never matches, whatever the bound (see [`factCayenneExp`](#factcayenneexp)) |
| `sort` | `null` sorts below every value (see [`sort`](#sort)) |
| `isAggregate=true` | A total across seasons is `null` if any included season is `null`: a skater's `timeOnIcePerGame` over 1996-97 to 1998-99 is `null`, though two of the three seasons have it. Over 1997-98 to 1998-99 it is the games-weighted average of the seasons (899.4411 over 68 games and 1067.4 over 60 give 978.1718) |

Seen `null` in the `summary` reports (2024-25 regular season and playoffs, 2003-04, 1980-81; season, per-game and aggregate rows): skater `faceoffWinPct`, `shootingPct`, `shootsCatches`, `timeOnIcePerGame`; goalie `otLosses`, `savePct`, `ties`; team `faceoffWinPct`, `otLosses`, `penaltyKillNetPct`, `penaltyKillPct`, `powerPlayNetPct`, `powerPlayPct`, `ties`. The row types mark these `| null`; other reports' columns are typed `unknown` and can be `null` too.

## Other endpoints

| Endpoint | Quirk | Since |
|---|---|---|
| `/game` (`stats.season.getGames`) | `cayenneExp` must contain an `id=` term. Any other filter, or none, answers `ClientError: Invalid filter` | 2026-12-03 |
| `/players` (`stats.skaters.getPlayerInfo`) | Returns at most 5 rows, whatever `limit` says (`-1` and `200` included); `total` is the full count. Page with `start` (checked 2026-12-20) | — |
| `/leaders/{skaters,goalies}/{category}` | Takes `season=X and gameType=Y` (not `seasonId`/`gameTypeId`), as an exact match, in any order. A range answers `Leaders need a single season, e.g. season=<id>` | — |

## Response changes seen with these rules

- The skater `bios` report no longer returns `currentTeamName`.

## Checking a quirk again

The drift check (`bun run drift`) exercises the rewritten request shapes: season ranges, aggregates, per-game rows, JSON sorts, a franchise filter and a second page. Two checks expect rejection, so they fail if the NHL relaxes these rules:

- `stats.skaters.getStats (limit -1)`: paging
- `stats.skaters.getStatsWithFilters (teamId filter)`: team filters

To test another rule by hand, start from a request that works and change one thing:

```sh
curl -sG 'https://api.nhle.com/stats/rest/en/skater/summary' \
  --data-urlencode 'isAggregate=false' --data-urlencode 'isGame=false' \
  --data-urlencode 'sort=[{"property":"points","direction":"DESC"},{"property":"playerId","direction":"ASC"}]' \
  --data-urlencode 'start=0' --data-urlencode 'limit=5' \
  --data-urlencode 'cayenneExp=gameTypeId=2 and seasonId<=20252026 and seasonId>=20252026'
```

The error names only the first rule a request breaks, so one change at a time tells you which rule it was.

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
| Only `cayenneExp`, `factCayenneExp`, `sort`, `isAggregate`, `isGame`, `start` and `limit` are accepted. Anything else (`dir`, `include`, `exclude`) is rejected | `PARAM` | Rewrites `dir` into `sort` and doesn't send it; passes others through to be rejected |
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
| Values must have their field's type: numbers unquoted (`franchiseId="5"` is rejected), strings quoted (`positionCode=C` is rejected). `isRookie` is a string field whose values look like numbers: only `isRookie="1"` / `"0"` work | `VALUE` | Rewrites for the fields in [Filter fields](#filter-fields) (`isRookie=1` → `isRookie="1"`); for other fields, quotes a non-numeric unquoted value |
| `or`, parentheses, `in` and `!=` are rejected | `OPERATOR` | Caller (left unchanged) |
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
| Only `>=`, `<=` and `=`: `gamesPlayed>20` is rejected, `gamesPlayed>=21` works | `FACT_FILTER` | Caller |
| No spaces around operators | `FACT_FILTER` | Rewrites |
| Only numeric stat columns of the report (`points`, `evPoints`, `timeOnIcePerGame`, `shootingPct`, …); `playerId` and string columns such as `positionCode` are rejected | `FACT_FILTER` | Caller |
| Condition order doesn't matter here (unlike `cayenneExp`) | — | Rewrites into field order anyway |
| An empty `factCayenneExp=` is accepted | — | Not sent when not given |

## `sort`

| Quirk | Rule | Library |
|---|---|---|
| Must be a JSON array, `[{"property":"points","direction":"DESC"}, …]`. A plain field name (`sort=points`) is rejected | `SORT` | Rewrites a field name (with `dir`) into the array |
| Must include the row id: `playerId` on skater and goalie reports, `teamId` on team reports, `franchiseId` on team reports with `isAggregate=true`. Its position doesn't matter | `SORT` | Rewrites: appends the id ascending when missing |
| Directions must be upper case (`desc` is rejected) | `SORT` | Rewrites |
| The JSON must be compact, with `property` before `direction`: a space after the comma, or `{"direction":…,"property":…}`, is rejected | `SORT` | Rewrites (sends `JSON.stringify` output) |
| A property listed twice is rejected | `SORT` | Rewrites (drops repeats) |
| Unknown properties are rejected | `SORT` | Caller |
| Player name columns are rejected (`skaterFullName`, `goalieFullName`, `lastName`), even though `/config` lists `skaterFullName` and `goalieFullName` as the `bios` reports' sort keys. Team `teamFullName` works | `SORT` | Caller |
| Any other column of the report works, whatever `/config`'s `sortKeys` say: stats (`shots`, `plusMinus`, `savePct`), strings (`teamAbbrevs`, `positionCode`, `nationalityCode`), `seasonId`, bio columns (`birthDate`, `height`, `draftOverall`), and on per-game rows `gameId`, `gameDate`, `opponentTeamAbbrev` | — | — |

## Paging

| Quirk | Rule | Library |
|---|---|---|
| `limit` must be 1–100. `limit=-1` (all rows) and `0` are rejected | `PAGINATION` | Caller; defaults to 100. Doesn't page for you |
| `start` must be a multiple of `limit` (`start=50&limit=50` works, `start=10&limit=50` doesn't) | `PAGINATION` | Caller; defaults to 0 |
| At most 10,000 rows can be read. When more match, `total` is exactly `10000` (not the real count) and pages from `start=10000` on are empty. Narrow the query (one season, a `gameDate` range, a franchise or position) until `total` is under 10,000 | — | Caller |
| Below that cap, `total` is the real count, so `ceil(total / limit)` pages | — | — |

## Other endpoints

| Endpoint | Quirk | Since |
|---|---|---|
| `/game` (`stats.season.getGames`) | `cayenneExp` must contain an `id=` term. Any other filter, or none, answers `ClientError: Invalid filter` | 2026-12-03 |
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

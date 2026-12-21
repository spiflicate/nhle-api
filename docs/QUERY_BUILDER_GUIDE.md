# Cayenne Query Builder Guide

The Stats API filters rows with Cayenne expressions such as `seasonId=20242025 and gameTypeId=2`. `CayenneQueryBuilder` writes them for you. You can also write them by hand: every `cayenneExp` below can be a plain string.

What you can use depends on the function you call:

| Functions | Accept |
| --- | --- |
| Reports: `stats.{skaters,goalies,teams}.getStats*` | Conditions joined with `and`, on certain fields only. See [Reports](#reports) |
| `stats.skaters.getPlayerInfo`, `stats.teams.getAll` | Every operator. See [Other endpoints](#other-endpoints) |
| `stats.{skaters,goalies}.getLeaders` | Every operator, but the filter needs `season=` and `gameType=`. See [Leaders](#leaders) |
| `stats.season.getGames` | Only filters with an `id=` term |

## Reports

Since December 2026 the NHL accepts only a narrow kind of request on reports. The library rewrites the usual form into it (order of conditions, quotes, one-season ranges, `sort`), so this works:

```typescript
import { stats } from "nhle-api";

// Top Swedish defensemen by points, 2024-25 regular season
const result = await stats.skaters.getStatsWithBuilder("summary", (q) => ({
  cayenneExp: q
    .equals("seasonId", 20242025)
    .equals("gameTypeId", 2)
    .equals("positionCode", "D")
    .equals("nationalityCode", "SWE")
    .build(),
  sort: "points",
  dir: "desc",
  limit: 10,
}));
```

Every report request needs a season (or a date range) and a `gameTypeId` of `2` (regular season) or `3` (playoffs). The [filter fields](STATS_API_QUIRKS.md#filter-fields) that work are listed in the quirks doc.

### Several seasons

Give a range. You get one row per player and season, or one row per player with `isAggregate`:

```typescript
// Most points over the three seasons 2022-23 to 2024-25
const result = await stats.skaters.getStatsWithBuilder("summary", (q) => ({
  cayenneExp: q
    .greaterThanOrEqual("seasonId", 20222023)
    .lessThanOrEqual("seasonId", 20242025)
    .equals("gameTypeId", 2)
    .build(),
  isAggregate: true,
  sort: "points",
  dir: "desc",
  limit: 10,
}));
```

### One team

Filter by `franchiseId`; `teamId` is rejected. `stats.misc.getFranchises()` lists the ids.

```typescript
// Toronto's skaters in 2024-25
const result = await stats.skaters.getStatsWithBuilder("summary", (q) => ({
  cayenneExp: q
    .equals("seasonId", 20242025)
    .equals("gameTypeId", 2)
    .equals("franchiseId", 5)
    .build(),
  sort: "points",
  dir: "desc",
}));
```

A traded player's numbers cover only the games for that franchise, though `teamAbbrevs` still lists every team of the season (`"PHI,TOR"`).

### Stat thresholds

Stats such as `goals` go in `factCayenneExp`, not `cayenneExp`. Build it with a second builder, or write it by hand:

```typescript
import { CayenneQueryBuilder, stats } from "nhle-api";

// Skaters with more than 30 goals and at least 50 assists
const result = await stats.skaters.getStats("summary", {
  cayenneExp: "seasonId=20242025 and gameTypeId=2",
  factCayenneExp: new CayenneQueryBuilder()
    .greaterThan("goals", 30)
    .greaterThanOrEqual("assists", 50)
    .build(),
  sort: "points",
  dir: "desc",
});
```

### Single games by date

With `isGame: true` you get one row per player and game, and can filter by date instead of season. The API is strict about how dates are written, so copy this form, including the ` 23:59:59`:

```typescript
// Best single games, December 1-7, 2024
const result = await stats.skaters.getStatsWithBuilder("summary", (q) => ({
  cayenneExp: q
    .raw('gameDate>="2024-12-01"')
    .raw('gameDate<="2024-12-07 23:59:59"')
    .equals("gameTypeId", 2)
    .build(),
  isGame: true,
  sort: "points",
  dir: "desc",
  limit: 10,
}));
```

### What reports reject

These fail with `ClientError: Unsupported request (<RULE>)`:

| Rejected | Do this instead |
| --- | --- |
| `or()`, `group()`, `in()` | One request per value. All forwards take three: `positionCode` `C`, `L` and `R` |
| `like()`, `notEquals()` | Filter the rows yourself |
| `teamId` | `franchiseId` |
| `playerId`, `gameId` | Filter the rows yourself. For one player, `gc.player.landing(playerId)` has career and season stats |
| Stats in `cayenneExp` (`goals>20`) | `factCayenneExp` |
| `limit` over 100, or `limit: -1` | Page with `start`; see the [README](../README.md#stats-stats-api) |

The rule named in the error can mislead: `or`, groups and `in` next to `seasonId=20242025` give `(SEASON)`, because the library sends those expressions as written.

[STATS_API_QUIRKS.md](STATS_API_QUIRKS.md) has every rule and its error.

### Sort keys

`sort` takes any column of the rows you get back, stats and text alike, with two exceptions:

- **Player names are rejected**: `skaterFullName`, `goalieFullName` and `lastName`. That includes the `bios` reports, although `stats.misc.getConfig()` lists the name as their sort key. Sort `bios` by another column, such as `birthDate`, or sort the names yourself.
- **With `isAggregate: true`** the rows have no `seasonId`, `teamAbbrevs`, `teamId` or `teamFullName`, so those are rejected too. Team reports have `franchiseName` instead. `daysbetweengames` lists `teamFullName` as a sort key, but it fails here.

The `sortKeys` in `getConfig()` are only nhl.com's defaults, not the full list. A key that isn't allowed fails with `Unsupported request (SORT)`.

```typescript
// Youngest skaters of 2024-25
const result = await stats.skaters.getStats("bios", {
  cayenneExp: "seasonId=20242025 and gameTypeId=2",
  sort: "birthDate",
  dir: "desc",
  limit: 10,
});
```

To sort by more than one column, pass a JSON array. `dir` is ignored then:

```typescript
// Most goals, ties broken by assists
const result = await stats.skaters.getStats("summary", {
  cayenneExp: "seasonId=20242025 and gameTypeId=2",
  sort: JSON.stringify([
    { property: "goals", direction: "DESC" },
    { property: "assists", direction: "DESC" },
  ]),
  limit: 10,
});
```

## Other endpoints

`getPlayerInfo` and `getAll` take every operator. Nothing is rewritten here, so **put quotes around text values yourself**, inside the string: `equals("lastName", "McDavid")` fails with `Invalid path 'McDavid'`. `like()` adds its own quotes.

```typescript
import { CayenneQueryBuilder, stats } from "nhle-api";

const q = () => new CayenneQueryBuilder();

// Everyone named McDavid
await stats.skaters.getPlayerInfo({
  cayenneExp: q().equals("lastName", '"McDavid"').build(),
});
// lastName="McDavid"

// Several players by id
await stats.skaters.getPlayerInfo({
  cayenneExp: q().in("id", [8478402, 8477934, 8479318]).build(),
});
// id in (8478402, 8477934, 8479318)

// Several teams by abbreviation
await stats.teams.getAll({
  cayenneExp: q().in("triCode", ['"NYR"', '"BOS"', '"TOR"']).build(),
});
// triCode in ("NYR", "BOS", "TOR")

// Names starting with "New York" (% matches anything)
await stats.teams.getAll({
  cayenneExp: q().like("fullName", "New York%").build(),
});
// fullName like 'New York%'

// Toronto's centers and defensemen
await stats.skaters.getPlayerInfo({
  cayenneExp: q()
    .equals("currentTeamId", 10)
    .group()
    .equals("positionCode", '"C"')
    .or()
    .equals("positionCode", '"D"')
    .endGroup()
    .build(),
});
// currentTeamId=10 and (positionCode="C" or positionCode="D")
```

`getPlayerInfo` returns at most 5 rows per request, whatever `limit` you pass. `total` is the full count; read the rest with `start: 5`, `start: 10` and so on, with a `sort` (such as `"id"`) to keep the order fixed.

### Leaders

Leaders use other field names than reports: `season` and `gameType`, both exact. Fields of the player and team take a prefix:

```typescript
// Top-scoring defensemen, 2024-25 regular season
const result = await stats.skaters.getLeaders("points", {
  cayenneExp: new CayenneQueryBuilder()
    .equals("season", 20242025)
    .equals("gameType", 2)
    .equals("player.positionCode", '"D"')
    .build(),
});
```

## Combining conditions

Conditions are joined with `and` unless you say otherwise. `or()` stays in effect until you call `and()` or close the group it is in:

```typescript
q().equals("a", 1).or().equals("b", 2).equals("c", 3).build();
// a=1 or b=2 or c=3

q().equals("a", 1).group().equals("b", 2).or().equals("c", 3).endGroup().equals("d", 4).build();
// a=1 and (b=2 or c=3) and d=4
```

Without groups, `and` binds tighter than `or`: `a=1 or b=2 and c=3` means `a=1 or (b=2 and c=3)`.

Use a new builder for each query.

## Methods

| Method | Example | Output | Reports |
| --- | --- | --- | --- |
| `equals(field, value)` | `.equals("gameTypeId", 2)` | `gameTypeId=2` | yes |
| `greaterThanOrEqual(field, number)` | `.greaterThanOrEqual("seasonId", 20222023)` | `seasonId>=20222023` | `seasonId`, and `factCayenneExp` |
| `lessThanOrEqual(field, number)` | `.lessThanOrEqual("seasonId", 20242025)` | `seasonId<=20242025` | `seasonId`, and `factCayenneExp` |
| `greaterThan(field, number)` | `.greaterThan("goals", 30)` | `goals>30` | `factCayenneExp` only |
| `lessThan(field, number)` | `.lessThan("goals", 30)` | `goals<30` | `factCayenneExp` only |
| `notEquals(field, value)` | `.notEquals("id", 10)` | `id!=10` | no |
| `in(field, values)` | `.in("id", [6, 10])` | `id in (6, 10)` | no |
| `like(field, pattern)` | `.like("fullName", "New York%")` | `fullName like 'New York%'` | no |
| `or()`, `group()`, `endGroup()` | see [above](#combining-conditions) | | no |
| `and()` | | | yes |
| `raw(condition)` | `.raw('gameDate>="2024-12-01"')` | as written | if the condition is allowed |

`build()` returns the expression, `count()` the number of top-level conditions, and `clear()` removes the conditions.

The builder throws an `Error` when used wrongly:

- `in()` with an empty list: `IN condition requires at least one value`
- `endGroup()` without a `group()`: `Cannot end group: no open group found`
- `build()` with a group still open: `Cannot build: 1 group(s) still open. Call endGroup() to close them.`

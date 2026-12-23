# Published reports whose own figures don't add up

How often the report parsers that cross-check figures return `warnings`, what each kind of inconsistency is, and which printed figure is wrong (issue #55). Measured on a sample of 317 games, so rates are indicative; counts are real.

Abbreviations: ES event summary, FS faceoff summary, FC faceoff comparison, SS shot summary, PL play-by-play report, TOI time-on-ice reports. "JSON" is `gamecenter/{id}/play-by-play`.

## Method

- Sample: 317 games, 2007-08 to 2026-27: 12 regular-season games per season, evenly spread, plus 4 playoff games per finished season, plus 2020020004 (the issue's example).
- Parsed with the library's own parsers (`scripts/investigate/issue-55/survey.ts`); each warning was checked against the PL report and the JSON play-by-play (`shots.ts`, `ss-classify.ts`, `faceoffs.ts`, `fc-vs-fs.ts`). The JSON has strength (`situationCode`) only from 2009-10 (fully from 2012-13; see `REPORTS_VS_JSON.md`), so PL is the main check before that.
- Requests sequential, 250 ms apart, cached outside the repo.

## How often

| Report | Games with a warning |
|---|---|
| ES | 0/308 parsed |
| FS | 0/308 |
| FC | 2/309 (both 2007-08) |
| SS | 32/307 |

SS by season:

| Seasons | Games with a warning |
|---|---|
| 2007-08 to 2018-19 | 10 in all, 1-3 in a season (none in 2008-09, 2009-10, 2010-11, 2012-13, 2014-15, 2016-17) |
| 2019-20 | 12/16 |
| 2020-21 | 6 |
| 2021-22 | 1 |
| 2022-23 | 2 |
| 2023-24 | 1 |
| 2024-25 to 2026-27 | 0 |

8 of the 76 playoff games have an SS warning.

## Kinds and verdicts

### SS-A: team-row strength split off by one shot

2007-08 to 2018-19, 10 games. A team row's EV/PP or EV/SH split is off by one shot while the period total is right. In all 10, the player rows sum to what PL says, so **the team row is wrong**. JSON lacks the strength data to check the earliest games. Example: 2011020871.

Verdict: document. A correction rule isn't clean, because the strength of a shot at a penalty boundary differs even in the JSON (2013020769).

### SS-B: a player's period row has an extra count in a strength cell

2019-20 to 2022-23, 21 games. In all 54 affected rows the row's total equals PL and the JSON, and **the strength cells contain an extra count**. In 2020020004, Larsson's period-2 and McDavid's period-3 rows each print one EV shot and zero total shots. PL and the JSON record zero for each player in that period. Other examples: 2019020135, 2019020225.

Verdict: keep the warning and document. See also "Possible bugs" below: the player's per-strength totals are derived from these cells.

This complements `SHOT_SUMMARY_TOT_ROWS.md` (#54): in 2019-20 and 2020-21 the period rows carry the stray count; from 2021-22 to January 2025 the `TOT` row does.

### SS-C: a shot in the wrong strength cell, row still adds up

Seen once, 2023021257. The player row is wrong; the team row, PL and the JSON agree with each other. Not detectable from the report alone.

### FC-A: pairing rows with an extra faceoff

2007-08 only (2007020154, 2007020564). The pairing rows count a faceoff more than the player lines; the player lines, FS and PL agree, so **the pairing rows are wrong**.

Verdict: leave to callers (the warning says which pairing).

## Parse failures seen

| Failure | Games | Cause |
|---|---|---|
| Bilingual English/French layout | 2007020359, 2007030111, 2009020051, 2011020154, 2011020256, 2011020666, 2013020461, 2013030312 | Ottawa and Montreal home games, 2007-08 to 2013-14. ES, FS, FC, SS and TOI all fail. An unsupported layout, not a data fault |
| ES `Invalid average shift` (fixed in #64: `toi` is `null`) | 2007020051 | A player with no shifts prints a blank average. The game still can't be read: early 2007-08 sheets have no shots or faceoff summary, and ES is supported from 2008-09 on |
| FS and SS period order (fixed in #64: returned in order) | 2007021076 | Period rows printed 1, 3, 2, OT |
| TOI `no player headings` | 2008030311 | The NHL published both reports with a header and no players or shifts, so there is nothing to read. The `charset=UTF-16` in their header is wrong but harmless: they are plain ASCII |
| SS `Invalid goals-shots 1-0` (fixed in #62: returned as printed, with a warning) | 2020020398 (also 2020030114, 2024020794 in the #53 sample) | An empty-net goal printed `1-0` in the player row; the team row counts it as a shot. The other 85 empty-net goals in the sample print `1-1` |
| TOI `Inconsistent shift clocks` | 2007020051, 2008021076, 2010021076, 2012020030 | A shift printed as ending at `0:00 / 20:00`, with durations such as 42:52. None from 2013-14 on. Returned as a warning since #57 |

## Possible bugs

- `ShotSummaryPlayer.total.EV|PP|SH` is the sum of the period rows. In SS-B games it therefore includes the stray shot, while `total.total` doesn't. Decided in #63: kept as printed, with the period row's warning; the code comment and the type's doc comment now say so, with the scope of both defects (this document and `SHOT_SUMMARY_TOT_ROWS.md` differ a little on the later seasons: this one says 2019-20 to 2022-23, the #54 scans also found period-row strays in 5 of 33 games of 2023-24).
- SS used to reject `1-0` (a goal without a shot). Since #62 it is returned as printed with a `Goals without shots in ...` warning, one per row.

## Fixture candidates

| Case | Games |
|---|---|
| SS-B | 2020020004 (already a fixture), 2019020135, 2019020225 |
| SS-A | 2011020871; 2007020051 (before the JSON has strength) |
| SS-C | 2023021257 |
| FC-A | 2007020154, 2007020564 |
| Parse failures | 2007021076 (period order), 2020020398 (`1-0`), 2007020359 (bilingual) |
| TOI clock warnings | 2008021076, 2012020030 |

## Unresolved

- What the SS-B stray shot is.
- ES player faceoffs and shots were not compared with PL.
- 317 games only; rare kinds appear in 1-3 games each.

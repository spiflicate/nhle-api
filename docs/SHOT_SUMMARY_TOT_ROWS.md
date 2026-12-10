# Shot summary: wrong strength cells in player `TOT` rows (issue #54)

Investigation of how often the EV, PP and SH cells of a player's `TOT` row in
the HTML shot summary (SS) disagree with the sum of the player's period rows,
and which figure is right when they do. No library code was changed.

Scripts: `scripts/investigate/issue-54/` (`collect.ts` fetches and compares,
`summarize.ts` prints the tables below; fetched data is cached outside the
repo and not committed). Fetching was sequential with a 250 ms delay.

## Method

- **Sample.** Regular season: 15 random games per season, 2007-08 to
  2026-27 (seeded, so reproducible). Playoffs: 4 random games per season
  (none yet for 2026-27). 376 games, 10,076 player rows. Six games could
  not be read by the investigation's own table reader (`bad player table`
  or unbalanced markup: 2007020883, 2007030123, 2010020429, 2011020468,
  2011020502, 2013020883) and are left out.
- **Extra scans.** Evenly spaced regular-season games (every 40th, or every
  25th in 2024-25) for 2019-20 to 2025-26, plus games 620-660 one by one in
  2024-25, to see where the problem starts and ends inside a season.
- **Reading the SS.** Own table reader built on `src/api/reports/html.ts`;
  for every player it keeps each period row and the printed `TOT` row.
  "Printed TOT" below means the EV, PP and SH cells of that row.
- **Reference.** The HTML play-by-play (PL), parsed with
  `parsePlayByPlay`: every `SHOT` and `GOAL` event, with the strength the
  report prints for it, credited to the shooter (a goal counts as a shot;
  shootouts left out). The JSON play-by-play was used too: shooters by
  `situationCode` (from 2009-10 on; 2007-08 and 2008-09 have none).

## Findings in short

1. The printed `TOT` strength cells are wrong in a **bounded window**, not
   throughout: first in scattered games of 2020-21, then in
   about 40-75% of games from 2021-22 until **2025-01-07** (2024-25 game
   648). From 2024020649 on, and in every 2025-26 and 2026-27 game
   checked, there are none. Nothing before 2019-20.
2. In that window, **the period rows are right and the `TOT` strength
   cells carry an extra count.** The extra count is in the `TOT` row only:
   the `TOT` row's own total cell, the team table, the PL and the JSON all
   agree with the period rows.
3. A *different* defect sits in 2019-20 and 2020-21: a **period row** has
   an extra count in one strength cell (its EV + PP + SH exceeds its own
   total cell). There, the `TOT` row's cells are sometimes right and
   sometimes carry the same extra count. The parser already reports this
   (period rows are checked in `byStrength`).
4. The issue's "about two thirds of 2024-25 games" is right for the part of
   2024-25 up to January 2025 (18 of 26 scanned games = 69%) and zero
   afterwards, which is why a plain random sample of the season finds only
   2 of 19.

## Frequency

"Player rows" counts every player with a row in the summary. "Affected" is
a player where at least one of the printed `TOT` EV, PP or SH cells differs
from the sum of the period rows. The `TOT` total cell never differed from
the sum of the period totals in any of the 10,076 rows.

| Season | Games (reg+po) | Games affected | Player rows | Affected | Rate | EV | PP | SH |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2007-08 to 2018-19 | 222 | 0 | 6,062 | 0 | 0.0% | 0 | 0 | 0 |
| 2019-20 | 19 (15+4) | 16 | 534 | 28 | 5.2% | 22 | 3 | 4 |
| 2020-21 | 19 (15+4) | 11 | 529 | 21 | 4.0% | 15 | 5 | 1 |
| 2021-22 | 19 (15+4) | 12 | 532 | 36 | 6.8% | 8 | 16 | 12 |
| 2022-23 | 19 (15+4) | 15 | 535 | 35 | 6.5% | 7 | 20 | 9 |
| 2023-24 | 19 (15+4) | 15 | 510 | 36 | 7.1% | 12 | 18 | 7 |
| 2024-25 | 19 (15+4) | 2 | 481 | 5 | 1.0% | 1 | 4 | 0 |
| 2025-26 | 19 (15+4) | 0 | 498 | 0 | 0.0% | 0 | 0 | 0 |
| 2026-27 | 15 (15+0) | 0 | 395 | 0 | 0.0% | 0 | 0 | 0 |

(Every season from 2007-08 to 2018-19 has 0 affected; `summarize.ts`
prints them one by one.)

Three players had two bad cells; the rest one. A few cases in the 2019-20
rows have the `TOT` row's own cells not adding up to its total cell (see
finding 3).

### Which printed figure is wrong, by season

Per player and strength cell, using PL as the reference. "TOT row stray":
period sum matches PL, printed `TOT` cell does not. "Period rows stray":
the reverse. "Both differ": neither matches PL (see "PL as a reference"
below for the 2009-2018 ones).

| Season | Games | Player-cells | TOT row stray | Period rows stray | Both differ from PL | Games with a TOT-row stray | Games with a period-row stray |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2007-08 to 2018-19 | 222 | 18,186 | 0 | 0 | 30 | 0 | 0 |
| 2019-20 | 19 | 1,602 | 0 | 26 | 32 | 0 | 16 |
| 2020-21 | 19 | 1,587 | 6 | 15 | 14 | 5 | 7 |
| 2021-22 | 19 | 1,596 | 33 | 3 | 0 | 11 | 3 |
| 2022-23 | 19 | 1,605 | 36 | 0 | 1 | 15 | 0 |
| 2023-24 | 19 | 1,530 | 37 | 0 | 0 | 15 | 0 |
| 2024-25 | 19 | 1,443 | 4 | 1 | 0 | 2 | 1 |
| 2025-26 | 19 | 1,494 | 0 | 0 | 1 | 0 | 0 |
| 2026-27 | 15 | 1,185 | 0 | 0 | 0 | 0 | 0 |

### Timeline from the scans (regular season, game numbers)

| Season | Games scanned | Games with a TOT-row stray | Games with a period-row stray |
| --- | --- | --- | --- |
| 2019-20 | 28 | 0 | 14 (50%), from game 1 to the end |
| 2020-21 | 22 | 3 (201, 481, 841) | 6 (81, 121, 161, 281, 561, 841) |
| 2021-22 | 33 | 14 (42%) | 1 (681) |
| 2022-23 | 33 | 21 (64%) | 0 |
| 2023-24 | 33 | 25 (76%) | 5 |
| 2024-25, every 25th | 40 | 18 (45%): all in games 26-626 | 0 |
| 2024-25, games 620-660 | 41 | 17: all in games 621-648 | 0 |
| 2025-26 | 33 | 0 | 0 |

Up to game 648 (2025-01-07), 18 of 26 scanned games (69%) have at least
one affected player; from game 649 (2025-01-07; 650 is 2025-01-08) there are
none in 26 scanned 2024-25 games (games 649-660 one by one, then every
25th up to 976). Affected players per affected game in the scans: 1-9
(averages 1.1 in 2021-22, 2.0 in 2022-23, 2.4 in 2023-24).

## Patterns

Within the 2021-22 to 2023-24 seasons (the three full seasons of
"TOT row stray" cases; 1,577 player rows from the main sample):

| Group | Rate of TOT-row strays |
| --- | --- |
| Forwards | 6.8% (73 of 1,069) |
| Defencemen | 6.1% (31 of 506) |
| Goalies | 0 of 2 |
| Regular season | 7.0% (87 of 1,245) |
| Playoffs | 5.1% (17 of 332) |
| Away | 6.6% |
| Home | 6.6% |
| 1 / 2 / 3 / 4 / 5 / 6+ shots in the game | 6.3 / 6.7 / 5.1 / 10.6 / 4.8 / 10.4% |

No dependence on position, side, game type or number of shots worth
acting on. By cell over 2021-22 to 2024-25: PP 58, SH 28, EV 24 (SH is
about as common as EV although short-handed shots are far rarer; the
strays are not real short-handed shots, PL has none there).

Shape of the extra count (printed TOT cell minus period sum), 2021-22 to
2024-25: +0 goals / +1 shot 95 times, +1/+1 9, +0/+2 4, +1/+2 once, +2/+3
once. It is a shot, occasionally a goal, that is also counted in a second
strength cell of the `TOT` row. In most cases the cell it lands in holds
the player's real figures of another strength: about 40% of the strays (44 of 110)
equal the period-row sum of a different strength column (e.g. the goal in
EV shows again in PP), but the rest do not copy anything. The data doesn't say why it is only in
the `TOT` row.

The extra count is invisible in the total cell: the `TOT` row's total cell is
the sum of the period totals, while its EV + PP + SH exceed it. That row-sum
check (or the same check on a period row) flags every stray found (158 of
158 player rows with a stray cell against PL), and 43 of 9,918 other player
rows (the ones where SS and PL differ by one shot, see below).

### Team table versus players

In 2,220 team strength cells (370 readable games x 2 teams x 3), 160 had the team
`TOT` cell, the sum of the players' printed `TOT` cells and the sum of the
players' period rows not all equal. In 81 the team figure equals the
period-row sums (players' printed `TOT` differs), in 27 it equals the
players' printed `TOT` cells (period rows differ, the 2019-20 defect), in
52 it matches neither (not examined further). The team table agrees with its own period rows in all 370 games read (the
team `TOT` strength cells are never off), and with the players' period-row
sums in 81 of the 160 odd cells, so the team table supports the period rows.

## Which figure is trustworthy

**For the 2020-21 to 2024-25 window, the period rows.** For the 161
affected players (164 bad strength cells):

- PL reproduces the period-row sum in 116 of the 164 cells and the printed
  `TOT` cell in 45 (the 45 are the 2019-20 and 2020-21 period-row defect, in
  which the `TOT` cells are right and the period rows are wrong); in 3 it
  matches neither (2019020168, one SH shot each for three players).
- In 2021-22 to 2024-25, PL reproduces the period rows in 110 of the 114
  bad cells.

**Example: 2024020049, Jakob Chychrun (10 affected players in that game).** Period rows: P1 EV 0-1, P2 EV 1-1,
P3 empty. `TOT` row: EV 1-2, **PP 1-1**, SH empty, total 1-2. His two shots
are the P1 EV shot and the P2 EV goal, both at 5v5 in the JSON and PL. His
`TOT` row's EV + PP is 2-3, but its total cell says 1-2. The same game has
nine more cases: Eichel (SH 1-1, total 1-1), Holtz (SH 0-1 on 3 shots),
Kolesar, Stone, Olofsson (SH 0-1), Raddysh (PP 0-2 on 1 shot), Protas
(PP 1-1), Duhaime (PP 0-1) and Wilson (EV 0-1 next to PP 1-1 on a single
shot).

**Other examples (TOT row stray, PL and JSON agree with the period rows):**
2022020915 (9 players), 2022020576 (4), 2022021166 (2), 2024020024 (4),
2024020076 (5), 2024020401 (4), 2023020069.

**For 2019-20 and 2020-21, neither strength derivation is reliable for the
affected players**, and the stray is in a period row (that row's EV + PP +
SH exceeds its own total cell). Examples: 2019020730 (Trouba, Kreider,
Nelson; Kreider's P2 row is EV 0-1, PP 0-1, SH 0-1 with a total of 0-0),
2019020168, 2019030315. In 2019-20 the `TOT` row cell then
sometimes keeps the stray (32 "both differ" cells) and sometimes not (26
"period rows stray" cells), so neither is the better source. This case is
already covered: the parser's per-period check puts a warning in `warnings`.

### PL as a reference

PL and the period rows agree to the cell for 99.4% of players without a
detected defect. The residual 0.6% (in 2009-10 to 2018-19, 30 cells in 16
of 222 games) is where one shot moves between EV and PP or SH at a
penalty start or end (both SS and PL print one shot, in different strength
cells). The JSON `situationCode` agrees with the SS for about 95% of the
unaffected players, so it is the weaker reference: it can place a shot on
either side of a penalty boundary. Both are ground truth for "is there a
power-play shot at all?", which settles the cases above (the extra shots in
the `TOT` row's PP or SH cells are shots at 5v5 in both sources).

## Recommendation

**Keep ignoring the `TOT` strength cells; do not warn per player; do not
expose the printed values.**

- From 2021-22 on, the derived totals are the right ones in every case
  checked (110 of 114 cells, the other 4 are period-row strays)
  and the printed cells are never the better figure. Exposing them next to
  the derived ones would hand consumers a figure that contradicts the
  `TOT` row's own total in about two thirds of games for four seasons, to
  no benefit. For 2019-20 and 2020-21 the problem is in the period rows,
  where neither source is clean; that is already reported through
  `warnings`.
- A warning for each stray (about two thirds of the games from 2021-22 to
  early 2025) would make `warnings` non-empty for most games in those
  seasons, without telling the caller anything they can act on, since the
  parsed data is already correct. `warnings` is for figures that make the
  parsed data uncertain.
- Documentation: replace the note in `src/api/reports/shot-summary.ts`
  ("sometimes wrong in published reports ... roughly one player per game")
  with the measured scope: affects reports for games from about 2020-21 to
  2025-01-07, 1-9 players per affected game, the `TOT` row's own EV + PP + SH
  does not add up to its total cell, the period rows are correct, and
  the 2019-20 and 2020-21 period-row defect is a separate one that the
  parser already warns about.
- Optional, if the project wants a regression signal: an assertion in
  tests or the drift scripts that no report published after 2025-01-07
  has a `TOT` row whose cells don't add up, which would show whether
  the NHL's report generator regresses.

## Unresolved

- **Cause.** The investigation shows that the extra count is in the `TOT`
  row only and is a shot or goal duplicated into another strength; it
  doesn't show why. About 60% of the strays do not equal any other cell.
- **Why it stops on 2025-01-07.** Games before that date still have the
  defect in reports fetched now, so the NHL changed how new reports are
  generated rather than repairing old ones. Nothing here says what changed.
- **Reports are live data.** The NHL may regenerate historical reports;
  these numbers are for fetches made on 2026-12-10.
- **Sampling limits.** Roughly 19 games per season and, for 2019-20 to
  2025-26, a systematic scan of about 30 more; playoffs are 4 per season
  (none in 2026-27). Six games could not be read by the investigation's
  reader (the library parser was not run on them). 2020-21 appears to be
  the season in which the defect moves from the period rows to the `TOT`
  row, but the scan's step (every 40th game) cannot place the change
  exactly; the three affected games (201, 481, 841) are scattered.
- **Goalies.** Only 3 goalies appear in the sample (they only get a row if
  they have an attempt), so goalies are not covered.
- **Strength of the stray.** 28 of 110 strays are in SH, though real
  short-handed shots are rare, so the stray's strength seems unrelated to the
  game's penalties. Not explained.

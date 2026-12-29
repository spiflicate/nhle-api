# HTML reports vs JSON feeds

Where the HTML report parsers and the JSON feeds disagree, how often, and which source to trust (issue #53). Measured on a sample of 205 games, so rates are indicative; counts are real. Tables read `differs/total`.

Abbreviations: PL play-by-play report, ES event summary, FS faceoff summary, FC faceoff comparison, RO playing roster, SS shot summary, GS game summary. "JSON" = `gamecenter/{id}/play-by-play`, `/boxscore`, `/right-rail` ("rail").

## Method

- Sample: 205 games, 2007-08 to 2026-27: per season 7 regular-season games (one per slice of the season, seeded) and 3 playoff games (none for 2026-27), plus the games the issue names. 11 requests per game (7 reports, 4 JSON feeds; 2,255 in all), sequential, 250 ms apart, cached, nothing fetched is committed.
- Parsed with the library's own parsers; scripts in `scripts/investigate/issue-53/` (`fetch.ts`, `analyze.ts`). Cache dir: `ISSUE53_CACHE`.
- Strength sources per event (faceoffs, shots on goal + goals, shootout excluded): (1) JSON `situationCode`; (2) PL on-ice players; (3) PL strength column (EV/PP/SH for the credited team; the arbiter); (4) the report's own figures (SS/FS).
- Report convention: an extra attacker counts as the goalie he replaced (6v5 -> 5v5, 6v4 -> 5v4); penalty shot -> 5v5. With it SS labels match PL on-ice in 176/200 games and FS in 187/202; without it 72/200 and 99/202. FS never prints a six-skater label (0/203).

## Summary: what to trust

| Field | Trust | Why |
|---|---|---|
| EV/PP/SH of a faceoff or shot | PL strength column; SS and FS follow it | SS agrees with the column in 383/400 team-games, FS in 396/404; JSON and PL on-ice drift at penalty edges; JSON `situationCode` is broken for whole games in 2 sampled games |
| Extra attacker, penalty shot | Both, know the convention | JSON has the real skater counts; reports fold them into 5v5/5v4 |
| Goal/shot counts | PL = SS = ES; JSON from 2009-10 | 2007-09 playoff JSON lists each goal twice; 3 SS team totals are one shot short |
| Faceoff counts | PL/FS/FC; JSON from 2010-11 | no JSON faceoffs before 2009-10, some dropped in 2009-10 |
| Positions 2007-09 | RO/ES | PL on-ice agrees with them 61/61 |
| Names | JSON for display, RO/ES as printed | legal vs common names |
| Scratches 2007-09 | RO | rail lists whole organisations (up to 19) in regular season, too few in playoffs |
| Scratches 2009-10 on, coaches | identical | 2 coach exceptions in 410 team-games |
| Officials | RO (GS agrees) | RO = GS in 10/10 disagreements; JSON misses officials, wrong numbers |
| Shootout score | ES = goals scored, JSON/GS = final score | ES 1 lower for winner in 18/18 SO games |
| Goalie PIM 2007-09 | ES (0) | JSON `pim` undefined for 33/72 goalies |

## Strength and situation

### JSON `situationCode` coverage

| Season | Shot events with no code | Faceoff events with no code |
|---|---|---|
| 2007-08 | 609/609 | JSON has no faceoffs |
| 2008-09 | 662/662 | JSON has no faceoffs |
| 2009-10 | 0/599 | 4/573 |
| 2010-11 | 0/788 | 8/724 |
| 2011-12 | 0/676 | 10/694 |
| 2012-13 on | 0 | 0 |

11 of the 22 uncoded faceoffs are the first faceoff of a period (`00:00`; 2010020001 p2, 2010020500 p3). Others: 2009021102, 2010020610, 2011020059.

### JSON `situationCode` vs PL on-ice (extra-attacker events included, penalty shots excluded)

| Season | Faceoffs differ | Shots differ |
|---|---|---|
| 2007-09 | n/a | n/a |
| 2009-10 | 7/568 | 1/597 |
| 2010-11 | 8/716 | 2/787 |
| 2011-12 | 6/684 | 0/675 |
| 2012-13 to 2016-17 | 0/3,278 | 0/2,951 |
| 2017-18 | 0/625 | 2/663 |
| 2018-19 | 0/599 | 0/609 |
| 2019-20 | 59/627 | 45/709 |
| 2020-21 | 2/572 | 2/625 |
| 2021-22 to 2026-27 | 0/3,297 | 0/3,401 |
| All | 82/10,964 | 52/11,117 |

2019-20 is two games: 2019020484 (29 faceoffs, 26 shots) and 2019030121 (23, 15), where the JSON stays at 5v5 through power plays. Elsewhere the rate is about 0.2-0.3%.

When they differ the PL column backs PL on-ice for 67 of 82 faceoffs and 45 of 52 shots, the JSON for 4 faceoffs (2011020300 p2 18:36, 2019020858 p3 15:51, 2020020421 p1 14:56, 2020020673 p1 00:24) and 2 shots (2017021189 p1 11:23, 2020020545 p2 08:32); the rest have the same EV/PP/SH class. 32 of the 82 faceoff and 10 of the 52 shot differences are within 10 s of a penalty start or nominal expiry (13/23 and 5/7 without the two broken games). The rest, e.g. 2009020029 (four faceoffs JSON 4v5, PL/column/FS 5v5), are unexplained.

PL on-ice vs PL column: 19/10,498 shots and 30/10,260 faceoffs differ (12 faceoffs in 2008020975, where the column lags a few seconds).

**Trust:** the PL strength column.

### Extra attacker (goalie pulled)

180/10,964 faceoffs and 268/11,125 shots (1.6% / 2.4%); 2012-13 to 2026-27 about 8-20 faceoffs and 10-23 shots per 10 games. JSON and PL on-ice both show six skaters; SS/FS fold them. The PL column differs from the folded JSON class in 3 shots (2010020025 p3 07:34 6v4 col EV; 2012020227 p3 18:54 5v6 col SH; 2019030121 p3 17:05 6v5 col PP). **Trust:** both; JSON/PL on-ice for real skater counts, reports/column for the NHL classification. SS includes empty-net goals as shots (excluding them breaks 55/400 team totals, including them only 3).

### Penalty shots

8 shots (2009020983, 2009021102, 2010020851, 2011021197, 2015020346, 2016020945, 2017020178, 2017020511): JSON `0101`/`1010`, PL on-ice 5v5 (8/8), SS 5v5; PL column EV for 5 of them. **Trust:** JSON to identify them, SS bucket 5v5. Unresolved: how SS/FS bucket the 3 whose column is PP/SH.

### Penalty expiry

- 2010020001 shots at 16:05, 16:07 after a 14:02 minor: JSON 5v4, PL on-ice 5v5, column EV, SS 5v5. Report right.
- 2012020041 p1 03:04 shot: JSON/PL on-ice 4v5, column EV, SS 5v5. Report follows column.
- 2015020346 p4 04:46 (minor at 02:45): JSON/PL on-ice 4v4, column EV, SS 3v3. The [home shifts](https://www.nhl.com/scores/htmlreports/20152016/TH020346.HTM) place PIT #13, #28, #58 and #87 on ice with goalie #37; the [visitor shifts](https://www.nhl.com/scores/htmlreports/20152016/TV020346.HTM) place EDM #2, #14, #16 and #67 on ice with goalie #39. **Trust 4v4 for the actual skaters** and 3v3 only as the SS label. The same label disagreement occurs in 2018020062 (five OT shots), 2015020287, 2021021143, 2026020016 and 2026020129; shifts were not checked for those games.

### SS vs the sources (label table mismatches in games; EV/PP/SH totals vs PL column in team-games)

| Season | vs PL on-ice | vs JSON | vs PL column |
|---|---|---|---|
| 2007-08 | 2/9 | no codes | 0/18 |
| 2008-09 | 3/10 | no codes | 0/20 |
| 2009-10 | 1/10 | 2/10 | 0/20 |
| 2010-11 | 1/13 | 2/13 | 1/26 |
| 2011-12 | 0/11 | 0/11 | 0/22 |
| 2012-13 | 1/11 | 1/11 | 1/22 |
| 2013-14 | 0/9 | 0/10 | 2/18 |
| 2014-15 | 4/11 | 4/11 | 5/22 |
| 2015-16 | 4/11 | 4/11 | 3/22 |
| 2016-17 | 1/10 | 1/10 | 1/20 |
| 2017-18 | 0/10 | 2/10 | 1/20 |
| 2018-19 | 2/10 | 2/10 | 1/20 |
| 2019-20 | 0/10 | 2/10 | 0/20 |
| 2020-21 | 1/9 | 0/9 | 0/18 |
| 2021-22 | 1/10 | 1/10 | 0/20 |
| 2022-23 | 0/10 | 0/10 | 0/20 |
| 2023-24 | 0/10 | 0/10 | 0/20 |
| 2024-25 | 1/9 | 1/9 | 2/18 |
| 2025-26 | 0/10 | 0/10 | 0/20 |
| 2026-27 | 2/7 | 2/7 | 0/14 |
| All | 24/200 | 24/182 | 17/400 |

Every mismatch is 1-3 shots moving between labels: penalty start/expiry (2007020414, 2008020405, 2012020041, 2014020863, 2014021083, 2016020945, 2018030412); OT 4v4/3v3 (above); one shot SS lacks in 3 of 400 team-games (2014020696, 2015021045, 2024020647; unresolved). The 2009-10 "missing JSON shot" game is not in the sample. **Trust:** SS for the EV/PP/SH split.

### FS vs the sources

| Season | vs PL on-ice (games) | vs JSON (games) | vs PL column (team-games) |
|---|---|---|---|
| 2007-08 | 2/9 | none | 2/18 |
| 2008-09 | 1/10 | none | 2/20 |
| 2009-10 | 1/10 | 4/7 | 0/20 |
| 2010-11 | 2/13 | 3/7 | 0/26 |
| 2011-12 | 1/11 | 2/5 | 0/22 |
| 2012-13 | 1/11 | 1/11 | 0/22 |
| 2013-14 | 0/9 | 0/10 | 0/18 |
| 2014-15 | 2/11 | 2/11 | 0/22 |
| 2015-16 to 2016-17 | 0/21 | 0/21 | 0/42 |
| 2017-18 | 1/10 | 1/10 | 0/20 |
| 2018-19 | 0/10 | 0/10 | 0/20 |
| 2019-20 | 1/10 | 3/10 | 2/20 |
| 2020-21 | 2/10 | 0/10 | 0/20 |
| 2021-22 to 2023-24 | 0/30 | 0/30 | 0/60 |
| 2024-25 | 1/10 | 1/10 | 2/20 |
| 2025-26 | 0/10 | 0/10 | 0/20 |
| 2026-27 | 0/7 | 0/7 | 0/14 |
| All | 15/202 | 17/169 | 8/404 |

(JSON games with partly missing faceoff codes are left out: 3 in 2009-10, 6 in 2010-11, 6 in 2011-12.) Faceoff total: FS = PL in 202/203 (2007020015: 60 vs 62, a report that is internally inconsistent); FS = JSON in 182/184 (2009020508, 2009020983 each one faceoff short in JSON). Issue cases: 2010020120 p1 19:45 JSON 5v4, PL 5v5, column EV; 2011020300 p1 01:23 JSON 5v5, PL 6v5, column PP, p2 18:36 JSON 5v5, PL 5v6, column EV; 2010020500 p3 15:03 JSON 5v4, PL 5v5, column EV. **Trust:** FS, with the PL column as arbiter.

### FC vs the sources (per-player won/total)

vs PL: 1/202 (2009020194); vs JSON: 4/184, all 2009-10 (missing JSON faceoffs). **Trust:** FC.

## Rosters, positions, officials

### Positions (per dressed player)

| Season | RO differs from JSON | ES differs |
|---|---|---|
| 2007-08 | 28/400 | 26/320 |
| 2008-09 | 33/400 | 33/400 |
| 2009-10 to 2026-27 | 0/7,400 | 0/7,360 |

All 61 RO / 59 ES differences are skater-vs-skater (none goalie); PL on-ice agrees with RO/ES in 61/61, RO = ES in 8,080/8,080. Examples: 2007020414 Andy Hilbert (RO C, JSON L), 2007020953 Wade Brookbank (RO L, JSON D). **Trust:** RO/ES (position dressed at); JSON has the usual position.

### Names (RO vs JSON, accents/punctuation ignored)

2007-08 28/400, 2008-09 22/400, 2009-10 7/400, 2010-11 9/520, 2011-12 3/440, 2012-13 5/440, 2013-14 0/440, 2014-15 8/440, 2015-16 6/440, 2016-17 4/400, 2017-18 0/400, 2018-19 1/400, 2019-20 6/400, 2020-21 7/400, 2021-22 14/400, 2022-23 12/400, 2023-24 1/400, 2024-25 2/400, 2025-26 6/400, 2026-27 2/280; total 143/8,200 (1.7%). ES shows 138 of the same. Examples: ROBERT SCUDERI / Rob Scuderi, VACLAV PROSPAL / Vinny Prospal, COLIN (JOHN) WHITE / Colin White, JEAN-PIERRE DUMONT / J-P Dumont, NIKLAS KRONVALL / Niklas Kronwall (spelling). **Trust:** neither is wrong; match by ID.

### Scratches (RO vs rail, per team-game)

| Season | Count differs | Rail has more | Rail > 10 | RO > 6 |
|---|---|---|---|---|
| 2007-08 | 19/20 | 16/20 | 5/20 | 1/20 |
| 2008-09 | 20/20 | 14/20 | 8/20 | 6/20 |
| 2009-10 on | 0/370 | 0/370 | 63/370 | 82/370 |

2007-09 regular season: rail lists 7-19 (2007021215 home RO 5, rail 19), RO 1-5. 2007-09 playoffs reverse: RO 9-12, rail 1-5 (2008030312, 2007030411). From 2009-10 both always match, and playoff lists are long (up to 22) in both. **Trust:** RO.

### Coaches

2/410 team-games: 2012020468 away (RO prints DAN LACROIX and MARTIN RAYMOND, rail has none); 2014021083 home (RO ADAM OATES / SCOTT STEVENS, rail `Scott Stevens/Adam Oates`). **Trust:** RO.

### Officials

| What | Games | Examples |
|---|---|---|
| RO has someone rail lacks | 10/205 | 2011030111, 2013030321, 2013030322, 2014030414 (two), 2015030143 (playoffs); plus spelling cases |
| Rail name differs only in spelling | 5/205 | TJ vs Thomas John Luxmore (2017020991, 2018021056, 2020020365); Chris vs Christopher Schlenker (2026020095, 2026020148) |
| Sweater number differs | 5/812 | Dan O'Rourke RO 42, rail 9 (2007020264, 2007020414, 2008020051); Brian Pochmara 43 vs 16 (2009020669); Chris Ciamaga 41 vs 24 (2009021102) |
| Rail has no numbers | 1/205 | 2007020144 |

GS prints the RO list in all 10 name disagreements, never the rail's (GS parser fails before 2011, so numbers were checked in the GS HTML: #42, #43, #41 = RO). **Trust:** RO/GS.

## Other

- Shootout: ES team goals are exactly one below the JSON score for the winner in 18/18 shootout games (e.g. 2007020743 ES 1-1, JSON 1-2); 0/184 differences otherwise. GS = JSON score (0/159). ES = goals scored, JSON/GS = final score.
- Goalie PIM: ES prints 0; JSON `pim` undefined for 15/32 (2007-08) and 18/40 (2008-09) goalies, always present from 2009-10; where present it equals ES (0/775 differ). Treat undefined as 0.
- JSON play-by-play 2007-09: no `situationCode`, no faceoffs, and in all five sampled playoff games (2007030143, 2007030411, 2008030312, 2008030323, 2008030414) every goal is also a `shot-on-goal` event (SS 33, JSON 37 in 2007030143).

## Report quality (205 games)

| Report | Parse failures | Warnings |
|---|---|---|
| PL | 1 (2013020083: `Invalid clock -16:0-1 on event 351`) | n/a |
| RO | 0 | n/a |
| ES | 3 (2007020015, 2007020264, 2013030312) | 0 |
| FS | 2 (2007020264, 2013030312) | 1 (2007020015) |
| FC | 2 (same) | 4 (2007020015, 2007020144, 2007020539, 2007020953) |
| SS | 4 (2007020264, 2013030312, 2020030114, 2024020794) | 23 |

SS player rows don't add up to team rows in 9/10 sampled 2019-20 games (0-3 per season elsewhere). Trust team rows.

## Possible bugs (not fixed)

- ~~`parseShotSummary` throws `Invalid goals-shots 1-0`~~ (2020030114 NYI p3 team summary; 2024020794 Quinton Byfield p1): the report prints a goal without a shot. Fixed in #62: the report is returned as printed, with a warning.
- `parseGameSummary` fails `Unbalanced Game Summary table markup` for 46/205 games (all of 2007-08 to 2010-11, plus a few later).
- `FaceoffStrengthLabel` docs mention `6v5`; FS never printed one in 203 reports.
- ~~`playByPlay` loses a whole report for one corrupted clock (2013020083)~~. Fixed in #112: the event is returned with `elapsed: null` and the clock is listed in `warnings`.

## Unresolved

- Whether the shift-confirmed OT 4v4 finding for 2015020346 holds in the other games with a 3v3 report label.
- One shot missing from SS in 3 team-games.
- About 60% of pre-2019 JSON-vs-PL strength differences are not near a penalty edge (2009020029, 2009021102, 2010020610).
- SS/FS bucket of penalty shots whose column is not EV.
- 205 games only; rare cases appear in 1-3 games each.

/**
 * Codes other data sources use for a current team, where they differ from the
 * NHL's. A code the NHL uses itself must not be a key, even for a former team:
 * some sources write `WIN` for Winnipeg, but the NHL's `WIN` is the original
 * Jets.
 */
const alternateAbbreviations: Record<string, string> = {
   // ESPN, Yahoo and CBS
   LA: 'LAK',
   NJ: 'NJD',
   SJ: 'SJS',
   TB: 'TBL',
   // ESPN
   UTAH: 'UTA',
   // Fantrax, with or without the final period
   'L.A': 'LAK',
   'L.A.': 'LAK',
   'N.J': 'NJD',
   'N.J.': 'NJD',
   'S.J': 'SJS',
   'S.J.': 'SJS',
   'T.B': 'TBL',
   'T.B.': 'TBL',
   // CBS, PuckPedia, Hockey-Reference and older Yahoo and ESPN data
   ANH: 'ANA',
   CAL: 'CGY',
   CLB: 'CBJ',
   CLS: 'CBJ',
   LV: 'VGK',
   MON: 'MTL',
   NAS: 'NSH',
   UTH: 'UTA',
   VEG: 'VGK',
   WAS: 'WSH',
};

/**
 * Returns the current NHL abbreviation for a team abbreviation in any case,
 * mapping the codes ESPN, Yahoo, Fantrax, CBS, PuckPedia and Hockey-Reference
 * use, such as `LA`, `T.B`, `UTAH`, `WAS` or `VEG`. Surrounding spaces are
 * removed.
 *
 * Input that is not a known alternate is returned upper-cased and is not
 * checked against the list of teams, so `FA` and `(N/A)` stay as they are.
 * @param abbrev - The abbreviation to normalize.
 * @returns The normalized, upper-case abbreviation.
 */
export const normalizeAbbrev = (abbrev: string): string => {
   const upperAbbrev = abbrev.trim().toUpperCase();
   return alternateAbbreviations[upperAbbrev] ?? upperAbbrev;
};

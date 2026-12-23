const alternateAbbreviations: Record<string, string> = {
   CLS: 'CBJ',
   CAL: 'CGY',
   LA: 'LAK',
   'L.A': 'LAK',
   'L.A.': 'LAK',
   MON: 'MTL',
   NJ: 'NJD',
   'N.J': 'NJD',
   'N.J.': 'NJD',
   SJ: 'SJS',
   'S.J': 'SJS',
   'S.J.': 'SJS',
   TB: 'TBL',
   'T.B': 'TBL',
   'T.B.': 'TBL',
   UTAH: 'UTA',
   // confirm if the NHL has a standard for players with no team associated
   // NA: 'N/A',
   // '(N/A)': 'N/A',
};

/**
 * Returns the current NHL abbreviation for a team abbreviation in any case,
 * mapping alternates such as `LA`, `T.B.` or `UTAH` to `LAK`, `TBL` and `UTA`.
 *
 * Input that is not a known alternate is returned upper-cased and is not
 * checked against the list of teams.
 * @param abbrev - The abbreviation to normalize.
 * @returns The normalized, upper-case abbreviation.
 */
export const normalizeAbbrev = (abbrev: string): string => {
   const upperAbbrev = abbrev.toUpperCase();
   return alternateAbbreviations[upperAbbrev] ?? upperAbbrev;
};

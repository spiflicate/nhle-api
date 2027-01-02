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
   // Fantrax and Frozen Tools (DobberHockey), with or without the final period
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
 * mapping the codes ESPN, Yahoo, Fantrax, Frozen Tools, CBS, PuckPedia and
 * Hockey-Reference use, such as `LA`, `T.B`, `UTAH`, `WAS` or `VEG`. Surrounding spaces are
 * removed.
 *
 * Input that is not a known alternate is returned upper-cased and is not
 * checked against the list of teams, so `FA` and `(N/A)` stay as they are.
 * For a code that depends on the season or the source, such as `WIN`, use
 * {@link createAbbrevNormalizer}.
 * @param abbrev - The abbreviation to normalize.
 * @returns The normalized, upper-case abbreviation.
 */
export const normalizeAbbrev = (abbrev: string): string => {
   const upperAbbrev = abbrev.trim().toUpperCase();
   return alternateAbbreviations[upperAbbrev] ?? upperAbbrev;
};

/** Settings for {@link createAbbrevNormalizer}. */
export interface AbbrevNormalizerOptions {
   /**
    * The season the data is from, such as `20262027`. It settles a code that
    * means different teams in different seasons: `WIN` and `WPG` both give
    * `WPG` from 2011-12 on, and `WIN` (the original Jets) from 1979-80 to
    * 1995-96. With no Jets in the season, both stay as they are.
    */
   season?: string | number;
   /**
    * Codes your data source uses, and the NHL code for each, such as
    * `{ WIN: 'WPG' }`. Keys match in any case. These come before every other
    * rule, so they can also replace a code the NHL uses.
    */
   aliases?: Readonly<Record<string, string>>;
}

const cleanCode = (code: string): string => code.trim().toUpperCase();

/** The year a season starts in. Throws if it isn't a `yyyyYYYY` season. */
const seasonStartYear = (season: string | number): number => {
   const text = String(season);
   const start = Number(text.slice(0, 4));
   if (!/^\d{8}$/.test(text) || Number(text.slice(4)) !== start + 1) {
      throw new RangeError(
         `Invalid season: ${season}, expected e.g. 20262027`,
      );
   }
   return start;
};

/** The NHL's code for the Winnipeg Jets of a season, if there were any */
const jetsCode = (startYear: number): string | undefined => {
   if (startYear >= 2011) return 'WPG';
   if (startYear >= 1979 && startYear <= 1995) return 'WIN';
   return undefined;
};

/**
 * Creates a version of {@link normalizeAbbrev} for one data source or season.
 *
 * Use it when a code is ambiguous on its own. `normalizeAbbrev` keeps `WIN`,
 * because the NHL uses it for the original Winnipeg Jets, but some sources
 * write it for today's Jets (`WPG`).
 * @param options - The season, the source's own codes, or both. Without
 * either, the result works like `normalizeAbbrev`.
 * @returns A function that normalizes one abbreviation.
 * @throws {RangeError} If `season` is not a season such as `20262027`.
 *
 * @example
 * const normalize = createAbbrevNormalizer({ season: 20262027 });
 * normalize('WIN'); // 'WPG'
 *
 * const custom = createAbbrevNormalizer({ aliases: { VGS: 'VGK' } });
 * custom('vgs'); // 'VGK'
 */
export const createAbbrevNormalizer = (
   options: AbbrevNormalizerOptions = {},
): ((abbrev: string) => string) => {
   const { season, aliases = {} } = options;
   const custom = new Map(
      Object.entries(aliases).map(([from, to]) => [
         cleanCode(from),
         cleanCode(to),
      ]),
   );
   const jets =
      season === undefined ? undefined : jetsCode(seasonStartYear(season));

   return (abbrev) => {
      const code = cleanCode(abbrev);
      const alias = custom.get(code);
      if (alias !== undefined) return alias;
      if (jets && (code === 'WIN' || code === 'WPG')) return jets;
      return normalizeAbbrev(code);
   };
};

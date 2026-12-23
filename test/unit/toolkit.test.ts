import { describe, expect, test } from 'bun:test';
import { relative, resolve } from 'node:path';
// Types leave nothing to check at runtime: `bun run typecheck` fails here if
// the toolkit stops exporting one.
import type {
   AbbrevNormalizerOptions,
   CayenneCondition,
   CayenneExpression,
   CayenneGroup,
   HistoricalTeamColors,
   TeamBranding,
   TeamColor,
   TeamLogoOptions,
   TeamLogoTheme,
} from '#/toolkit.ts';
import * as toolkit from '#/toolkit.ts';

export type ToolkitTypes = [
   AbbrevNormalizerOptions,
   CayenneCondition,
   CayenneExpression,
   CayenneGroup,
   HistoricalTeamColors,
   TeamBranding,
   TeamColor,
   TeamLogoOptions,
   TeamLogoTheme,
];

const ROOT = resolve(import.meta.dir, '../..');

/** Every module the entry point loads, and every package it imports. */
async function loadedBy(entry: string) {
   const files = new Set<string>();
   const packages = new Set<string>();
   const result = await Bun.build({
      entrypoints: [resolve(ROOT, entry)],
      target: 'browser', // 'node' adds Bun's own node:module import
      plugins: [
         {
            name: 'record-modules',
            setup(build) {
               // Anything but a relative path, an absolute path or the `#/`
               // alias is a package or a Node built-in.
               build.onResolve({ filter: /^[^./#]/ }, ({ path }) => {
                  packages.add(path);
                  return { path, external: true };
               });
               build.onLoad({ filter: /\.ts$/ }, ({ path }) => {
                  files.add(relative(ROOT, path));
                  return undefined;
               });
            },
         },
      ],
   });
   expect(result.success).toBe(true);
   return { files: [...files].sort(), packages: [...packages].sort() };
}

describe('nhle-api/toolkit', () => {
   // Removing or renaming one of these breaks consumers. Adding one makes it
   // public, so update the list and the README on purpose.
   test('exports exactly the public helpers', () => {
      expect(Object.keys(toolkit).sort()).toEqual([
         'CayenneQueryBuilder',
         'HISTORICAL_TEAM_COLORS',
         'NHL',
         'NHL_END_DATE',
         'NHL_START_DATE',
         'NHL_TIMEZONE',
         'TEAM_BRANDING',
         'buildCayenneExp',
         'createAbbrevNormalizer',
         'createCayenneQuery',
         'getCurrentNHLDate',
         'getCurrentNHLMonth',
         'getCurrentNHLYear',
         'getCurrentSeason',
         'getNHLDate',
         'getNHLMonth',
         'getSeason',
         'getTeamBranding',
         'getTeamLogoUrl',
         'getYear',
         'normalizeAbbrev',
         'resolvePath',
      ]);
   });

   test('exports exactly the public NHL constants', () => {
      expect(Object.keys(toolkit.NHL).sort()).toEqual([
         'CURRENT',
         'END_SEASON',
         'END_YEAR',
         'GameStateEnum',
         'GameTypeEnum',
         'InactiveTeamsEnum',
         'InactiveTeamsReverseEnum',
         'PLAYER_ID_RANGE',
         'PeriodTypeEnum',
         'PlayoffSeriesEnum',
         'SEASON_RANGE',
         'START_SEASON',
         'START_YEAR',
         'SeasonsArray',
         'SeriesLetterByRound',
         'SeriesLetterEnum',
         'TEAM_ID_RANGE',
         'TeamsEnum',
         'TeamsReverseEnum',
         'YEAR_RANGE',
      ]);
   });

   test('loads only constants and utils, and no packages', async () => {
      const { files, packages } = await loadedBy('src/toolkit.ts');
      expect(packages).toEqual([]);
      expect(files).toContain('src/toolkit.ts');
      expect(
         files.filter(
            (file) =>
               !/^src\/(toolkit\.ts$|constants\/|utils\/)/.test(file),
         ),
      ).toEqual([]);
   });

   // Guards the check above: it must be able to see what it rules out.
   test('the main entry point does load the API and arktype', async () => {
      const { files, packages } = await loadedBy('src/index.ts');
      expect(packages).toContain('arktype');
      expect(files).toContain('src/api/index.ts');
   });
});

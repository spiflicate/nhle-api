import { describe, expect, test } from 'bun:test';
import {
   getTeamBranding,
   getTeamLogoUrl,
   HISTORICAL_TEAM_COLORS,
   TEAM_BRANDING,
} from '#/utils/team-branding.ts';

describe('Team Branding', () => {
   test('contains branding for all active teams', () => {
      expect(Object.keys(TEAM_BRANDING)).toHaveLength(32);
      expect(TEAM_BRANDING.TOR.primaryColor).toBe('#00205B');
      expect(TEAM_BRANDING.UTA.name).toBe('Utah Mammoth');
   });

   test('normalizes alternate team abbreviations before lookup', () => {
      expect(getTeamBranding('tb')?.name).toBe('Tampa Bay Lightning');
      expect(getTeamBranding('utah')?.name).toBe('Utah Mammoth');
   });

   test('builds official light, dark, and secondary logo URLs', () => {
      expect(getTeamLogoUrl('TOR')).toBe(
         'https://assets.nhle.com/logos/nhl/svg/TOR_light.svg',
      );
      expect(
         getTeamLogoUrl('WSH', { theme: 'dark', secondary: true }),
      ).toBe(
         'https://assets.nhle.com/logos/nhl/svg/WSH_secondary_dark.svg',
      );
   });

   test.each(['light', 'dark'] as const)(
      'builds secondary %s logo URLs only where the logo exists',
      (theme) => {
         const available = Object.keys(TEAM_BRANDING).filter((team) => {
            try {
               getTeamLogoUrl(team, { theme, secondary: true });
               return true;
            } catch {
               return false;
            }
         });
         expect(available).toEqual(['CGY', 'WSH']);
         for (const team of available) {
            expect(getTeamLogoUrl(team, { theme, secondary: true })).toBe(
               `https://assets.nhle.com/logos/nhl/svg/${team}_secondary_${theme}.svg`,
            );
         }
      },
   );

   test('names the team and theme of a missing secondary logo', () => {
      expect(() => getTeamLogoUrl('tb', { secondary: true })).toThrow(
         new RangeError('No secondary light logo exists for TBL'),
      );
      expect(() =>
         getTeamLogoUrl('TOR', { theme: 'dark', secondary: true }),
      ).toThrow('No secondary dark logo exists for TOR');
   });

   test('builds primary logo URLs for every active team', () => {
      for (const team of Object.keys(TEAM_BRANDING)) {
         for (const theme of ['light', 'dark'] as const) {
            expect(getTeamLogoUrl(team, { theme })).toBe(
               `https://assets.nhle.com/logos/nhl/svg/${team}_${theme}.svg`,
            );
         }
      }
   });

   test('rejects unknown active team abbreviations for logo URLs', () => {
      expect(() => getTeamLogoUrl('XYZ')).toThrow(RangeError);
   });

   test('exposes historical palettes from the research dataset', () => {
      expect(HISTORICAL_TEAM_COLORS.BUF.period).toBe('2006-2020');
      expect(HISTORICAL_TEAM_COLORS.BUF.colors.navyBlue).toBe('#002654');
   });
});

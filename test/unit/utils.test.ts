import { describe, expect, test } from 'bun:test';
import { resolvePath } from '#/utils/utils.ts';

describe('resolvePath', () => {
   test('replaces placeholders with string and number values', () => {
      expect(
         resolvePath('/teams/{team}/{season}', { team: 'TOR', season: 0 }),
      ).toBe('/teams/TOR/0');
   });

   test('replaces every copy of a repeated placeholder', () => {
      expect(resolvePath('/{id}/a/{id}?x={id}', { id: 7 })).toBe(
         '/7/a/7?x=7',
      );
   });

   test.each(['$&', '$1', '$$', '$`', "$'", '$<name>'])(
      'inserts %s literally',
      (value) => {
         expect(resolvePath('/a/{q}/b', { q: value })).toBe(
            `/a/${value}/b`,
         );
      },
   );

   test('does not expand a placeholder that arrives in a value', () => {
      expect(
         resolvePath('/{first}/{other}', { first: '{other}', other: 'x' }),
      ).toBe('/{other}/x');
      expect(
         resolvePath('/{first}/{other}', { other: '{first}', first: 'x' }),
      ).toBe('/x/{first}');
   });

   test('leaves undefined and missing params in place', () => {
      expect(resolvePath('/{a}/{b}', { a: undefined })).toBe('/{a}/{b}');
   });

   test('does not resolve inherited names', () => {
      expect(resolvePath('/{constructor}/{toString}/{__proto__}', {})).toBe(
         '/{constructor}/{toString}/{__proto__}',
      );
   });

   test('does not encode values', () => {
      expect(resolvePath('/search?q={q}', { q: 'a b&c/d' })).toBe(
         '/search?q=a b&c/d',
      );
   });
});

/**
 * Resolves a path template by replacing placeholders with actual values from the params object.
 * Placeholders in the template should be in the format `{key}` where `key` corresponds to a key in the params object.
 * Every copy of a placeholder is replaced, and values are inserted as written:
 * they are not URL-encoded, and placeholders inside them are not expanded.
 * A placeholder whose param is missing or undefined is left in place.
 *
 * @param template - The path template containing placeholders (e.g., '/teams/{team}/stats')
 * @param params - An object mapping placeholder keys to their replacement values (e.g., { team: 'TOR' })
 * @returns The resolved path with placeholders replaced by actual values (e.g., '/teams/TOR/stats')
 *
 * @example
 * const pathTemplate = '/teams/{team}/stats';
 * const params = { team: 'TOR' };
 * const resolvedPath = resolvePath(pathTemplate, params);
 * console.log(resolvedPath); // Output: '/teams/TOR/stats'
 */
export function resolvePath(
   template: string,
   params: Record<string, string | number | undefined>,
): string {
   // One pass over the template, so inserted values are never scanned again
   return template.replace(
      /\{([^{}]*)\}/g,
      (placeholder: string, key: string) => {
         const value = Object.hasOwn(params, key) ? params[key] : undefined;
         return value === undefined ? placeholder : String(value);
      },
   );
}

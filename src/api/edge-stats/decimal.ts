/**
 * Exact arithmetic on decimal strings, for rewriting `factCayenneExp`
 * bounds (see `factCondition` in query.ts). Floating point would turn
 * `0.15 + 1e-9` into something that isn't the decimal the endpoint should
 * receive, so values are handled as BigInt integers scaled by 10^places.
 * Inputs are plain decimals (`-2.5`, `.5`, `20`), not exponents.
 */

/** Number of digits after the decimal point (`'1.250'` → 3, `'20'` → 0) */
export function decimalPlaces(value: string): number {
   return value.split('.')[1]?.length ?? 0;
}

/**
 * Parse a decimal string into an integer scaled by 10^places
 * (`toScaledInteger('-2.5', 3)` → `-2500n`). `places` must be at least
 * `decimalPlaces(value)`, or the extra digits would be misread.
 */
export function toScaledInteger(value: string, places: number): bigint {
   const negative = value.startsWith('-');
   const [whole = '', fraction = ''] = value.replace('-', '').split('.');
   const digits = BigInt(`${whole || '0'}${fraction.padEnd(places, '0')}`);
   return negative ? -digits : digits;
}

/**
 * Format an integer scaled by 10^places as a decimal string, without
 * trailing zeros (`fromScaledInteger(-2500n, 3)` → `'-2.5'`)
 */
export function fromScaledInteger(value: bigint, places: number): string {
   const sign = value < 0n ? '-' : '';
   const digits = (value < 0n ? -value : value)
      .toString()
      .padStart(places + 1, '0');
   const whole = digits.slice(0, digits.length - places);
   const fraction = digits.slice(digits.length - places).replace(/0+$/, '');
   return `${sign}${whole}${fraction ? `.${fraction}` : ''}`;
}

/** Round a decimal string toward negative infinity (`'-0.5'` → `-1n`) */
export function floorToInteger(value: string): bigint {
   const places = decimalPlaces(value);
   const scaled = toScaledInteger(value, places);
   const unit = 10n ** BigInt(places);
   const whole = scaled / unit; // BigInt division truncates toward zero
   return whole * unit !== scaled && scaled < 0n ? whole - 1n : whole;
}

/** Round a decimal string toward positive infinity (`'-0.5'` → `0n`) */
export function ceilToInteger(value: string): bigint {
   const places = decimalPlaces(value);
   const scaled = toScaledInteger(value, places);
   const unit = 10n ** BigInt(places);
   const whole = scaled / unit;
   return whole * unit !== scaled && scaled > 0n ? whole + 1n : whole;
}

/** Whether a decimal string has a nonzero fractional part (`'20.0'` → false) */
export function hasFraction(value: string): boolean {
   return ceilToInteger(value) !== floorToInteger(value);
}

import { describe, expect, test } from 'bun:test';
import {
   ceilToInteger,
   decimalPlaces,
   floorToInteger,
   fromScaledInteger,
   hasFraction,
   toScaledInteger,
} from '#/api/edge-stats/decimal.ts';

describe('decimalPlaces', () => {
   test('counts digits after the point', () => {
      expect(decimalPlaces('20')).toBe(0);
      expect(decimalPlaces('1.250')).toBe(3);
      expect(decimalPlaces('.5')).toBe(1);
      expect(decimalPlaces('5.')).toBe(0);
   });
});

describe('toScaledInteger / fromScaledInteger', () => {
   test('scales and unscales', () => {
      expect(toScaledInteger('0.15', 9)).toBe(150000000n);
      expect(toScaledInteger('-2.5', 3)).toBe(-2500n);
      expect(toScaledInteger('20', 2)).toBe(2000n);
      expect(toScaledInteger('.5', 2)).toBe(50n);
      expect(fromScaledInteger(-2500n, 3)).toBe('-2.5');
      expect(fromScaledInteger(150000001n, 9)).toBe('0.150000001');
      expect(fromScaledInteger(2000n, 2)).toBe('20');
      expect(fromScaledInteger(5n, 3)).toBe('0.005');
      expect(fromScaledInteger(-5n, 3)).toBe('-0.005');
   });
});

describe('floorToInteger / ceilToInteger', () => {
   test('round fractional values to either side', () => {
      expect(floorToInteger('20.5')).toBe(20n);
      expect(ceilToInteger('20.5')).toBe(21n);
      expect(floorToInteger('-2.5')).toBe(-3n);
      expect(ceilToInteger('-2.5')).toBe(-2n);
      expect(floorToInteger('-0.5')).toBe(-1n);
      expect(ceilToInteger('-0.5')).toBe(0n);
   });

   test('leave whole values alone', () => {
      expect(floorToInteger('20')).toBe(20n);
      expect(ceilToInteger('20')).toBe(20n);
      expect(floorToInteger('-3')).toBe(-3n);
      expect(ceilToInteger('20.00')).toBe(20n);
      expect(floorToInteger('20.')).toBe(20n);
   });

   test('handle values without a leading digit', () => {
      expect(floorToInteger('.5')).toBe(0n);
      expect(ceilToInteger('.5')).toBe(1n);
   });
});

describe('hasFraction', () => {
   test('is false for whole values however they are written', () => {
      expect(hasFraction('20')).toBeFalse();
      expect(hasFraction('20.0')).toBeFalse();
      expect(hasFraction('-3')).toBeFalse();
   });

   test('is true for fractional values', () => {
      expect(hasFraction('20.5')).toBeTrue();
      expect(hasFraction('-0.5')).toBeTrue();
      expect(hasFraction('.5')).toBeTrue();
   });
});

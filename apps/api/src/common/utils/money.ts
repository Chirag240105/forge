import { Decimal } from "decimal.js";

// Configure high precision and standard financial rounding; never use binary floats for money.
Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export type MoneyInput = string | number | Decimal;

/** Converts a string, number, or Decimal into an exact Decimal instance. */
export function toDecimal(value: MoneyInput): Decimal {
  return new Decimal(value);
}

/** Adds two monetary amounts and returns a 2-decimal fixed string. */
export function addMoney(a: MoneyInput, b: MoneyInput): string {
  return toDecimal(a).plus(toDecimal(b)).toFixed(2);
}

/** Deterministically sums an array of monetary amounts without floating-point drift. */
export function sumMoney(values: MoneyInput[]): string {
  return values.reduce<Decimal>((acc, val) => acc.plus(toDecimal(val)), new Decimal(0)).toFixed(2);
}

/** Computes exact line-item total (quantity * unitPrice) rounded to 2 decimal places. */
export function multiplyMoney(quantity: MoneyInput, unitPrice: MoneyInput): string {
  return toDecimal(quantity).times(toDecimal(unitPrice)).toFixed(2);
}

/** Subtracts baseline b from amount a and returns a 2-decimal fixed string. */
export function diffMoney(a: MoneyInput, b: MoneyInput): string {
  return toDecimal(a).minus(toDecimal(b)).toFixed(2);
}

/**
 * Calculates percentage difference relative to a baseline bid.
 * Returns null when baseline is zero to avoid division-by-zero errors.
 */
export function percentageDelta(value: MoneyInput, baseline: MoneyInput): number | null {
  const base = toDecimal(baseline);
  if (base.isZero()) {
    return null;
  }
  return Number(toDecimal(value).minus(base).div(base).times(100).toFixed(2));
}

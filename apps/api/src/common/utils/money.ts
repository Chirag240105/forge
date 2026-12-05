import { Decimal } from "decimal.js";

// Configure high precision for financial and procurement calculations.
Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export type MoneyInput = string | number | Decimal;

export function toDecimal(value: MoneyInput): Decimal {
  return new Decimal(value);
}

export function addMoney(a: MoneyInput, b: MoneyInput): string {
  return toDecimal(a).plus(toDecimal(b)).toFixed(2);
}

export function sumMoney(values: MoneyInput[]): string {
  return values.reduce<Decimal>((acc, val) => acc.plus(toDecimal(val)), new Decimal(0)).toFixed(2);
}

export function multiplyMoney(quantity: MoneyInput, unitPrice: MoneyInput): string {
  return toDecimal(quantity).times(toDecimal(unitPrice)).toFixed(2);
}

export function diffMoney(a: MoneyInput, b: MoneyInput): string {
  return toDecimal(a).minus(toDecimal(b)).toFixed(2);
}

export function percentageDelta(value: MoneyInput, baseline: MoneyInput): number | null {
  const base = toDecimal(baseline);
  if (base.isZero()) {
    return null;
  }
  return Number(toDecimal(value).minus(base).div(base).times(100).toFixed(2));
}

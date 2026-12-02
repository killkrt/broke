import { Decimal } from "decimal.js";

/** Canonical decimal string: no exponent, no trailing zeros after the point, "-0" normalised. */
export type DecimalString = string;

const DECIMAL_PATTERN = /^-?\d+(\.\d+)?$/;

const CANONICAL_PATTERN = /^-?(0|[1-9]\d*)(\.\d*[1-9])?$/;

/**
 * Divisions round at 50 significant digits, far beyond any displayed precision.
 * ROUND_HALF_UP is half away from zero, as domain.md requires for display rounding.
 */
const Exact = Decimal.clone({
  precision: 50,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -60,
  toExpPos: 60,
});

export function isDecimalString(value: string): boolean {
  return DECIMAL_PATTERN.test(value);
}

/** True for the form toDecimalString produces: no leading zeros, no trailing fractional zeros, no "-0". */
export function isCanonicalDecimal(value: string): boolean {
  return CANONICAL_PATTERN.test(value) && value !== "-0";
}

/** Rounds to `places` decimals, half away from zero. For display and final amounts only. */
export function round(value: DecimalString, places: number): DecimalString {
  return toDecimalString(dec(value).toDecimalPlaces(places, Decimal.ROUND_HALF_UP));
}

export function dec(value: DecimalString): Decimal {
  if (!isDecimalString(value)) {
    throw new RangeError(`Not a decimal string: ${JSON.stringify(value)}`);
  }
  return new Exact(value);
}

export function toDecimalString(value: Decimal): DecimalString {
  if (!value.isFinite()) {
    throw new RangeError("Decimal is not finite");
  }
  const fixed = value.toFixed();
  const trimmed = fixed.includes(".") ? fixed.replace(/0+$/, "").replace(/\.$/, "") : fixed;
  return trimmed === "-0" ? "0" : trimmed;
}

export function sum(values: readonly DecimalString[]): DecimalString {
  return toDecimalString(values.reduce((acc, v) => acc.plus(dec(v)), new Exact(0)));
}

const MAX_LITERAL = 100;
const MAX_EXPONENT = 60;

/**
 * Parses a numeric literal as it appears in a provider's response (JSON number source text or CSV
 * field), exponent notation included, into a canonical decimal string. Never goes through a float.
 */
export function parseDecimal(literal: string): DecimalString {
  const text = literal.trim();
  if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(text)) {
    throw new RangeError(`Not a number: ${JSON.stringify(literal.slice(0, 40))}`);
  }
  // Written out in full it could fill the memory: no price or rate is anywhere near this long.
  const exponent = Number(/[eE]([-+]?\d+)$/.exec(text)?.[1] ?? "0");
  if (text.length > MAX_LITERAL || Math.abs(exponent) > MAX_EXPONENT) {
    throw new RangeError(`Number out of range: ${JSON.stringify(literal.slice(0, 40))}`);
  }
  return toDecimalString(new Exact(text));
}

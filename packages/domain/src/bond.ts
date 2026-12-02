import { type DecimalString, dec, toDecimalString } from "./decimal.ts";

/** Bond coupon schedule (docs/domain.md, "Bonds"). No I/O. */

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parts(date: string): [number, number, number] {
  const [y, m, d] = date.split("-").map(Number);
  return [y ?? 0, m ?? 0, d ?? 0];
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Coupon dates in [from, to], going backwards from maturity in steps of 12 / frequency months. If
 * maturity is the last day of a month, every coupon date is the last day of its month; otherwise
 * the day is clamped to the month's length. Ascending.
 */
export function couponDates(
  maturity: string,
  frequency: number,
  from: string,
  to: string,
): string[] {
  if (![1, 2, 4, 12].includes(frequency)) throw new RangeError(`Bad frequency ${frequency}`);
  const [my, mm, md] = parts(maturity);
  const endOfMonth = md === daysInMonth(my, mm);
  const step = 12 / frequency;
  const out: string[] = [];
  for (let i = 0; ; i++) {
    const index = my * 12 + (mm - 1) - i * step;
    const y = Math.floor(index / 12);
    const m = (index % 12) + 1;
    const last = daysInMonth(y, m);
    const date = `${y}-${pad(m)}-${pad(endOfMonth ? last : Math.min(md, last))}`;
    if (date < from) break;
    if (date <= to) out.push(date);
  }
  return out.reverse();
}

/** Gross coupon on `nominal`: nominal × rate% / frequency, in the bond's currency. */
export function couponAmount(
  nominal: DecimalString,
  ratePercent: DecimalString,
  frequency: number,
): DecimalString {
  return toDecimalString(dec(nominal).times(dec(ratePercent)).div(100).div(frequency));
}

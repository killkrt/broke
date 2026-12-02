import { type DecimalString, dec, toDecimalString } from "./decimal.ts";
import { type AssetType, priceFactor } from "./position.ts";

/** One open position during the last session (docs/domain.md, "Horizons", day). */
export interface DayPosition {
  readonly type: AssetType;
  readonly quantity: DecimalString;
  readonly fxRate: DecimalString;
  /** Price now, and when it was quoted if that was during the session (ISO UTC). */
  readonly price: DecimalString;
  readonly quotedAt: string | null;
  /** Close before the session, per unit of today. */
  readonly previousPrice: DecimalString;
  /** One-minute bars of the session, oldest first; empty when the source has none. */
  readonly bars: readonly { readonly at: string; readonly price: DecimalString }[];
}

export interface DayPoint {
  /** ISO UTC instant. */
  readonly at: string;
  readonly value: DecimalString;
}

/**
 * Value of today's quantities minute by minute, the last point being the value now. Empty when no
 * position has bars.
 */
export function dayChart(positions: readonly DayPosition[]): DayPoint[] {
  if (!positions.some((p) => p.bars.length > 0)) return [];
  const times = new Set<string>();
  for (const p of positions) {
    for (const b of p.bars) times.add(b.at);
    if (p.quotedAt) times.add(p.quotedAt);
  }
  const ordered = [...times].sort();
  const walkers = positions.map((p) => {
    const factor = dec(p.quantity).times(priceFactor(p.type)).div(dec(p.fxRate));
    const now = factor.times(dec(p.price));
    const previous = factor.times(dec(p.previousPrice));
    let i = -1;
    let value = p.quotedAt === null ? now : previous;
    return (at: string) => {
      const before = i;
      while (i + 1 < p.bars.length && (p.bars[i + 1] as { at: string }).at <= at) i++;
      if (i !== before) value = factor.times(dec((p.bars[i] as { price: string }).price));
      // The quote is the last word: the value now.
      if (p.quotedAt !== null && at >= p.quotedAt) value = now;
      return value;
    };
  });
  return ordered.map((at) => ({
    at,
    value: toDecimalString(walkers.reduce((sum, w) => sum.plus(w(at)), dec("0"))),
  }));
}

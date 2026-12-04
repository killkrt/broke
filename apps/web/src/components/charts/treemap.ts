/** Geometry of the positions map: a squarified treemap (Bruls, Huizing, van Wijk). */

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The worst aspect ratio of a row of areas laid along a side of the given length. */
function worst(min: number, max: number, sum: number, side: number): number {
  const s2 = side * side;
  const sum2 = sum * sum;
  return Math.max((s2 * max) / sum2, sum2 / (s2 * min));
}

/**
 * One rectangle per value, in the same order, filling `width` × `height` with areas proportional
 * to the values and shapes as close to squares as the order allows. Values are expected largest
 * first and positive; a value of 0 or less gets an empty rectangle.
 */
export function treemap(values: readonly number[], width: number, height: number): Rect[] {
  const out: Rect[] = values.map(() => ({ x: 0, y: 0, width: 0, height: 0 }));
  const shown = values.map((v, index) => ({ v, index })).filter((c) => c.v > 0);
  const total = shown.reduce((a, c) => a + c.v, 0);
  if (total <= 0 || width <= 0 || height <= 0) return out;
  const scale = (width * height) / total;
  const areas = shown.map((c) => c.v * scale);
  let x = 0;
  let y = 0;
  let w = width;
  let h = height;
  let i = 0;
  while (i < areas.length) {
    const side = Math.min(w, h);
    let sum = areas[i] as number;
    let min = sum;
    let max = sum;
    let j = i + 1;
    while (j < areas.length) {
      const a = areas[j] as number;
      const next = worst(Math.min(min, a), Math.max(max, a), sum + a, side);
      if (next > worst(min, max, sum, side)) break;
      sum += a;
      min = Math.min(min, a);
      max = Math.max(max, a);
      j++;
    }
    // The row takes a strip along the shorter side; what is left goes to the next rows.
    const thickness = sum / side;
    let along = 0;
    for (let k = i; k < j; k++) {
      const length = (areas[k] as number) / thickness;
      const index = (shown[k] as { index: number }).index;
      out[index] =
        w >= h
          ? { x, y: y + along, width: thickness, height: length }
          : { x: x + along, y, width: length, height: thickness };
      along += length;
    }
    if (w >= h) {
      x += thickness;
      w -= thickness;
    } else {
      y += thickness;
      h -= thickness;
    }
    i = j;
  }
  return out;
}

/** Full strength of the tint of a tile, by horizon (design.md "Positions map"). */
export const MAP_FULL: Readonly<Record<string, number>> = {
  "1d": 0.02,
  "1w": 0.04,
  "1m": 0.08,
  ytd: 0.25,
  "1y": 0.25,
  max: 0.25,
};

/** 0 to 1: how strongly a return tints its tile. */
export function tintStrength(value: number, full: number): number {
  return Math.min(1, Math.abs(value) / full);
}

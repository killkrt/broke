/**
 * Chart geometry. Values become plain numbers here only to place pixels: every number shown as
 * text is formatted from the API's decimal strings.
 */
export interface Box {
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export function boxFor(width: number, height: number): Box {
  return { width, height, left: 16, right: 64, top: 16, bottom: 26 };
}

export interface Ticks {
  readonly step: number;
  readonly values: readonly number[];
}

/** Round values (1, 2, 2.5, 5 × a power of ten) covering [min, max]. */
export function niceTicks(min: number, max: number, count = 4): Ticks {
  const span = max - min || 1;
  const raw = span / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? raw;
  const values: number[] = [];
  for (let i = Math.ceil(min / step - 1e-9); i * step <= max + step * 1e-9; i++) {
    values.push(i * step || 0); // no "-0"
  }
  return { step, values };
}

/** [min, max] of the values with some room on both sides. */
export function paddedRange(values: readonly number[]): [number, number] {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const pad = (max - min) * 0.08 || Math.abs(max) * 0.01 || 1;
  return [min - pad, max + pad];
}

/** Consecutive runs of points with the same flag; runs share their boundary point. */
export function runs(flags: readonly boolean[]): { from: number; to: number; flag: boolean }[] {
  const out: { from: number; to: number; flag: boolean }[] = [];
  for (let i = 1; i < flags.length; i++) {
    const flag = flags[i] as boolean;
    const last = out.at(-1);
    if (last && last.flag === flag) last.to = i;
    else out.push({ from: i - 1, to: i, flag });
  }
  return out;
}

/** Up to `count` evenly spaced indexes, first and last included. */
export function spread(length: number, count: number): number[] {
  if (length <= 1) return length === 1 ? [0] : [];
  const n = Math.min(count, length);
  return [
    ...new Set(Array.from({ length: n }, (_, i) => Math.round((i * (length - 1)) / (n - 1)))),
  ];
}

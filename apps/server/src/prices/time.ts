/** Time helpers for exchange data. Markets are in Europe/Rome or Europe/Berlin (same offsets). */
export const MARKET_TZ = "Europe/Rome";

const partsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: MARKET_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function romeParts(instant: Date) {
  const p = Object.fromEntries(partsFormatter.formatToParts(instant).map((x) => [x.type, x.value]));
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour),
    minute: Number(p.minute),
    second: Number(p.second),
    weekday: new Date(`${p.year}-${p.month}-${p.day}T12:00:00Z`).getUTCDay(),
  };
}

/** Calendar date in Rome for an instant. */
export function romeDate(instant: Date): string {
  return romeParts(instant).date;
}

/** Minutes since midnight and weekday (0 = Sunday) in Rome. */
export function romeClock(instant: Date): { minutes: number; weekday: number; date: string } {
  const p = romeParts(instant);
  return { minutes: p.hour * 60 + p.minute, weekday: p.weekday, date: p.date };
}

/**
 * Borsa Italiana encodes Rome wall-clock time as if it were UTC (09:05 Rome → "09:05Z").
 * Returns the real instant: the same wall-clock reading interpreted in Europe/Rome.
 */
export function romeWallClockToUtc(fakeUtcMs: number): Date {
  // Rome is UTC+1 or UTC+2; try both and keep the one whose Rome reading matches.
  for (const offsetHours of [1, 2]) {
    const candidate = new Date(fakeUtcMs - offsetHours * 3_600_000);
    const p = romeParts(candidate);
    const wall = Date.UTC(
      Number(p.date.slice(0, 4)),
      Number(p.date.slice(5, 7)) - 1,
      Number(p.date.slice(8, 10)),
      p.hour,
      p.minute,
      p.second,
    );
    if (wall === fakeUtcMs - (fakeUtcMs % 1000)) return candidate;
  }
  // Non-existent wall-clock time (spring-forward gap): fall back to UTC+1.
  return new Date(fakeUtcMs - 3_600_000);
}

/** UTC calendar date of an epoch-milliseconds timestamp (Borsa daily bars are midnight "UTC"). */
export function utcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function addYears(date: string, years: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
}

/** Regular trading hours of Borsa Italiana and Xetra, with a margin for the 15-minute delay. */
export function isMarketOpen(instant: Date): boolean {
  const { minutes, weekday } = romeClock(instant);
  return weekday >= 1 && weekday <= 5 && minutes >= 8 * 60 + 55 && minutes <= 18 * 60;
}

/** 17:30 in Rome on a session date, as an ISO instant (winter and summer time). */
export function sessionClose(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return romeWallClockToUtc(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 17, 30)).toISOString();
}

/** The last Monday-to-Friday date strictly before `date`. */
export function previousWeekday(date: string): string {
  let d = addDays(date, -1);
  while ([0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())) d = addDays(d, -1);
  return d;
}

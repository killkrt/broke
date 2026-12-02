/** Calendar dates as whole day numbers (days since 1970-01-01), for day-by-day loops. */
const DAY_MS = 86_400_000;

export function dayNumber(date: string): number {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
}

export function dateOf(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = Monday … 6 = Sunday (1970-01-01 was a Thursday). */
export function weekdayOf(day: number): number {
  return (((day + 3) % 7) + 7) % 7;
}

/** How many Mondays to Fridays there are in (from, to]. */
export function weekdaysBetween(from: number, to: number): number {
  // Weekdays up to and including `day`, counted from a fixed Monday.
  const upTo = (day: number) => {
    const n = day + 4; // 1 on the Monday 1969-12-29 (day −3)
    const weeks = Math.floor(n / 7);
    return weeks * 5 + Math.min(n - weeks * 7, 5);
  };
  return upTo(to) - upTo(from);
}

/** The same day `months` earlier; the last day of the month when it does not exist there. */
export function monthsBefore(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(y, m - months, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 - months, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

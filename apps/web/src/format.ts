import { type DecimalString, dec, isDecimalString, toDecimalString } from "@broke/domain";

/**
 * Italian formats for every number and date (guardrail 5). Intl receives decimal strings, which it
 * formats exactly; no amount goes through a binary float. Rounding is half away from zero
 * (Intl's default "halfExpand"), as domain.md requires.
 */
const LOCALE = "it-IT";
const MINUS = "−";

const literal = (v: DecimalString) => v as Intl.StringNumericLiteral;

const euroFormat = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: "EUR",
  useGrouping: "always",
  signDisplay: "negative",
});

export function formatEuro(value: DecimalString): string {
  return euroFormat.format(literal(value));
}

/** Integer part and ",dd €" separately, for the headline (decimals at half size). */
export function splitEuro(value: DecimalString): { int: string; rest: string } {
  const text = formatEuro(value);
  const i = text.lastIndexOf(",");
  return i < 0 ? { int: text, rest: "" } : { int: text.slice(0, i), rest: text.slice(i) };
}

function sign(value: DecimalString): "" | "+" | typeof MINUS {
  const d = dec(value);
  if (d.isZero()) return "";
  return d.isNegative() ? MINUS : "+";
}

/** "+1.234,56 €" / "−12,00 €": every signed amount shows its sign (design.md). */
export function formatSignedEuro(value: DecimalString): string {
  const rounded = dec(value).toDecimalPlaces(2);
  if (rounded.isZero()) return formatEuro("0");
  return `${sign(toDecimalString(rounded))}${formatEuro(toDecimalString(rounded.abs()))}`;
}

const percentFormat = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: "always",
});

/** A fraction (0.2019) as "+20,19%". */
export function formatSignedPercent(fraction: DecimalString): string {
  const pct = dec(fraction).times(100).toDecimalPlaces(2);
  if (pct.isZero()) return `${percentFormat.format(literal("0"))}%`;
  return `${sign(toDecimalString(pct))}${percentFormat.format(literal(toDecimalString(pct.abs())))}%`;
}

/** A fraction (0.2019) as "20,19%", for shares of a whole. */
export function formatPercent(fraction: DecimalString): string {
  return `${percentFormat.format(literal(toDecimalString(dec(fraction).times(100))))}%`;
}

const countryNames = new Intl.DisplayNames([LOCALE], { type: "region" });

/** ISO country code as its Italian name. */
export function countryName(code: string): string {
  return countryNames.of(code) ?? code;
}

export function isGain(value: DecimalString): boolean {
  return !dec(value).isNegative();
}

/** Plain number with up to `max` decimals and at least `min`. */
export function formatNumber(value: DecimalString, min = 0, max = 8): string {
  return new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: min,
    maximumFractionDigits: max,
    useGrouping: "always",
  }).format(literal(value));
}

/** Prices as entered, up to 6 decimals (domain.md), at least 2. */
export function formatPrice(value: DecimalString, currency: string): string {
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
    useGrouping: "always",
  }).format(literal(value));
}

/** Bond prices: percentage of nominal, "98,50%". */
export function formatBondPrice(value: DecimalString): string {
  return `${formatNumber(value, 2, 6)}%`;
}

export function formatQuantity(value: DecimalString): string {
  return formatNumber(value, 0, 8);
}

const dateLong = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const dateShort = new Intl.DateTimeFormat(LOCALE, {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});
const dayTime = new Intl.DateTimeFormat(LOCALE, {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

/** A calendar date "2025-01-10" as "10 gennaio 2025". */
export function formatDate(date: string): string {
  return dateLong.format(new Date(`${date}T00:00:00Z`));
}

export function formatDateShort(date: string): string {
  return dateShort.format(new Date(`${date}T00:00:00Z`));
}

/** An instant as "ven 27 nov, 17:35" in the viewer's time zone. */
export function formatDayTime(iso: string): string {
  return dayTime.format(new Date(iso));
}

const dayMonth = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const monthYear = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  year: "2-digit",
  timeZone: "UTC",
});
const time = new Intl.DateTimeFormat(LOCALE, { hour: "2-digit", minute: "2-digit" });

/** "27 nov" */
export function formatDayMonth(date: string): string {
  return dayMonth.format(new Date(`${date}T00:00:00Z`));
}

const monthLong = new Intl.DateTimeFormat(LOCALE, {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const monthShort = new Intl.DateTimeFormat(LOCALE, { month: "short", timeZone: "UTC" });

/** "marzo 2027" */
export function formatMonth(date: string): string {
  return monthLong.format(new Date(`${date}T00:00:00Z`));
}

/** "mar" */
export function formatMonthShort(date: string): string {
  return monthShort.format(new Date(`${date}T00:00:00Z`));
}

/** "nov 26" */
export function formatMonthYear(date: string): string {
  return monthYear.format(new Date(`${date}T00:00:00Z`));
}

export function formatTime(iso: string): string {
  return time.format(new Date(iso));
}

/** Today in Rome, as the server counts days. */
export function todayRome(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(now);
}

/** Decimals an axis needs for its labels to differ, given the distance between them. */
function axisDecimals(step: number): number {
  for (let d = 0; d < 4; d++) {
    const scaled = step * 10 ** d;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-6) return d;
  }
  return 4;
}

function axisNumber(value: number, decimals: number): string {
  return new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: "always",
    signDisplay: "negative",
  }).format(Math.abs(value));
}

/** Axis labels: "120k" from ten thousand up when the steps allow it, plain below. */
export function formatAxisEuro(value: number, step: number, signed = false): string {
  const sign = value < 0 ? MINUS : signed && value > 0 ? "+" : "";
  const thousands = step >= 1000 || (step >= 100 && Math.abs(value) >= 10_000);
  const text = thousands
    ? `${axisNumber(value / 1000, axisDecimals(step / 1000))}k`
    : axisNumber(value, axisDecimals(step));
  return value === 0 ? "0" : `${sign}${text}`;
}

/** Percentage axis; `value` is already in percent. */
export function formatAxisPercent(value: number, step: number): string {
  const decimals = axisDecimals(step);
  if (Number(value.toFixed(decimals)) === 0) return "0%";
  return `${value < 0 ? MINUS : "+"}${axisNumber(value, decimals)}%`;
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: "short", timeStyle: "medium" }).format(
    new Date(iso),
  );
}

/**
 * Reads a number typed by the user. A comma is always the decimal separator ("1.234,56").
 * Without a comma, a single dot is a decimal point ("100.413", a MOT bond price), except that
 * whole quantities may use it as a thousands separator ("10.000" nominal) when `thousandsDot` is
 * set. Several dots are thousands separators. English grouping ("1,234.56") is rejected rather
 * than guessed. Returns a canonical decimal string, or null when the text is not a number.
 */
export function parseUserDecimal(
  text: string,
  options: { thousandsDot?: boolean } = {},
): DecimalString | null {
  let s = text.trim().replace(/\s|'/g, "");
  if (s === "") return null;
  const commas = (s.match(/,/g) ?? []).length;
  const dots = (s.match(/\./g) ?? []).length;
  if (commas > 1 || (commas === 1 && s.lastIndexOf(".") > s.indexOf(","))) return null;
  if (commas === 1) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (dots > 1) {
    s = s.replace(/\./g, "");
  } else if (dots === 1 && options.thousandsDot && /^-?[1-9]\d{0,2}\.\d{3}$/.test(s)) {
    s = s.replace(".", "");
  }
  if (!isDecimalString(s)) return null;
  return toDecimalString(dec(s));
}

/**
 * Euro and cents typed by the user, as the API takes them: "5.000" is five thousand, as Italians
 * write it; more than two decimals is not an amount. Null when it is not one.
 */
export function parseMoney(text: string): DecimalString | null {
  const v = parseUserDecimal(text, { thousandsDot: true });
  return v !== null && /^-?\d{1,13}(\.\d{1,2})?$/.test(v) ? v : null;
}

/** A decimal for an input field, Italian style without grouping ("126,9"). */
export function toInputText(value: DecimalString | null | undefined): string {
  return value ? value.replace(".", ",") : "";
}

/** A file size: "1,4 MB". */
export function formatSize(bytes: number): string {
  const [value, unit] = bytes < 1_000_000 ? [bytes / 1000, "kB"] : [bytes / 1_000_000, "MB"];
  return `${new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 }).format(value)} ${unit}`;
}

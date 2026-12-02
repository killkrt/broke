/** Reading of delimited text as banks and brokers export it (domain.md "CSV import"). */

import { type DecimalString, parseDecimal } from "./decimal.ts";

export interface CsvRow {
  /** 1-based line of the file where the row starts. */
  readonly line: number;
  readonly cells: readonly string[];
}

export interface CsvTable {
  readonly delimiter: string;
  /** 1-based line of the header. */
  readonly headerLine: number;
  /** Unique, never empty. */
  readonly columns: readonly string[];
  readonly rows: readonly CsvRow[];
}

const DELIMITERS = [";", ",", "\t", "|"] as const;

/** A quoted cell longer than this many lines is a stray quote, not a note. */
const MAX_CELL_LINES = 5;

/** Splits delimited text (RFC 4180 quotes, any line ending, optional BOM); blank lines are dropped. */
export function parseCsv(text: string, delimiter: string): CsvRow[] {
  const src = text.startsWith("\uFEFF") ? text.slice(1) : text;
  // A quote never closed would swallow the rest of the file: it is read again as a character.
  const literal = new Set<number>();
  for (let attempt = 0; attempt < 20; attempt++) {
    const result = split(src, delimiter, literal);
    if (!("stray" in result)) return result.rows;
    literal.add(result.stray);
  }
  const last = split(src, delimiter, null);
  return "rows" in last ? last.rows : [];
}

/** One pass; `literal` holds the quotes to read as characters (null: all of them). */
function split(
  src: string,
  delimiter: string,
  literal: ReadonlySet<number> | null,
): { rows: CsvRow[] } | { stray: number } {
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let cell = "";
  /** Where the open quote is; -1 outside quotes. */
  let quote = -1;
  let quoteLine = 1;
  let line = 1;
  let start = 1;
  const endRow = () => {
    cells.push(cell.trim());
    if (cells.some((c) => c !== "")) rows.push({ line: start, cells });
    cells = [];
    cell = "";
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote >= 0) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quote = -1;
      } else {
        if (c === "\n" && ++line - quoteLine >= MAX_CELL_LINES) return { stray: quote };
        cell += c;
      }
    } else if (c === '"' && cell.trim() === "" && literal !== null && !literal.has(i)) {
      cell = "";
      quote = i;
      quoteLine = line;
    } else if (c === delimiter) {
      cells.push(cell.trim());
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      endRow();
      line++;
      start = line;
    } else {
      cell += c;
    }
  }
  if (quote >= 0) return { stray: quote };
  endRow();
  return { rows };
}

const filled = (r: CsvRow) => r.cells.filter((c) => c !== "").length;

const looksLikeData = (cell: string) =>
  /^[-+−(]?[\d.,'\s]*\d[\d.,'\s]*\)?\s*[€$£%]?$/.test(cell) ||
  /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/.test(cell);

/** The header: the first row about as full as the fullest one, with no number or date in it. */
function findHeader(rows: readonly CsvRow[]): number {
  const most = rows.reduce((a, r) => Math.max(a, filled(r)), 0);
  const enough = Math.max(2, Math.ceil(most * 0.6));
  return rows.findIndex((r) => filled(r) >= enough && !r.cells.some(looksLikeData));
}

function toTable(rows: readonly CsvRow[], delimiter: string, header: number): CsvTable {
  const head = rows[header] as CsvRow;
  const columns: string[] = [];
  head.cells.forEach((name, i) => {
    const base = name || `#${i + 1}`;
    let unique = base;
    for (let n = 2; columns.includes(unique); n++) unique = `${base} (${n})`;
    columns.push(unique);
  });
  return { delimiter, headerLine: head.line, columns, rows: rows.slice(header + 1) };
}

/** Finds separator and header by itself; null when the text is not a table with at least one row. */
export function readCsv(text: string): CsvTable | null {
  let best: { table: CsvTable; score: number } | null = null;
  for (const d of DELIMITERS) {
    const rows = parseCsv(text, d);
    const header = findHeader(rows);
    if (header < 0) continue;
    const table = toTable(rows, d, header);
    const width = table.columns.length;
    const regular = table.rows.filter((r) => r.cells.length === width).length;
    if (width < 2 || table.rows.length === 0) continue;
    // The right separator cuts every row into the same number of cells.
    const score = (regular / table.rows.length) * 1000 + Math.min(width, 100);
    if (!best || score > best.score) best = { table, score };
  }
  return best?.table ?? null;
}

export type DecimalMark = "," | ".";

/**
 * A number as written in the file, with the given decimal mark. Thousands must be grouped by three:
 * "1.5" with a decimal comma is refused rather than read as 15. Null when it is not a number.
 */
export function parseFileNumber(text: string, mark: DecimalMark): DecimalString | null {
  let s = text.replace(/[\s  ]|EUR|USD|[€$£%]/gi, "").replace(/−/g, "-");
  let negative = false;
  const paren = /^\((.*)\)$/.exec(s);
  if (paren) {
    negative = true;
    s = paren[1] as string;
  }
  const sign = /^([-+])?(.*?)([-+])?$/.exec(s);
  if (!sign || (sign[1] && sign[3])) return null;
  if ((sign[1] ?? sign[3]) === "-") negative = !negative;
  s = sign[2] as string;
  const group = mark === "," ? "[.']" : "[,']";
  const point = mark === "," ? "," : "\\.";
  if (!new RegExp(`^(\\d+|[1-9]\\d{0,2}(${group}\\d{3})+)?(${point}\\d*)?$`).test(s)) return null;
  if (!/\d/.test(s) || s.length > 40) return null;
  const plain = s.replace(new RegExp(group, "g"), "").replace(mark, ".");
  const value = parseDecimal(plain.endsWith(".") ? plain.slice(0, -1) : plain);
  return negative && value !== "0" ? `-${value}` : value;
}

/** The decimal mark the cells are written with; a comma when nothing tells. */
export function guessDecimalMark(cells: readonly string[]): DecimalMark {
  let comma = 0;
  let point = 0;
  for (const raw of cells) {
    const c = raw.replace(/[^\d.,]/g, "");
    const last = Math.max(c.lastIndexOf(","), c.lastIndexOf("."));
    if (last < 0) continue;
    const decimals = c.length - last - 1;
    const both = c.includes(",") && c.includes(".");
    // Three digits after a lone separator could be thousands, unless a zero comes before: "0.500".
    if (!both && decimals === 3 && !/^0[.,]/.test(c)) continue;
    if (c[last] === ",") comma++;
    else point++;
  }
  return point > comma ? "." : ",";
}

export type DateOrder = "dmy" | "mdy" | "ymd";

/** A calendar date as YYYY-MM-DD (a time after it is ignored); null when it is not one. */
export function parseFileDate(text: string, order: DateOrder): string | null {
  const t = text.trim();
  const m =
    /^(\d{1,4})[-/. ](\d{1,2})[-/. ](\d{1,4})(?:[T ].*)?$/.exec(t) ??
    /^(\d{4})(\d{2})(\d{2})$/.exec(t);
  if (!m) return null;
  const [a, b, c] = [m[1], m[2], m[3]] as [string, string, string];
  const [y, mo, d] = order === "ymd" ? [a, b, c] : order === "dmy" ? [c, b, a] : [c, a, b];
  const year = y.length === 2 ? `20${y}` : y;
  if (year.length !== 4 || mo.length > 2 || d.length > 2) return null;
  const iso = `${year}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso ? null : iso;
}

/** The order of the dates: the only one every cell can be read with, day first when in doubt. */
export function guessDateOrder(cells: readonly string[]): DateOrder {
  const some = cells.filter((c) => c !== "").slice(0, 500);
  const orders: DateOrder[] = ["dmy", "ymd", "mdy"];
  let best: DateOrder = "dmy";
  let most = -1;
  for (const o of orders) {
    const n = some.filter((c) => parseFileDate(c, o) !== null).length;
    if (n > most) {
      most = n;
      best = o;
    }
  }
  return best;
}

/** From the rows of a broker's file to movements (domain.md "CSV import"). Pure: no assets, no I/O. */

import type { Decimal } from "decimal.js";
import {
  type CsvRow,
  type CsvTable,
  type DateOrder,
  type DecimalMark,
  parseFileDate,
  parseFileNumber,
} from "./csv.ts";
import { type DecimalString, dec, round, toDecimalString } from "./decimal.ts";
import { type AssetType, priceFactor, type TaxKind } from "./position.ts";

export const IMPORT_FIELDS = [
  "date",
  "type",
  "isin",
  "ticker",
  "name",
  "quantity",
  "price",
  "amount",
  "amountCurrency",
  "currency",
  "fxRate",
  "fees",
  "tax",
  "accrued",
  "order",
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

export const IMPORT_KINDS = [
  "buy",
  "sell",
  "redemption",
  "income",
  "fee",
  "accrued",
  "income_tax",
  "withholding",
  "gain_tax",
  "stamp_duty",
  "other_tax",
  "ignore",
] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

export interface ImportMapping {
  /** Header of the column each field is read from. */
  readonly columns: Readonly<Partial<Record<ImportField, string>>>;
  /** Kind of each operation label, keyed by `labelKey`. */
  readonly kinds: Readonly<Record<string, ImportKind>>;
  readonly dateOrder: DateOrder;
  readonly decimalMark: DecimalMark;
  /** Amounts carry the sign of the money: negative out, positive in. */
  readonly signed: boolean;
  /** How the ticker says the market; Directa prefixes it. */
  readonly tickers: "plain" | "directa";
  /** Header of a column that must not be empty: rows without it are left out (Trade Republic's cash rows). */
  readonly onlyWith?: string;
  /**
   * The price column is per unit of quantity, bonds included (1.0308, not 103.08); what a trade's
   * amount has beyond `quantity × price` is accrued interest.
   */
  readonly unitPrices?: boolean;
}

/** Labels are compared without case, outer spaces and footnote marks. */
export const labelKey = (label: string): string =>
  label.trim().replace(/\*+$/, "").replace(/\s+/g, " ").trim().toLowerCase();

export interface ImportSecurity {
  /** ISIN, or else ticker, or else name: what identifies the security inside the file. */
  readonly key: string;
  readonly isin: string | null;
  readonly ticker: string | null;
  readonly name: string | null;
}

/** A movement read from the file, before its security is known. */
export interface ImportDraft {
  readonly key: string;
  /** Lines of the file it comes from. */
  readonly lines: readonly number[];
  readonly kind: "buy" | "sell" | "redemption" | "income" | "tax";
  readonly date: string;
  readonly security: string | null;
  readonly currency: string;
  /** Null: the file does not say, the ECB rate of the date applies. */
  readonly fxRate: DecimalString | null;
  readonly quantity: DecimalString | null;
  /** Trades: the file's unit price; null when it comes from the amount. */
  readonly price: DecimalString | null;
  /** The price is per unit of quantity even for a bond (mapping `unitPrices`). */
  readonly unitPrice: boolean;
  /** Trades: value without fees and accrued interest. Income: gross. Currency of the movement. */
  readonly amount: DecimalString | null;
  readonly fees: DecimalString;
  readonly accrued: DecimalString | null;
  readonly taxWithheld: DecimalString;
  readonly taxKind: TaxKind | null;
  /** Taxes: EUR, negative for a credit. */
  readonly taxAmount: DecimalString | null;
}

export type ImportIssueCode =
  | "bad_date"
  | "bad_number"
  | "unknown_kind"
  | "security_missing"
  | "quantity_missing"
  | "amount_missing"
  | "amount_sign"
  | "currency_unknown"
  | "order_not_found"
  | "order_incomplete";

export interface ImportIssue {
  readonly line: number;
  readonly code: ImportIssueCode;
  /** The label of the row and the text that could not be read. */
  readonly label: string;
  readonly text: string;
}

export interface ImportResult {
  /** In date order; on the same date, in the order things happened in the file. */
  readonly drafts: readonly ImportDraft[];
  readonly issues: readonly ImportIssue[];
  readonly securities: readonly ImportSecurity[];
  /** Labels of the rows left out on purpose. */
  readonly ignored: readonly { label: string; count: number }[];
}

const ISIN = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
const PLACES = 10;

class RowProblem extends Error {
  readonly code: ImportIssueCode;
  readonly text: string;
  constructor(code: ImportIssueCode, text = "") {
    super(code);
    this.code = code;
    this.text = text;
  }
}

interface Money {
  readonly currency: string;
  /** In the currency, with the file's sign. */
  readonly value: Decimal;
  /** The same in EUR; null when the file gives no rate. */
  readonly eur: Decimal | null;
}

interface ReadRow {
  readonly row: CsvRow;
  readonly label: string;
  readonly kind: ImportKind;
  readonly date: string;
  readonly security: ImportSecurity | null;
  readonly order: string;
  readonly currency: string;
  readonly number: (f: ImportField) => Decimal | null;
  readonly money: () => Money | null;
}

const ZERO = dec("0");

/** The distinct operation labels of the file, with how many rows each has. */
export function importLabels(
  table: CsvTable,
  column: string,
  onlyWith?: string,
): { label: string; count: number }[] {
  const index = table.columns.indexOf(column);
  const out = new Map<string, { label: string; count: number }>();
  if (index < 0) return [];
  const kept = keptRow(table, onlyWith);
  for (const r of table.rows) {
    if (!kept(r)) continue;
    const label = r.cells[index] ?? "";
    const key = labelKey(label);
    const known = out.get(key);
    if (known) known.count++;
    else out.set(key, { label, count: 1 });
  }
  return [...out.values()].sort((a, b) => b.count - a.count);
}

/** Whether a row is read at all: the mapping's `onlyWith` column, when there is one, is not empty. */
function keptRow(table: CsvTable, onlyWith: string | undefined): (row: CsvRow) => boolean {
  if (onlyWith === undefined) return () => true;
  const i = table.columns.indexOf(onlyWith);
  return (row) => i >= 0 && (row.cells[i] ?? "").trim() !== "";
}

function reader(table: CsvTable, m: ImportMapping) {
  const index = new Map<ImportField, number>();
  for (const f of IMPORT_FIELDS) {
    const name = m.columns[f];
    const i = name === undefined ? -1 : table.columns.indexOf(name);
    if (i >= 0) index.set(f, i);
  }
  return (row: CsvRow): ReadRow => {
    const cell = (f: ImportField) => {
      const i = index.get(f);
      return i === undefined ? "" : (row.cells[i] ?? "");
    };
    const label = cell("type");
    // Object.hasOwn: a label such as "constructor" is not a kind.
    const key = labelKey(label);
    const kind = Object.hasOwn(m.kinds, key) ? m.kinds[key] : undefined;
    if (!kind) throw new RowProblem("unknown_kind", label);
    const date = parseFileDate(cell("date"), m.dateOrder);
    if (!date) throw new RowProblem("bad_date", cell("date"));
    const number = (f: ImportField) => {
      const text = cell(f);
      if (text === "") return null;
      const n = parseFileNumber(text, m.decimalMark);
      if (n === null) throw new RowProblem("bad_number", text);
      return dec(n);
    };
    const isinCell = cell("isin").toUpperCase();
    const isin = ISIN.test(isinCell) ? isinCell : null;
    // A symbol in the ISIN column that is not an ISIN (Trade Republic's "BTC") is a ticker.
    const ticker = cell("ticker") || (isin === null ? cell("isin").trim() || null : null);
    const name = cell("name") || null;
    const id = isin ?? ticker ?? name;
    const currencyOf = () => {
      const currency = cell("currency").toUpperCase() || "EUR";
      if (!/^[A-Z]{3}$/.test(currency)) throw new RowProblem("currency_unknown", currency);
      return currency;
    };
    const money = (): Money | null => {
      const currency = currencyOf();
      const eur = number("amount");
      const own = number("amountCurrency");
      if (currency === "EUR") {
        const value = eur ?? own;
        return value === null ? null : { currency, value, eur: value };
      }
      if (own && !own.isZero()) {
        const rate = number("fxRate");
        const inEur = eur && !eur.isZero() ? eur : rate?.greaterThan(0) ? own.div(rate) : null;
        return { currency, value: own, eur: inEur };
      }
      return eur === null ? null : { currency: "EUR", value: eur, eur };
    };
    return {
      row,
      label,
      kind,
      date,
      security: id === null ? null : { key: id.toUpperCase(), isin, ticker, name },
      order: cell("order"),
      currency: currencyOf(),
      number,
      money,
    };
  };
}

const str = (d: Decimal) => toDecimalString(d);
const cut = (d: Decimal) => round(str(d), PLACES);

function need<T>(value: T | null, code: ImportIssueCode): T {
  if (value === null) throw new RowProblem(code);
  return value;
}

interface TradeRow {
  readonly r: ReadRow;
  readonly quantity: Decimal;
  readonly price: Decimal | null;
  readonly currency: string;
  /** Null when the row only has a price in its own currency. */
  readonly money: Money | null;
  /** The file's rate for a price in foreign currency. */
  readonly rate: Decimal | null;
  readonly fees: Decimal;
  readonly accrued: Decimal | null;
  /** The tax column, with the file's sign. */
  readonly tax: Decimal | null;
}

/** Accrued interest within a trade's amount: below a cent it is the rounding of the amount. */
const CENT = dec("0.01");

/**
 * With unit prices, the amount of a trade is `quantity × price` plus accrued interest: the money is
 * cut to the value, and the rest is returned as accrued interest.
 */
function splitAccrued(
  money: Money,
  quantity: Decimal,
  price: Decimal,
): { money: Money; accrued: Decimal | null } {
  const value = quantity.times(price).toDecimalPlaces(2);
  const rest = money.value.abs().minus(value);
  if (rest.abs().lessThan(CENT)) return { money, accrued: null };
  if (rest.isNegative()) throw new RowProblem("bad_number", str(money.value));
  const signed = money.value.isNegative() ? value.negated() : value;
  return {
    money: {
      currency: money.currency,
      value: signed,
      eur: money.eur === null ? null : money.eur.times(signed).div(money.value),
    },
    accrued: rest,
  };
}

function readTrade(r: ReadRow, m: ImportMapping): TradeRow {
  need(r.security, "security_missing");
  const price = r.number("price");
  const money = r.money();
  // A price in dollars next to an amount in euro only: the trade is in dollars.
  const foreign = price !== null && r.currency !== "EUR" && money?.currency !== r.currency;
  const rawQuantity = r.number("quantity")?.abs() ?? ZERO;
  // Directa gives no quantity for a redemption: the nominal is what was paid back at 100.
  const quantity =
    rawQuantity.isZero() && r.kind === "redemption" && money ? money.value.abs() : rawQuantity;
  if (quantity.isZero()) throw new RowProblem("quantity_missing");
  if (price === null && money === null) throw new RowProblem("amount_missing");
  if (price?.isNegative()) throw new RowProblem("bad_number", str(price));
  if (m.signed && money && !money.value.isZero()) {
    // A reversal would otherwise be read as a second trade.
    if (money.value.isNegative() !== (r.kind === "buy")) {
      throw new RowProblem("amount_sign", str(money.value));
    }
  }
  const split =
    m.unitPrices && price !== null && money !== null && !foreign && money.currency === r.currency
      ? splitAccrued(money, quantity, price)
      : null;
  return {
    r,
    quantity,
    price: r.kind === "redemption" ? null : price,
    currency: foreign ? r.currency : (money?.currency ?? "EUR"),
    money: foreign ? null : (split?.money ?? money),
    rate: foreign ? r.number("fxRate") : null,
    fees: r.number("fees")?.abs() ?? ZERO,
    accrued: r.number("accrued")?.abs() ?? split?.accrued ?? null,
    tax: r.number("tax"),
  };
}

function ratio(a: Decimal | null, b: Decimal | null): DecimalString | null {
  return a === null || b === null || b.isZero() ? null : cut(a.div(b).abs());
}

/** Sums of the fills of one trade. */
function mergeTrade(rows: readonly TradeRow[], unitPrices: boolean): Omit<ImportDraft, "key"> {
  const first = rows[0] as TradeRow;
  const currency = first.currency;
  const quantity = rows.reduce((a, t) => a.plus(t.quantity), ZERO);
  const add = (f: (t: TradeRow) => Decimal | null | undefined): Decimal | null =>
    rows.reduce<Decimal | null>((a, t) => {
      const v = f(t);
      return a === null || v === null || v === undefined ? null : a.plus(v.abs());
    }, ZERO);
  const value = add((t) => t.money?.value);
  const eur = add((t) => t.money?.eur);
  const priced = rows.every((t) => t.price !== null);
  const price = priced
    ? rows.reduce((a, t) => a.plus(t.quantity.times(t.price as Decimal)), ZERO).div(quantity)
    : null;
  const paid = (t: TradeRow) => t.quantity.times(t.price ?? ZERO);
  const rated = rows.every((t) => t.rate?.greaterThan(0))
    ? ratio(
        rows.reduce((a, t) => a.plus(paid(t)), ZERO),
        rows.reduce((a, t) => a.plus(paid(t).div(t.rate as Decimal)), ZERO),
      )
    : null;
  const withAccrued = rows.filter((t) => t.accrued !== null && !t.accrued.isZero());
  return {
    lines: rows.map((t) => t.r.row.line),
    kind: first.r.kind as "buy" | "sell" | "redemption",
    date: first.r.date,
    security: first.r.security?.key ?? null,
    currency,
    fxRate: currency === "EUR" ? "1" : (ratio(value, eur) ?? rated),
    quantity: str(quantity),
    price: price === null ? null : cut(price),
    unitPrice: price !== null && unitPrices,
    amount: value === null ? null : str(value),
    fees: str(rows.reduce((a, t) => a.plus(t.fees), ZERO)),
    accrued:
      withAccrued.length === 0
        ? null
        : str(withAccrued.reduce((a, t) => a.plus(t.accrued as Decimal), ZERO)),
    taxWithheld: "0",
    taxKind: null,
    taxAmount: null,
  };
}

const TAX_KIND: Partial<Record<ImportKind, TaxKind>> = {
  income_tax: "withholding",
  withholding: "withholding",
  gain_tax: "capital_gain",
  stamp_duty: "stamp_duty",
  other_tax: "other",
};

const PART_OF_ORDER: readonly ImportKind[] = ["buy", "sell", "redemption", "fee", "accrued"];

interface Entry {
  draft: Omit<ImportDraft, "key">;
  /** What the key is built from, without the ordinal of identical rows. */
  base: string;
  hasOrder: boolean;
}

/** The trade of an order a fee belongs to: that of its day, else the last one before, else the first. */
function tradeOf(entries: readonly Entry[], date: string): Entry | undefined {
  const byDate = [...entries].sort((a, b) => (a.draft.date < b.draft.date ? -1 : 1));
  return (
    byDate.find((e) => e.draft.date === date) ??
    byDate.filter((e) => e.draft.date < date).at(-1) ??
    byDate[0]
  );
}

export function importMovements(table: CsvTable, m: ImportMapping): ImportResult {
  const read = reader(table, m);
  const issues: ImportIssue[] = [];
  const ignored = new Map<string, { label: string; count: number }>();
  const securities = new Map<string, ImportSecurity>();
  const labelColumn = table.columns.indexOf(m.columns.type ?? "");
  const orderColumn = table.columns.indexOf(m.columns.order ?? "");
  /** Orders with a row that could not be read: half of one must not be imported. */
  const broken = new Set<string>();
  const problem = (row: CsvRow, error: unknown) => {
    if (!(error instanceof RowProblem)) throw error;
    const key = labelKey(row.cells[labelColumn] ?? "");
    const kind = Object.hasOwn(m.kinds, key) ? m.kinds[key] : undefined;
    const order = row.cells[orderColumn] ?? "";
    if (order && (kind === undefined || PART_OF_ORDER.includes(kind))) broken.add(order);
    const label = row.cells[labelColumn] ?? "";
    issues.push({ line: row.line, code: error.code, label, text: error.text });
  };

  const kept = keptRow(table, m.onlyWith);
  const leaveOut = (label: string) => {
    const known = ignored.get(labelKey(label));
    if (known) known.count++;
    else ignored.set(labelKey(label), { label, count: 1 });
  };
  const rows: ReadRow[] = [];
  for (const row of table.rows) {
    if (!kept(row)) {
      leaveOut(row.cells[labelColumn] ?? "");
      continue;
    }
    try {
      const r = read(row);
      if (r.kind === "ignore") {
        leaveOut(r.label);
        continue;
      }
      rows.push(r);
    } catch (error) {
      problem(row, error);
    }
  }
  // Brokers list the newest first: put the rows in the order things happened.
  if (rows.length > 1 && (rows[0] as ReadRow).date > (rows.at(-1) as ReadRow).date) rows.reverse();

  const entries: Entry[] = [];
  const trades = new Map<string, TradeRow[]>();
  const orderOf = (r: ReadRow, kind: string) =>
    [r.order, kind, r.date, r.security?.key ?? ""].join("|");
  const attached: ReadRow[] = [];
  const incomes: { r: ReadRow; money: Money; entry: Entry }[] = [];
  const incomeTaxes: ReadRow[] = [];
  /** Taxes in the tax column of a trade row, each a movement of its own. */
  const tradeTaxes: { entry: Entry; r: ReadRow }[] = [];

  const see = (r: ReadRow) => {
    if (r.security && !securities.has(r.security.key)) securities.set(r.security.key, r.security);
  };
  const addTax = (r: ReadRow) => {
    const money = r.money();
    const eur = need(money?.eur ?? null, "amount_missing");
    if (eur.isZero()) throw new RowProblem("amount_missing");
    const amount = str(m.signed ? eur.negated() : eur.abs());
    see(r);
    const taxKind = TAX_KIND[r.kind] as TaxKind;
    entries.push({
      draft: {
        lines: [r.row.line],
        kind: "tax",
        date: r.date,
        security: r.security?.key ?? null,
        currency: "EUR",
        fxRate: "1",
        quantity: null,
        price: null,
        unitPrice: false,
        amount: null,
        fees: "0",
        accrued: null,
        taxWithheld: "0",
        taxKind,
        taxAmount: amount,
      },
      base: ["tax", taxKind, r.date, r.security?.key ?? "", amount].join("|"),
      hasOrder: false,
    });
  };

  /**
   * The tax of a trade: on the accrued interest of a bond, else on the gain of a sale, else on the
   * purchase (a transaction tax).
   */
  const tradeTax = (t: TradeRow) => {
    if (t.tax === null || t.tax.isZero()) return;
    const r = t.r;
    const taxKind: TaxKind =
      t.accrued !== null && !t.accrued.isZero()
        ? "withholding"
        : r.kind === "buy"
          ? "other"
          : "capital_gain";
    const amount = str(m.signed ? t.tax.negated() : t.tax.abs());
    tradeTaxes.push({
      r,
      entry: {
        draft: {
          lines: [r.row.line],
          kind: "tax",
          date: r.date,
          security: r.security?.key ?? null,
          currency: "EUR",
          fxRate: "1",
          quantity: null,
          price: null,
          unitPrice: false,
          amount: null,
          fees: "0",
          accrued: null,
          taxWithheld: "0",
          taxKind,
          taxAmount: amount,
        },
        base: ["tax", taxKind, r.date, r.security?.key ?? "", amount].join("|"),
        hasOrder: false,
      },
    });
  };

  for (const r of rows) {
    try {
      switch (r.kind) {
        case "buy":
        case "sell":
        case "redemption": {
          const t = readTrade(r, m);
          tradeTax(t);
          see(r);
          const key = r.order ? orderOf(r, r.kind) : `line ${r.row.line}`;
          const fills = trades.get(key);
          if (fills && fills[0]?.currency === t.currency) fills.push(t);
          else trades.set(fills ? `${key}|${r.row.line}` : key, [t]);
          break;
        }
        case "fee":
        case "accrued":
          attached.push(r);
          break;
        case "income": {
          need(r.security, "security_missing");
          const money = need(r.money(), "amount_missing");
          if (money.value.isZero()) throw new RowProblem("amount_missing");
          if (m.signed && money.value.isNegative()) {
            throw new RowProblem("amount_sign", str(money.value));
          }
          see(r);
          const gross = money.value.abs();
          const entry: Entry = {
            draft: {
              lines: [r.row.line],
              kind: "income",
              date: r.date,
              security: r.security?.key ?? null,
              currency: money.currency,
              fxRate: money.currency === "EUR" ? "1" : ratio(money.value, money.eur),
              quantity: null,
              price: null,
              unitPrice: false,
              amount: str(gross),
              fees: "0",
              accrued: null,
              taxWithheld: str(r.number("tax")?.abs() ?? ZERO),
              taxKind: null,
              taxAmount: null,
            },
            base: ["income", r.date, r.security?.key, money.currency, str(gross)].join("|"),
            hasOrder: false,
          };
          entries.push(entry);
          incomes.push({ r, money, entry });
          break;
        }
        case "income_tax":
          incomeTaxes.push(r);
          break;
        default:
          addTax(r);
      }
    } catch (error) {
      problem(r.row, error);
    }
  }

  // Trades first become drafts, then take the fee and accrued rows of their order.
  const byOrder = new Map<string, Entry[]>();
  const ordersOf = new Map<Entry, { row: CsvRow; order: string }>();
  for (const fills of trades.values()) {
    const draft = mergeTrade(fills, m.unitPrices === true);
    const r = (fills[0] as TradeRow).r;
    const base = r.order
      ? ["order", orderOf(r, r.kind)].join("|")
      : [r.kind, r.date, r.security?.key, draft.quantity, draft.price, draft.amount].join("|");
    const entry: Entry = { draft, base, hasOrder: r.order !== "" };
    entries.push(entry);
    if (r.order) {
      const key = [r.order, r.security?.key ?? ""].join("|");
      byOrder.set(key, [...(byOrder.get(key) ?? []), entry]);
      ordersOf.set(entry, { row: r.row, order: r.order });
    }
  }
  for (const { entry, r } of tradeTaxes) {
    entries.push(entry);
    if (r.order) ordersOf.set(entry, { row: r.row, order: r.order });
  }
  for (const r of attached) {
    try {
      const entry = tradeOf(
        r.order ? (byOrder.get([r.order, r.security?.key ?? ""].join("|")) ?? []) : [],
        r.date,
      );
      if (!entry) throw new RowProblem("order_not_found", r.order);
      const money = need(r.money(), "amount_missing");
      const d = entry.draft;
      if (r.kind === "fee") {
        // Money out (negative in a signed file) is a fee, money in gives some back.
        const eur = need(money.eur, "amount_missing");
        const fee = m.signed ? eur.negated() : eur.abs();
        entry.draft = {
          ...d,
          lines: [...d.lines, r.row.line],
          fees: str(dec(d.fees).plus(fee)),
        };
      } else {
        if (money.currency !== d.currency) throw new RowProblem("currency_unknown", money.currency);
        entry.draft = {
          ...d,
          lines: [...d.lines, r.row.line],
          accrued: str(dec(d.accrued ?? "0").plus(money.value.abs())),
        };
      }
    } catch (error) {
      problem(r.row, error);
    }
  }

  // A withholding belongs to the receipt of its security and date; the n-th to the n-th.
  const used = new Map<string, number>();
  for (const r of incomeTaxes) {
    try {
      const money = need(r.money(), "amount_missing");
      const same = incomes.filter(
        (i) =>
          i.r.date === r.date &&
          i.r.security?.key === r.security?.key &&
          i.money.currency === money.currency,
      );
      const key = `${r.date}|${r.security?.key ?? ""}|${money.currency}`;
      const n = used.get(key) ?? 0;
      const target = same[Math.min(n, same.length - 1)];
      if (!target) {
        addTax(r);
        continue;
      }
      used.set(key, n + 1);
      const withheld = m.signed ? money.value.negated() : money.value.abs();
      const d = target.entry.draft;
      target.entry.draft = {
        ...d,
        lines: [...d.lines, r.row.line],
        taxWithheld: str(dec(d.taxWithheld).plus(withheld)),
      };
    } catch (error) {
      problem(r.row, error);
    }
  }

  // Checked last: the fee of an order can fail too.
  const told = new Set<number>();
  const whole = entries.filter((e) => {
    const o = ordersOf.get(e);
    if (!o || !broken.has(o.order)) return true;
    // A trade and the tax of its row are one row of the file: told once.
    if (!told.has(o.row.line)) problem(o.row, new RowProblem("order_incomplete", o.order));
    told.add(o.row.line);
    return false;
  });

  const counts = new Map<string, number>();
  const position = new Map(rows.map((r, i) => [r.row.line, i]));
  const drafts = whole
    .sort(
      (a, b) =>
        (a.draft.date < b.draft.date ? -1 : a.draft.date > b.draft.date ? 1 : 0) ||
        (position.get(a.draft.lines[0] as number) ?? 0) -
          (position.get(b.draft.lines[0] as number) ?? 0),
    )
    .map((e): ImportDraft => {
      const n = (counts.get(e.base) ?? 0) + 1;
      counts.set(e.base, n);
      return { key: n === 1 ? e.base : `${e.base}#${n}`, ...e.draft };
    });
  return {
    drafts,
    issues: issues.sort((a, b) => a.line - b.line),
    securities: [...securities.values()],
    ignored: [...ignored.values()].sort((a, b) => b.count - a.count),
  };
}

/** The unit price of a trade once the type of its security is known; null when there is none. */
export function draftPrice(draft: ImportDraft, type: AssetType): DecimalString | null {
  if (draft.kind === "redemption") return "100";
  if (draft.price !== null) {
    return draft.unitPrice ? cut(dec(draft.price).div(priceFactor(type))) : draft.price;
  }
  if (draft.amount === null || draft.quantity === null) return null;
  return cut(dec(draft.amount).div(dec(draft.quantity)).div(priceFactor(type)));
}

export interface DuplicateCandidate {
  readonly id: number;
  readonly key: string | null;
  readonly kind: ImportDraft["kind"];
  readonly date: string;
  readonly quantity: DecimalString | null;
  readonly price: DecimalString | null;
  /** Income: net. Tax: amount. EUR. */
  readonly netEur: DecimalString | null;
  readonly taxKind: TaxKind | null;
}

export interface DraftForDuplicate extends Omit<DuplicateCandidate, "id" | "key"> {
  readonly key: string;
}

const DAY = 86_400_000;
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY;

/** The order reference inside an import key; null for keys made of the row's contents. */
export function orderReference(key: string | null): string | null {
  return key?.startsWith("order|") ? (key.split("|")[1] ?? null) : null;
}

/** Whether an existing movement looks like the drafted one (same security already checked). */
function alike(d: DraftForDuplicate, e: DuplicateCandidate): boolean {
  if (d.kind !== e.kind) return false;
  // Two order references tell by themselves whether it is the same order.
  const [a, b] = [orderReference(d.key), orderReference(e.key)];
  if (a !== null && b !== null) return a === b;
  const days = daysApart(d.date, e.date);
  if (d.kind === "income" || d.kind === "tax") {
    if (d.netEur === null || e.netEur === null || d.taxKind !== e.taxKind) return false;
    return days <= 20 && round(d.netEur, 2) === round(e.netEur, 2);
  }
  if (d.quantity === null || e.quantity === null) return false;
  if (!dec(d.quantity).equals(dec(e.quantity))) return false;
  if (d.kind === "redemption") return days <= 15;
  if (d.price === null || e.price === null) return false;
  const gap = dec(d.price).minus(dec(e.price)).abs();
  return days <= 5 && gap.lessThanOrEqualTo(dec(e.price).times(dec("0.005")));
}

/**
 * The existing movement each draft of one security repeats, if any. Each existing movement excuses
 * one draft; the nearest dates are paired first.
 */
export function likelyDuplicates(
  drafts: readonly DraftForDuplicate[],
  existing: readonly DuplicateCandidate[],
): Map<string, number> {
  const pairs = drafts
    .flatMap((d) =>
      existing
        .filter((e) => alike(d, e))
        .map((e) => ({ key: d.key, id: e.id, days: daysApart(d.date, e.date) })),
    )
    .sort((a, b) => a.days - b.days);
  const out = new Map<string, number>();
  const taken = new Set<number>();
  for (const p of pairs) {
    if (out.has(p.key) || taken.has(p.id)) continue;
    out.set(p.key, p.id);
    taken.add(p.id);
  }
  return out;
}

/** Where a Directa ticker is listed: "M." MOT, "X." Xetra, "." USA, "1" Milan global market. */
export function directaTicker(ticker: string): {
  market: "mot" | "xetra" | "us" | "milan";
  symbol: string;
} {
  if (ticker.startsWith("M.")) return { market: "mot", symbol: ticker.slice(2) };
  if (ticker.startsWith("X.")) return { market: "xetra", symbol: ticker.slice(2) };
  if (ticker.startsWith(".")) return { market: "us", symbol: ticker.slice(1) };
  return { market: "milan", symbol: ticker };
}

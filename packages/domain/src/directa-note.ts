/** Directa's order notes ("Nota Informativa per l'ordine"), read from the text of their PDF (domain.md "Directa order notes"). */

import type { Decimal } from "decimal.js";
import { parseFileDate, parseFileNumber } from "./csv.ts";
import { dec, toDecimalString } from "./decimal.ts";

export type NoteProblemCode =
  | "not_a_note"
  | "not_executed"
  | "unsupported"
  | "unknown_line"
  | "does_not_add_up";

export class NoteProblem extends Error {
  readonly code: NoteProblemCode;
  readonly text: string;
  constructor(code: NoteProblemCode, text = "") {
    super(code);
    this.code = code;
    this.text = text;
  }
}

export interface DirectaNote {
  readonly order: string;
  readonly side: "buy" | "sell";
  /** YYYY-MM-DD, of the execution. */
  readonly date: string;
  readonly valueDate: string;
  readonly isin: string;
  readonly name: string;
  readonly quantity: Decimal;
  /** EUR, all positive. */
  readonly amount: Decimal;
  readonly fees: Decimal;
  readonly tax: Decimal;
}

const ZERO = dec("0");

function number(text: string): Decimal {
  const n = parseFileNumber(text, ",");
  if (n === null) throw new NoteProblem("unknown_line", text);
  return dec(n);
}

function date(text: string): string {
  const d = parseFileDate(text, "dmy");
  if (d === null) throw new NoteProblem("unknown_line", text);
  return d;
}

const STAMP = /^(\d{1,2}\.\d{1,2}\.\d{4}) \d{1,2}:\d{2}:\d{2} (.+)$/;

/**
 * One note. Anything in the table of amounts that is not known is refused, and the total must
 * follow from the other lines to the cent: a wrong movement is worse than none.
 */
export function readDirectaNote(text: string): DirectaNote {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l !== "");
  const orders = lines.filter((l) => /^Nota Informativa per l'ordine /i.test(l));
  const order = /ordine (\w+)$/i.exec(orders[0] ?? "")?.[1];
  if (!order) throw new NoteProblem("not_a_note");
  if (orders.length > 1) throw new NoteProblem("unsupported", orders[1]);

  const find = (pattern: RegExp) => {
    for (const l of lines) {
      const m = pattern.exec(l);
      if (m) return m;
    }
    throw new NoteProblem("not_a_note");
  };
  const what = find(
    /^per (?:l'acquisto|la vendita) di: ([\d.,]+) (.+) ISIN ([A-Z]{2}[A-Z0-9]{9}\d)$/i,
  );
  const operation = find(/^Tipo di Operazione: (\S+)/i)[1]?.toLowerCase();
  if (operation !== "acquisto" && operation !== "vendita") {
    throw new NoteProblem("unsupported", operation);
  }
  const side = operation === "acquisto" ? "buy" : "sell";
  const quantity = number(find(/^eseguito per: (\S+)$/i)[1] as string);
  if (quantity.isZero()) throw new NoteProblem("not_executed");

  const header = lines.findIndex((l) => /^Quantita['’]? /i.test(l));
  if (header < 0) throw new NoteProblem("not_a_note");
  // Another currency would put other columns here.
  if (!/^Quantita['’]? Euro Prezzo Valuta$/i.test(lines[header] as string)) {
    throw new NoteProblem("unsupported", lines[header]);
  }

  const fills: { date: string; valueDate: string; quantity: Decimal }[] = [];
  let gross: { amount: Decimal; price: Decimal } | null = null;
  let fees: Decimal = ZERO;
  let tax: Decimal = ZERO;
  let total: Decimal | null = null;
  for (const line of lines.slice(header + 1)) {
    const stamp = STAMP.exec(line);
    if (stamp) {
      const fill = /^Eseguito (\S+) (\S+) (\S+) (\S+)$/i.exec(stamp[2] as string);
      if (fill) {
        fills.push({
          date: date(stamp[1] as string),
          valueDate: date(fill[4] as string),
          quantity: number(fill[1] as string),
        });
      } else if (/^Eseguito/i.test(stamp[2] as string)) {
        throw new NoteProblem("unknown_line", line);
      }
      // Other events of the order (placed, changed, cancelled) move no money.
      continue;
    }
    const value = /^(Controvalore|Commissioni|Ritenuta) ?: ?(.*)$/i.exec(line);
    if (value) {
      const label = (value[1] as string).toLowerCase();
      const cells = (value[2] as string).split(" ").filter((c) => c !== "");
      if (label === "controvalore") {
        if (cells.length !== 2 || gross) throw new NoteProblem("unknown_line", line);
        gross = { amount: number(cells[0] as string), price: number(cells[1] as string) };
      } else {
        if (cells.length > 1) throw new NoteProblem("unknown_line", line);
        const n = cells[0] ? number(cells[0]).abs() : ZERO;
        if (label === "commissioni") fees = fees.plus(n);
        else tax = tax.plus(n);
      }
      continue;
    }
    const sum = /^Totale a Vs\. ?(\w+) (\S+)$/i.exec(line);
    if (sum) {
      if ((sum[1] as string).toLowerCase() !== (side === "buy" ? "debito" : "credito")) {
        throw new NoteProblem("unsupported", line);
      }
      total = number(sum[2] as string);
      break;
    }
    throw new NoteProblem("unknown_line", line);
  }
  const first = fills[0];
  if (!first || !gross || total === null) throw new NoteProblem("not_a_note");
  // One movement has one date.
  if (fills.some((f) => f.date !== first.date)) throw new NoteProblem("unsupported", order);
  // On a purchase it would be the tax on accrued interest or the discount of a bond.
  if (side === "buy" && !tax.isZero()) throw new NoteProblem("unsupported", "Ritenuta");
  const filled = fills.reduce((a, f) => a.plus(f.quantity), ZERO);
  const expected = side === "buy" ? gross.amount.plus(fees) : gross.amount.minus(fees).minus(tax);
  if (!filled.equals(quantity) || !expected.equals(total)) throw new NoteProblem("does_not_add_up");
  // The price has four decimals. A bond's is per 100 of nominal and does not pass.
  const gap = gross.price.times(quantity).minus(gross.amount).abs();
  if (gap.greaterThan(quantity.times("0.0001").plus("0.01"))) {
    throw new NoteProblem("unsupported", what[2]);
  }
  return {
    order,
    side,
    date: first.date,
    valueDate: first.valueDate,
    isin: (what[3] as string).toUpperCase(),
    name: what[2] as string,
    quantity,
    amount: gross.amount,
    fees,
    tax,
  };
}

const HEADER = [
  "Data operazione",
  "Data valuta",
  "Tipo operazione",
  "Ticker",
  "Isin",
  "Protocollo",
  "Descrizione",
  "Quantità",
  "Importo euro",
  "Importo Divisa",
  "Divisa",
  "Riferimento ordine",
];

/**
 * The notes as rows of Directa's own export, so that the import keys are the same and an order
 * taken from its note is recognised in a later export. A note given twice counts once.
 */
export function directaNotesCsv(notes: readonly DirectaNote[]): string {
  const day = (iso: string) => iso.split("-").reverse().join("-");
  const num = (d: Decimal) => toDecimalString(d).replace(".", ",");
  const rows = [HEADER];
  for (const n of new Map(notes.map((x) => [x.order, x])).values()) {
    const row = (label: string, quantity: Decimal, amount: Decimal) =>
      rows.push([
        day(n.date),
        day(n.valueDate),
        label,
        "",
        n.isin,
        "",
        `"${n.name.replaceAll('"', '""')}"`,
        num(quantity),
        num(amount),
        "0",
        "EUR",
        n.order,
      ]);
    if (n.side === "buy") row("Acquisto", n.quantity, n.amount.negated());
    else row("Vendita", n.quantity, n.amount);
    if (!n.fees.isZero()) row("Commissioni", ZERO, n.fees.negated());
    if (!n.tax.isZero()) row("Rit. etf", ZERO, n.tax.negated());
  }
  return `${rows.map((r) => r.join(";")).join("\r\n")}\r\n`;
}

/** The built-in Directa mapping, and a first mapping guessed from any file's header. */

import { type CsvTable, guessDateOrder, guessDecimalMark, parseFileNumber } from "./csv.ts";
import {
  IMPORT_FIELDS,
  type ImportField,
  type ImportKind,
  type ImportMapping,
  importLabels,
  labelKey,
} from "./import.ts";

const DIRECTA_KINDS: Record<string, ImportKind> = {
  acquisto: "buy",
  vendita: "sell",
  "rimborso obbl. a scadenza": "redemption",
  commissioni: "fee",
  "ratei pass.obb.": "accrued",
  "ratei att.obb.": "accrued",
  "rit.ratei pass.obb.": "withholding",
  "rit.ratei att.obb.": "withholding",
  "addeb.rit.interessi bot": "withholding",
  "provento etf": "income",
  "rit.provento etf": "income_tax",
  "cedola obb.": "income",
  "rit.cedola obb.": "income_tax",
  "incasso dividendi": "income",
  "incasso dividendi esteri": "income",
  "ritenuta dividendi": "income_tax",
  "ritenuta dividendi esteri": "income_tax",
  "rit. etf": "gain_tax",
  "ritenuta su plusvalenza": "gain_tax",
  "bollo portafoglio titoli": "stamp_duty",
  "tobin tax italia": "other_tax",
  "conferimento con bonifico": "ignore",
  "prelievo bonifico": "ignore",
};

export const DIRECTA: ImportMapping = {
  columns: {
    date: "Data operazione",
    type: "Tipo operazione",
    ticker: "Ticker",
    isin: "Isin",
    name: "Descrizione",
    quantity: "Quantità",
    amount: "Importo euro",
    amountCurrency: "Importo Divisa",
    currency: "Divisa",
    order: "Riferimento ordine",
  },
  kinds: DIRECTA_KINDS,
  dateOrder: "dmy",
  decimalMark: ",",
  signed: true,
  tickers: "directa",
};

/**
 * Trade Republic's export, one row per transaction: only the rows of a security (asset class not
 * empty) are read; card payments, transfers, interest and the taxes on cash are left out.
 */
const TRADE_REPUBLIC_KINDS: Record<string, ImportKind> = {
  buy: "buy",
  sell: "sell",
  dividend: "income",
  // A cash bonus paid into the account; the purchase it pays for has its own row.
  benefits_saveback: "ignore",
};

export const TRADE_REPUBLIC: ImportMapping = {
  columns: {
    date: "date",
    type: "type",
    isin: "symbol",
    name: "name",
    quantity: "shares",
    price: "price",
    amount: "amount",
    currency: "currency",
    fees: "fee",
    tax: "tax",
    order: "transaction_id",
  },
  kinds: TRADE_REPUBLIC_KINDS,
  dateOrder: "ymd",
  decimalMark: ".",
  signed: true,
  tickers: "plain",
  onlyWith: "asset_class",
  unitPrices: true,
};

/** A preset fits a file that has all of its columns. */
export function mappingFits(table: CsvTable, m: ImportMapping): boolean {
  const names = [...Object.values(m.columns), ...(m.onlyWith === undefined ? [] : [m.onlyWith])];
  return names.length > 0 && names.every((c) => table.columns.includes(c));
}

/** Longer headers and labels are not ones. */
const MAX_NAME = 200;

/** Words found in headers, most specific first; a column is used once. */
const HEADERS: [ImportField, RegExp][] = [
  ["isin", /isin/],
  ["order", /riferimento|ordine|order|reference/],
  ["fxRate", /cambio|fx|exchange rate/],
  ["amountCurrency", /importo.*(divisa|valuta)|amount.*currency/],
  ["date", /data.*(operazione|esecuzione|contabile)|trade date|^data|date/],
  ["type", /tipo|operazione|causale|type|transaction|segno/],
  ["fees", /commission|spese|fee/],
  ["accrued", /rate[oi]|accrued/],
  ["tax", /ritenut|tass|impost|tax/],
  ["currency", /^(?!data).*(divisa|valuta|currency)/],
  ["quantity", /quantit|nominale|pezzi|quantity|shares|units/],
  ["price", /prezzo|price/],
  ["amount", /importo|controvalore|amount|total|value/],
  ["ticker", /ticker|simbolo|symbol/],
  ["name", /descrizione|titolo|strumento|nome|name|description|security/],
];

const LABELS: [ImportKind, RegExp][] = [
  [
    "ignore",
    /^(?!.*titoli).*(bonifico|versamento|prelievo|deposit|withdraw|giroconto|conferimento)/,
  ],
  ["income_tax", /rit.*(provent|cedol|dividend|coupon)|withholding/],
  ["gain_tax", /plusval|capital gain/],
  ["stamp_duty", /bollo|stamp/],
  ["fee", /commission|^fee/],
  ["withholding", /rit.*rate[oi]|rit.*interess/],
  ["accrued", /rate[oi]|accrued/],
  ["redemption", /rimborso|redemption|maturity/],
  ["income", /cedol|dividend|provent|coupon|distribu/],
  ["buy", /acquist|^buy|sottoscri|^a$|^c$|purchase/],
  ["sell", /vendit|^sell|^sale|^v$/],
  ["other_tax", /tobin|tax|impost/],
];

/** A proposal for the user to check; kinds it cannot tell are left out. */
export function guessMapping(table: CsvTable): ImportMapping {
  const columns: Partial<Record<ImportField, string>> = {};
  const taken = new Set<string>();
  for (const [field, pattern] of HEADERS) {
    const hit = table.columns.find(
      (c) => !taken.has(c) && c.length <= MAX_NAME && pattern.test(c.toLowerCase()),
    );
    if (!hit) continue;
    columns[field] = hit;
    taken.add(hit);
  }
  // Next to a currency column an amount is in that currency, unless it says euro.
  if (columns.currency && columns.amount && !columns.amountCurrency) {
    if (!/eur|€/i.test(columns.amount)) {
      columns.amountCurrency = columns.amount;
      delete columns.amount;
    }
  }
  const cells = (f: ImportField) => {
    const i = table.columns.indexOf(columns[f] ?? "");
    return i < 0 ? [] : table.rows.map((r) => r.cells[i] ?? "");
  };
  const numeric = IMPORT_FIELDS.filter((f) =>
    ["quantity", "price", "amount", "amountCurrency", "fees", "fxRate"].includes(f),
  ).flatMap(cells);
  const decimalMark = guessDecimalMark(numeric);
  const kinds: Record<string, ImportKind> = {};
  for (const { label } of importLabels(table, columns.type ?? "")) {
    const key = labelKey(label);
    if (key.length > MAX_NAME) continue;
    const hit = LABELS.find(([, pattern]) => pattern.test(key));
    if (hit) kinds[key] = hit[0];
  }
  const amounts = columns.amount ? cells("amount") : cells("amountCurrency");
  return {
    columns,
    kinds,
    dateOrder: guessDateOrder(cells("date")),
    decimalMark,
    signed: amounts.some((c) => parseFileNumber(c, decimalMark)?.startsWith("-") ?? false),
    tickers: "plain",
  };
}

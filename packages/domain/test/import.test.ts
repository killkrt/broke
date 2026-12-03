import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  type AssetType,
  type CsvTable,
  DIRECTA,
  dec,
  directaTicker,
  draftPrice,
  guessMapping,
  type ImportDraft,
  type ImportMapping,
  importLabels,
  importMovements,
  likelyDuplicates,
  mappingFits,
  parseFileDate,
  parseFileNumber,
  priceFactor,
  readCsv,
  TRADE_REPUBLIC,
} from "../src/index.ts";

// Invented data in the layout of a real Directa export: every row type it uses.
const DIRECTA_FILE = readFileSync(
  path.resolve(import.meta.dirname, "fixtures", "directa.csv"),
  "utf8",
);

const table = (text: string): CsvTable => {
  const t = readCsv(text);
  if (!t) throw new Error("not a table");
  return t;
};

const find = (drafts: readonly ImportDraft[], security: string | null, kind: string) =>
  drafts.filter((d) => d.security === security && d.kind === kind);

describe("reading the file", () => {
  it("finds the header after Directa's preamble", () => {
    const t = table(DIRECTA_FILE);
    expect(t.delimiter).toBe(";");
    expect(t.headerLine).toBe(10);
    expect(t.columns).toHaveLength(12);
    expect(t.rows).toHaveLength(41);
    expect(mappingFits(t, DIRECTA)).toBe(true);
  });

  it("handles quotes, other separators, empty and repeated headers", () => {
    const t = table('Data,Titolo,,Titolo\n2026-01-02,"Rossi, ""B""",x,y\n');
    expect(t.columns).toEqual(["Data", "Titolo", "#3", "Titolo (2)"]);
    expect(t.rows[0]?.cells).toEqual(["2026-01-02", 'Rossi, "B"', "x", "y"]);
    expect(readCsv("solo testo")).toBeNull();
    expect(readCsv("")).toBeNull();
  });

  it("reads a quote never closed as a character, without losing the rows after it", () => {
    const t = table('Data;Titolo;Q\n01-02-2026;"W corp;10\n02-02-2026;X;11\n03-02-2026;Y;12\n');
    expect(t.rows.map((r) => r.cells)).toEqual([
      ["01-02-2026", '"W corp', "10"],
      ["02-02-2026", "X", "11"],
      ["03-02-2026", "Y", "12"],
    ]);
  });

  it("reads a file with very many rows", () => {
    const rows = Array.from({ length: 160_000 }, (_, i) => `01-02-2026;${i}`).join("\n");
    expect(table(`Data;Q\n${rows}`).rows).toHaveLength(160_000);
  });

  it.each([
    ["1.234,56", ",", "1234.56"],
    ["-812,47", ",", "-812.47"],
    ["1 234,5 €", ",", "1234.5"],
    ["1,234.56", ".", "1234.56"],
    ["12-", ",", "-12"],
    ["(5,00)", ",", "-5"],
    ["-0,00", ",", "0"],
    ["0.500", ",", null],
    ["0,125", ".", null],
    ["12.345", ",", "12345"],
    ["1.5", ",", null],
    ["1,5", ".", null],
    ["1.23,4", ",", null],
    ["abc", ",", null],
    ["", ",", null],
    ["--1", ",", null],
  ] as const)("reads the number %s with %s as %s", (text, mark, expected) => {
    expect(parseFileNumber(text, mark)).toBe(expected);
  });

  it.each([
    ["05-08-2024", "dmy", "2024-08-05"],
    ["5/8/24", "dmy", "2024-08-05"],
    ["2024-08-05T10:00:00", "ymd", "2024-08-05"],
    ["20240805", "ymd", "2024-08-05"],
    ["08/05/2024", "mdy", "2024-08-05"],
    ["31-02-2024", "dmy", null],
    ["2024-13-01", "ymd", null],
    ["oggi", "dmy", null],
  ] as const)("reads the date %s as %s: %s", (text, order, expected) => {
    expect(parseFileDate(text, order)).toBe(expected);
  });
});

describe("Directa file", () => {
  const result = importMovements(table(DIRECTA_FILE), DIRECTA);
  const { drafts } = result;

  it("reads every row and leaves out only cash transfers", () => {
    expect(result.issues).toEqual([]);
    expect(result.ignored.map((i) => i.label).sort()).toEqual([
      "Conferimento con bonifico",
      "Prelievo bonifico",
    ]);
    expect(new Set(drafts.map((d) => d.key)).size).toBe(drafts.length);
    const dates = drafts.map((d) => d.date);
    expect(dates).toEqual([...dates].sort());
    const covered = drafts.flatMap((d) => d.lines).length;
    expect(covered).toBe(41 - 2);
  });

  it("joins fills, fees and accrued interest of an order", () => {
    expect(find(drafts, "DE000A1E0HR8", "buy")).toMatchObject([
      { quantity: "18", amount: "1268.1", fees: "0", lines: [27, 26, 25] },
    ]);
    const [btp] = find(drafts, "IT0005367492", "buy");
    expect(btp).toMatchObject({
      quantity: "5000",
      fees: "4",
      accrued: "29.58",
      date: "2024-04-26",
    });
    expect(draftPrice(btp as ImportDraft, "bond")).toBe("99.68");
    const [sale] = find(drafts, "IT0005594483", "sell");
    expect(sale).toMatchObject({ fees: "4", accrued: "18.4" });
    expect(draftPrice(sale as ImportDraft, "bond")).toBe("99.93");
  });

  it("keeps the currency of the trade, with the rate of its two amounts", () => {
    const [apple] = find(drafts, "US0378331005", "buy");
    expect(apple).toMatchObject({
      currency: "USD",
      amount: "1898.7",
      fees: "8.28",
      fxRate: "1.0867723656",
    });
    expect(draftPrice(apple as ImportDraft, "stock")).toBe("189.87");
  });

  it("attaches withholdings to their receipt, the others are taxes", () => {
    expect(find(drafts, "IE00B3RBWM25", "income")).toMatchObject([
      { amount: "5.76", taxWithheld: "1.5", date: "2026-06-05" },
    ]);
    expect(find(drafts, "IT0005367492", "income")).toMatchObject([
      { amount: "43.75", taxWithheld: "5.47" },
    ]);
    expect(find(drafts, "US5949181045", "income")).toMatchObject([
      { amount: "1.42", taxWithheld: "0.37" },
    ]);
    const taxes = drafts
      .filter((d) => d.kind === "tax")
      .map((d) => [d.date, d.taxKind, d.taxAmount, d.security]);
    expect(taxes).toEqual([
      ["2024-04-26", "withholding", "-3.7", "IT0005367492"],
      ["2024-06-19", "withholding", "2.3", "IT0005594483"],
      ["2025-02-19", "other", "0.86", null],
      ["2025-04-14", "capital_gain", "5.44", "IE00BK5BQT80"],
      ["2025-09-17", "withholding", "3.33", "IT0005655037"],
      ["2025-09-18", "capital_gain", "41.27", null],
      ["2026-07-08", "stamp_duty", "9.85", null],
    ]);
  });

  it("reads a redemption's nominal from what was paid back", () => {
    const [bot] = find(drafts, "IT0005655037", "redemption");
    expect(bot).toMatchObject({ quantity: "2000", date: "2026-06-10" });
    expect(draftPrice(bot as ImportDraft, "bond")).toBe("100");
  });

  it("moves exactly the money of the file", () => {
    const type = (key: string | null): AssetType =>
      result.securities.find((s) => s.key === key)?.ticker?.startsWith("M.") ? "bond" : "stock";
    let cash = dec("0");
    for (const d of drafts) {
      const x = dec(d.fxRate ?? "1");
      if (d.kind === "tax") cash = cash.minus(dec(d.taxAmount ?? "0"));
      else if (d.kind === "income") {
        cash = cash.plus(
          dec(d.amount ?? "0")
            .minus(dec(d.taxWithheld))
            .div(x),
        );
      } else {
        const t = type(d.security);
        const gross = dec(d.quantity ?? "0")
          .times(dec(draftPrice(d, t) ?? "0"))
          .times(priceFactor(t))
          .plus(dec(d.accrued ?? "0"))
          .div(x);
        cash = cash.plus(d.kind === "buy" ? gross.negated() : gross).minus(dec(d.fees));
      }
    }
    const t = table(DIRECTA_FILE);
    const amount = t.columns.indexOf("Importo euro");
    const label = t.columns.indexOf("Tipo operazione");
    const rows = t.rows
      .filter((r) => !r.cells[label]?.includes("bonifico"))
      .reduce((a, r) => a.plus(dec(parseFileNumber(r.cells[amount] ?? "", ",") ?? "0")), dec("0"));
    expect(cash.toFixed(4)).toBe(rows.toFixed(4));
  });

  it("gives the same keys to the same rows of a longer file", () => {
    const t = table(DIRECTA_FILE);
    const half = importMovements({ ...t, rows: t.rows.slice(20) }, DIRECTA);
    const all = new Set(drafts.map((d) => d.key));
    // Line 20 cuts between orders: everything in the older half is in the whole file too.
    expect(half.drafts.filter((d) => !all.has(d.key))).toEqual([]);
  });

  it("reads the market from the ticker", () => {
    expect(directaTicker("M.512016")).toEqual({ market: "mot", symbol: "512016" });
    expect(directaTicker("X.XAD5")).toEqual({ market: "xetra", symbol: "XAD5" });
    expect(directaTicker(".AAPL")).toEqual({ market: "us", symbol: "AAPL" });
    expect(directaTicker("1MSFT")).toEqual({ market: "milan", symbol: "1MSFT" });
  });
});

// Invented rows in the layout of Trade Republic's export: cash rows have no asset class.
const TR_HEADER =
  '"datetime","date","account_type","category","type","asset_class","name","symbol","shares","price","amount","fee","tax","currency","original_amount","original_currency","fx_rate","description","transaction_id","counterparty_name","counterparty_iban","payment_reference","mcc_code"';
const trRow = (cells: Record<string, string>) =>
  TR_HEADER.split(",")
    .map((h) => `"${cells[h.replaceAll('"', "")] ?? ""}"`)
    .join(",");
const trFile = (rows: Record<string, string>[]) =>
  `${[TR_HEADER, ...rows.map(trRow)].join("\n")}\n`;
const trade = (
  id: string,
  date: string,
  type: string,
  assetClass: string,
  symbol: string,
  shares: string,
  price: string,
  amount: string,
  fee = "",
  tax = "",
) => ({
  date,
  category: "TRADING",
  type,
  asset_class: assetClass,
  name: `Titolo ${symbol}`,
  symbol,
  shares,
  price,
  amount,
  fee,
  tax,
  currency: "EUR",
  transaction_id: id,
});

describe("Trade Republic file", () => {
  const FILE = trFile([
    {
      date: "2026-01-02",
      category: "CASH",
      type: "TRANSFER_INBOUND",
      amount: "9000.00",
      transaction_id: "c1",
    },
    trade(
      "t1",
      "2026-01-05",
      "BUY",
      "FUND",
      "IE0000000011",
      "10.0000000000",
      "50.120000",
      "-501.20",
      "-1.00",
    ),
    trade("t2", "2026-01-05", "BUY", "FUND", "IE0000000011", "0.0123450000", "50.120000", "-0.62"),
    // A bond: price per unit of nominal, the amount has the accrued interest, a tax credit on it.
    trade(
      "t3",
      "2026-01-07",
      "BUY",
      "BOND",
      "XS0000000017",
      "2000.0000000000",
      "0.985000",
      "-2010.00",
      "-1.00",
      "2.50",
    ),
    {
      date: "2026-01-08",
      category: "CASH",
      type: "CARD_TRANSACTION",
      name: "NEGOZIO",
      amount: "-12.30",
      transaction_id: "c2",
    },
    {
      date: "2026-01-09",
      category: "CASH",
      type: "TAX_OPTIMIZATION",
      amount: "0.000000",
      tax: "-0.40",
      transaction_id: "c3",
    },
    {
      date: "2026-01-10",
      category: "CASH",
      type: "BENEFITS_SAVEBACK",
      asset_class: "FUND",
      name: "Titolo",
      symbol: "IE0000000011",
      amount: "4.50",
      transaction_id: "c4",
    },
    trade(
      "t4",
      "2026-02-02",
      "SELL",
      "FUND",
      "IE0000000011",
      "-10.0000000000",
      "55.000000",
      "550.00",
      "-1.00",
      "-1.27",
    ),
    trade(
      "t5",
      "2026-02-03",
      "SELL",
      "BOND",
      "XS0000000017",
      "-2000.0000000000",
      "0.990000",
      "1995.00",
      "-1.00",
      "-1.10",
    ),
    trade(
      "t6",
      "2026-02-04",
      "BUY",
      "STOCK",
      "FR0000000016",
      "100.0000000000",
      "20.000000",
      "-2000.00",
      "-1.00",
      "-8.00",
    ),
    trade("t7", "2026-02-05", "BUY", "CRYPTO", "BTC", "0.0001000000", "60000.000000", "-6.00"),
  ]);
  const t = table(FILE);
  const result = importMovements(t, TRADE_REPUBLIC);
  const { drafts } = result;

  it("is recognised by its columns", () => {
    expect(mappingFits(t, TRADE_REPUBLIC)).toBe(true);
    expect(mappingFits(t, DIRECTA)).toBe(false);
    expect(mappingFits(table(DIRECTA_FILE), TRADE_REPUBLIC)).toBe(false);
  });

  it("reads only the rows of a security", () => {
    expect(result.issues).toEqual([]);
    expect(result.ignored).toEqual([
      { label: "TRANSFER_INBOUND", count: 1 },
      { label: "CARD_TRANSACTION", count: 1 },
      { label: "TAX_OPTIMIZATION", count: 1 },
      { label: "BENEFITS_SAVEBACK", count: 1 },
    ]);
    expect(importLabels(t, "type", "asset_class").map((l) => l.label)).toEqual([
      "BUY",
      "SELL",
      "BENEFITS_SAVEBACK",
    ]);
    expect(drafts.map((d) => [d.kind, d.date, d.security])).toEqual([
      ["buy", "2026-01-05", "IE0000000011"],
      ["buy", "2026-01-05", "IE0000000011"],
      ["buy", "2026-01-07", "XS0000000017"],
      ["tax", "2026-01-07", "XS0000000017"],
      ["sell", "2026-02-02", "IE0000000011"],
      ["tax", "2026-02-02", "IE0000000011"],
      ["sell", "2026-02-03", "XS0000000017"],
      ["tax", "2026-02-03", "XS0000000017"],
      ["buy", "2026-02-04", "FR0000000016"],
      ["tax", "2026-02-04", "FR0000000016"],
      // A symbol that is not an ISIN is the ticker.
      ["buy", "2026-02-05", "BTC"],
    ]);
  });

  it("keeps each transaction apart, by its id", () => {
    const [a, b] = drafts;
    expect(a).toMatchObject({ key: "order|t1|buy|2026-01-05|IE0000000011", quantity: "10" });
    expect(a).toMatchObject({ price: "50.12", amount: "501.2", fees: "1", accrued: null });
    expect(b).toMatchObject({ quantity: "0.012345", fees: "0", accrued: null });
    expect(draftPrice(a as ImportDraft, "etf")).toBe("50.12");
  });

  it("takes a bond's price per unit and the rest of the amount as accrued interest", () => {
    const [buy] = find(drafts, "XS0000000017", "buy");
    const [sell] = find(drafts, "XS0000000017", "sell");
    expect(buy).toMatchObject({ quantity: "2000", amount: "1970", accrued: "40", fees: "1" });
    expect(sell).toMatchObject({ quantity: "2000", amount: "1980", accrued: "15", fees: "1" });
    expect(draftPrice(buy as ImportDraft, "bond")).toBe("98.5");
    expect(draftPrice(sell as ImportDraft, "bond")).toBe("99");
  });

  it("makes the tax of a trade a tax movement of the right kind", () => {
    const taxes = drafts
      .filter((d) => d.kind === "tax")
      .map((d) => [d.security, d.taxKind, d.taxAmount]);
    expect(taxes).toEqual([
      ["XS0000000017", "withholding", "-2.5"],
      ["IE0000000011", "capital_gain", "1.27"],
      ["XS0000000017", "withholding", "1.1"],
      ["FR0000000016", "other", "8"],
    ]);
  });

  it("refuses an amount below the value", () => {
    const bad = trFile([
      trade("x", "2026-01-05", "BUY", "BOND", "XS0000000017", "1000", "1.0", "-990.00"),
    ]);
    expect(importMovements(table(bad), TRADE_REPUBLIC).issues).toMatchObject([
      { code: "bad_number", text: "-990" },
    ]);
  });

  it("leaves the tax out with its trade when the row cannot be read", () => {
    const bad = trFile([
      trade("x", "2026-01-05", "BUY", "FUND", "IE0000000011", "1", "10", "abc", "", "-1"),
    ]);
    const r = importMovements(table(bad), TRADE_REPUBLIC);
    expect(r.drafts).toEqual([]);
    expect(r.issues).toMatchObject([{ code: "bad_number" }]);
  });
});

describe("rows that cannot be read", () => {
  const HEAD = "Data;Tipo;Isin;Quantità;Importo;Ordine\n";
  const mapping: ImportMapping = {
    columns: {
      date: "Data",
      type: "Tipo",
      isin: "Isin",
      quantity: "Quantità",
      amount: "Importo",
      order: "Ordine",
    },
    kinds: {
      compra: "buy",
      vendi: "sell",
      costi: "fee",
      dividendo: "income",
      ritenuta: "income_tax",
    },
    dateOrder: "dmy",
    decimalMark: ",",
    signed: true,
    tickers: "plain",
  };
  const run = (rows: string, m = mapping) => importMovements(table(HEAD + rows), m);

  it.each([
    ["31-02-2026;Compra;IE00B4L5Y983;1;-10;A", "bad_date"],
    ["01-02-2026;Compra;IE00B4L5Y983;1;-1.0;A", "bad_number"],
    ["01-02-2026;Strano;IE00B4L5Y983;1;-10;A", "unknown_kind"],
    ["01-02-2026;constructor;IE00B4L5Y983;1;-10;A", "unknown_kind"],
    ["01-02-2026;Compra;;1;-10;A", "security_missing"],
    ["01-02-2026;Compra;IE00B4L5Y983;0;-10;A", "quantity_missing"],
    ["01-02-2026;Compra;IE00B4L5Y983;1;;A", "amount_missing"],
    ["01-02-2026;Compra;IE00B4L5Y983;1;10;A", "amount_sign"],
    ["01-02-2026;Dividendo;IE00B4L5Y983;0;-3;", "amount_sign"],
    ["01-02-2026;Costi;IE00B4L5Y983;0;-3;B", "order_not_found"],
    ["01-02-2026;Costi;IE00B4L5Y983;0;-3;", "order_not_found"],
  ])("%s → %s", (row, code) => {
    const r = run(`${row}\n`);
    expect(r.issues.map((i) => i.code)).toEqual([code]);
    expect(r.drafts).toEqual([]);
  });

  it("leaves out whole an order with a row that cannot be read", () => {
    const r = run(
      "01-02-2026;Compra;IE00B4L5Y983;6;-60;A\n01-02-2026;Compra;IE00B4L5Y983;x;-40;A\n02-02-2026;Compra;IE00B4L5Y983;1;-10;B\n",
    );
    expect(r.drafts.map((d) => d.date)).toEqual(["2026-02-02"]);
    expect(r.issues.map((i) => i.code).sort()).toEqual(["bad_number", "order_incomplete"]);
  });

  it("gives each day of an order its own fees", () => {
    const r = run(
      "10-01-2026;Compra;IE00B4L5Y983;6;-60;A\n10-01-2026;Costi;IE00B4L5Y983;0;-5;A\n13-01-2026;Compra;IE00B4L5Y983;4;-40;A\n13-01-2026;Costi;IE00B4L5Y983;0;-7;A\n",
    );
    expect(r.drafts.map((d) => [d.date, d.fees])).toEqual([
      ["2026-01-10", "5"],
      ["2026-01-13", "7"],
    ]);
  });

  it("reads an amount next to its currency in that currency", () => {
    const t = table(
      "Date,Type,Symbol,Quantity,Price,Amount,Currency,FX Rate\n2026-03-02,Dividend,AAPL,0,,10.00,USD,1.12\n2026-03-01,Buy,AAPL,20,,1000.00,USD,1.25\n2026-02-01,Buy,VWCE,2,,200.00,EUR,\n",
    );
    const r = importMovements(t, guessMapping(t));
    expect(r.issues).toEqual([]);
    expect(r.drafts).toMatchObject([
      { kind: "buy", currency: "EUR", amount: "200", fxRate: "1" },
      { kind: "buy", currency: "USD", amount: "1000", fxRate: "1.25" },
      { kind: "income", currency: "USD", amount: "10", fxRate: "1.12" },
    ]);
  });

  it("tells decimals with a leading zero from thousands", () => {
    const t = table("Date,Type,Symbol,Quantity,Price\n2026-03-02,Buy,BTC,0.500,12.345\n");
    const m = guessMapping(t);
    expect(m.decimalMark).toBe(".");
    expect(importMovements(t, m).drafts[0]?.quantity).toBe("0.5");
  });

  it("tells identical rows apart and keeps a withholding without its receipt", () => {
    const r = run(
      "01-02-2026;Compra;IE00B4L5Y983;1;-10;\n01-02-2026;Compra;IE00B4L5Y983;1;-10;\n01-02-2026;Ritenuta;IE00B4L5Y983;0;-2;\n",
    );
    expect(r.drafts.map((d) => [d.kind, d.key.endsWith("#2")])).toEqual([
      ["buy", false],
      ["buy", true],
      ["tax", false],
    ]);
  });

  it("uses a price column, and amounts without sign", () => {
    const t = table(
      "Date,Type,Symbol,Shares,Price,Currency,Fees,FX\n2026-03-02,Buy,AAPL,3,200.5,USD,1.5,1.25\n2026-03-01,Buy,VWCE,2,100,EUR,0,\n",
    );
    const m = guessMapping(t);
    expect(m).toMatchObject({
      dateOrder: "ymd",
      decimalMark: ".",
      signed: false,
      columns: { date: "Date", type: "Type", ticker: "Symbol", quantity: "Shares" },
      kinds: { buy: "buy" },
    });
    const r = importMovements(t, m);
    expect(r.issues).toEqual([]);
    expect(r.drafts).toMatchObject([
      { security: "VWCE", price: "100", currency: "EUR", fxRate: "1" },
      { security: "AAPL", price: "200.5", currency: "USD", fees: "1.5", fxRate: "1.25" },
    ]);
  });
});

describe("guessed mapping", () => {
  it("proposes Directa's columns and kinds from the words alone", () => {
    const t = table(DIRECTA_FILE);
    const g = guessMapping(t);
    expect(g.columns).toEqual(DIRECTA.columns);
    expect(g.signed).toBe(true);
    for (const [label, kind] of Object.entries(g.kinds)) expect(DIRECTA.kinds[label]).toBe(kind);
  });
});

describe("likely duplicates", () => {
  const trade = (o: object) => ({
    key: "k",
    kind: "buy" as const,
    date: "2026-03-02",
    quantity: "10",
    price: "100",
    netEur: null,
    taxKind: null,
    ...o,
  });

  it("pairs by quantity, price and date, each movement once", () => {
    const found = likelyDuplicates(
      [
        trade({ key: "a" }),
        trade({ key: "b", date: "2026-03-03" }),
        trade({ key: "c", quantity: "9" }),
      ],
      [{ ...trade({ key: null, date: "2026-03-04", price: "100.4" }), id: 1, key: null }],
    );
    expect([...found]).toEqual([["b", 1]]);
  });

  it("does not pair other prices, dates or kinds", () => {
    const e = (o: object) => [{ ...trade(o), id: 1, key: null }];
    expect(likelyDuplicates([trade({})], e({ price: "101" })).size).toBe(0);
    expect(likelyDuplicates([trade({})], e({ date: "2026-03-09" })).size).toBe(0);
    expect(likelyDuplicates([trade({})], e({ kind: "sell" })).size).toBe(0);
  });

  it("tells orders apart by their reference, and knows one whose key changed", () => {
    const key = (o: string, sec: string) => `order|${o}|buy|2026-03-02|${sec}`;
    const of = (o: string, sec: string) => ({ ...trade({}), id: 1, key: key(o, sec) });
    const draft = [trade({ key: key("A", "ISIN1") })];
    expect(likelyDuplicates(draft, [of("B", "ISIN1")]).size).toBe(0);
    expect(likelyDuplicates(draft, [of("A", "ISIN2")]).size).toBe(1);
  });

  it("pairs a generated redemption and a receipt by its net amount", () => {
    const red = (date: string) => trade({ kind: "redemption", date, price: "100" });
    expect(
      likelyDuplicates([red("2024-06-26")], [{ ...red("2024-07-01"), id: 7, key: null }]).get("k"),
    ).toBe(7);
    const inc = (netEur: string) => trade({ kind: "income", quantity: null, price: null, netEur });
    expect(likelyDuplicates([inc("17.5")], [{ ...inc("17.504"), id: 8, key: null }]).get("k")).toBe(
      8,
    );
    expect(likelyDuplicates([inc("17.5")], [{ ...inc("17.51"), id: 8, key: null }]).size).toBe(0);
  });
});

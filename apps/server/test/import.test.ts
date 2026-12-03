import { readFileSync } from "node:fs";
import path from "node:path";
import { DIRECTA, TRADE_REPUBLIC } from "@broke/domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setup, type TestContext, userAgent } from "./helpers.ts";

const FILE = readFileSync(
  path.resolve(import.meta.dirname, "../../../packages/domain/test/fixtures/directa.csv"),
  "utf8",
);

const SECURITIES: [string, string, "bond" | "stock" | "etf" | "etc_etn", string | null][] = [
  ["IT0005655037", "BOT GN26", "bond", "2026-06-12"],
  ["IE00B3RBWM25", "FTSE All-World Dist", "etf", null],
  ["IE00BK5BQT80", "FTSE All-World Acc", "etf", null],
  ["IT0003132476", "Eni", "stock", null],
  ["DE000A1E0HR8", "Physical Gold", "etc_etn", null],
  ["IT0005367492", "BTP LG24", "bond", "2024-07-01"],
  ["US5949181045", "Microsoft", "stock", null],
  ["IT0005594483", "BTP Valore MG30", "bond", "2030-05-14"],
  ["US0378331005", "Apple", "stock", null],
];

describe("CSV import", () => {
  let ctx: TestContext;
  let anna: Awaited<ReturnType<typeof userAgent>>;
  let pf: number;
  const ids: Record<string, number> = {};

  async function addAsset(isin: string, name: string, type: string, maturity: string | null) {
    const { id } = await ctx.db
      .insertInto("assets")
      .values({
        owner_id: null,
        type: type as "bond",
        name,
        quote_currency: "EUR",
        tax_class: type === "bond" ? "government" : "standard",
        maturity_date: maturity,
        coupon_rate: type === "bond" ? "0" : null,
        coupon_frequency: type === "bond" ? 1 : null,
        price_provider: "manual",
        created_at: "now",
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    await ctx.db.insertInto("asset_isins").values({ asset_id: id, isin }).execute();
    ids[isin] = id;
    return id;
  }

  beforeEach(async () => {
    ctx = await setup();
    anna = await userAgent(ctx, "anna");
    pf = (
      await anna({ method: "POST", url: "/api/portfolios", payload: { name: "Directa" } })
    ).json().id;
    for (const s of SECURITIES) await addAsset(...s);
  });
  afterEach(() => ctx.close());

  // The BTP Valore was bought under its provisional ISIN.
  const alias = () => ({ IT0005594491: { assetId: ids.IT0005594483 as number } });
  const body = (extra: object = {}) => ({
    content: FILE,
    mapping: DIRECTA,
    portfolioId: pf,
    broker: "Directa",
    securities: alias(),
    ...extra,
  });
  const post = (what: string, payload: object, as = anna) =>
    as({ method: "POST", url: `/api/import/${what}`, payload });

  // biome-ignore lint/suspicious/noExplicitAny: responses are checked by the assertions
  const states = (preview: any) => {
    const out: Record<string, number> = {};
    for (const m of preview.movements) out[m.state] = (out[m.state] ?? 0) + 1;
    return out;
  };

  it("recognises Directa and proposes what the preset does not know", async () => {
    const extra = `${FILE}01-04-2024;01-04-2024;Deposito titoli;;;;;0;1;0;EUR;\r\n`;
    const res = await post("analyze", { content: extra });
    expect(res.statusCode).toBe(200);
    const a = res.json();
    expect(a.preset).toMatchObject({ id: null, name: "Directa" });
    expect(a).toMatchObject({ rowCount: 42, headerLine: 10, issueCount: 1 });
    expect(a.labels.find((l: { label: string }) => l.label === "Deposito titoli").kind).toBeNull();
    expect((await post("analyze", { content: "ciao" })).json()).toEqual({
      error: "import_not_a_table",
    });
  });

  it("previews without writing, then imports all and recognises it the next time", async () => {
    const p = (await post("preview", body())).json();
    expect(p.issues).toEqual([]);
    expect(p.conflicts).toEqual([]);
    expect(states(p)).toEqual({ new: p.movements.length });
    expect(p.securities).toHaveLength(10);
    expect(p.securities.find((s: { key: string }) => s.key === "IT0005594491")).toMatchObject({
      assetName: "BTP Valore MG30",
      matchedBy: "chosen",
    });
    expect((await anna({ method: "GET", url: "/api/movements" })).json()).toEqual([]);

    const done = await post("commit", body());
    expect(done.json()).toEqual({ created: p.movements.length });
    const list = (await anna({ method: "GET", url: "/api/movements" })).json();
    // The bonds redeemed in the file get no second redemption from the server.
    expect(list).toHaveLength(p.movements.length);
    const cash = list.reduce((a: number, m: { cashEur: string }) => a + Number(m.cashEur), 0);
    const planned = p.movements.reduce(
      (a: number, m: { cashEur: string }) => a + Number(m.cashEur),
      0,
    );
    expect(cash).toBeCloseTo(planned, 6);
    expect(
      list.find((m: { assetName: string; type: string }) => m.assetName === "Apple"),
    ).toMatchObject({ currency: "USD", broker: "Directa", portfolioId: pf });

    // The provisional ISIN is remembered, and nothing is proposed twice.
    const again = (await post("preview", body({ securities: {} }))).json();
    expect(states(again)).toEqual({ imported: p.movements.length });
    expect(again.securities.find((s: { key: string }) => s.key === "IT0005594491")).toMatchObject({
      matchedBy: "remembered",
    });
    const keys = again.movements.map((m: { key: string }) => m.key);
    expect((await post("commit", body({ include: keys }))).json()).toEqual({ created: 0 });
  });

  it("writes once when confirmed twice at the same time", async () => {
    const [a, b] = await Promise.all([post("commit", body()), post("commit", body())]);
    const total = a.json().created + b.json().created;
    expect((await anna({ method: "GET", url: "/api/movements" })).json()).toHaveLength(total);
    expect([a.json().created, b.json().created]).toContain(0);
  });

  it("imports everything or nothing, and says what does not fit", async () => {
    // Without the provisional ISIN the BTP is sold without having been bought.
    const p = (await post("preview", body({ securities: {} }))).json();
    expect(states(p).unresolved).toBe(1);
    expect(p.conflicts).toEqual([
      {
        portfolioId: pf,
        assetId: ids.IT0005594483,
        code: "negative_quantity",
        date: "2024-06-19",
        held: "0",
      },
    ]);
    const res = await post("commit", body({ securities: {} }));
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: "negative_quantity" });
    expect((await anna({ method: "GET", url: "/api/movements" })).json()).toEqual([]);

    // Left out, the rest goes in.
    const skip = { IT0005594491: { skip: true }, IT0005594483: { skip: true } };
    const rest = (await post("preview", body({ securities: skip }))).json();
    expect(rest.conflicts).toEqual([]);
    expect((await post("commit", body({ securities: skip }))).statusCode).toBe(200);
  });

  it("recognises movements entered by hand and lets the user include them", async () => {
    await anna({
      method: "POST",
      url: "/api/movements",
      payload: {
        portfolioId: pf,
        type: "buy",
        assetId: ids.IE00BK5BQT80,
        date: "2024-04-18",
        quantity: "15",
        price: "115.32",
        fees: "0",
        currency: "EUR",
        fxRate: "1",
      },
    });
    const p = (await post("preview", body())).json();
    expect(states(p).likely).toBe(1);
    const hit = p.movements.find((m: { state: string }) => m.state === "likely");
    expect(hit).toMatchObject({
      selected: false,
      existing: { date: "2024-04-18", portfolioName: "Directa" },
    });
    const all = p.movements.length;
    const keys = p.movements.map((m: { key: string }) => m.key);
    expect((await post("commit", body({ include: keys }))).json()).toEqual({ created: all });
  });

  it("does not repeat a redemption the server generated, and replaces it when included", async () => {
    await anna({
      method: "POST",
      url: "/api/movements",
      payload: {
        portfolioId: pf,
        type: "buy",
        assetId: ids.IT0005655037,
        date: "2025-09-17",
        quantity: "2000",
        price: "98.67",
        fees: "4",
        currency: "EUR",
        fxRate: "1",
      },
    });
    const p = (await post("preview", body())).json();
    const likely = p.movements.filter((m: { state: string }) => m.state === "likely");
    expect(likely.map((m: { type: string }) => m.type).sort()).toEqual(["buy", "redemption"]);
    expect(p.conflicts).toEqual([]);
    const red = likely.find((m: { type: string }) => m.type === "redemption").key;
    const selected = p.movements
      .filter((m: { selected: boolean }) => m.selected)
      .map((m: { key: string }) => m.key);
    expect((await post("commit", body({ include: [...selected, red] }))).statusCode).toBe(200);
    const list = (
      await anna({ method: "GET", url: `/api/movements?assetId=${ids.IT0005655037}` })
    ).json();
    expect(list.filter((m: { type: string }) => m.type === "redemption")).toMatchObject([
      { date: "2026-06-10", generated: false },
    ]);
  });

  it("flags an order that grew after it was imported, without importing it twice", async () => {
    const head = "Data;Tipo;Isin;Quantità;Importo;Ordine\n";
    const row = (q: string, a: string) => `05-01-2026;Acquisto;IT0003132476;${q};${a};O1\n`;
    const { mapping } = (await post("analyze", { content: head + row("60", "-600") })).json();
    const file = (rows: string) => body({ content: head + rows, mapping });
    await post("commit", file(row("60", "-600")));
    const p = (await post("preview", file(row("60", "-600")))).json();
    expect(p.movements).toMatchObject([{ state: "imported", differs: false }]);
    const grown = file(row("60", "-600") + row("40", "-400"));
    expect((await post("preview", grown)).json().movements).toMatchObject([
      { state: "imported", differs: true, quantity: "100" },
    ]);
    expect((await post("commit", grown)).json()).toEqual({ created: 0 });
  });

  it("offers the same receipt from a second broker, and remembers both", async () => {
    const content =
      "Data;Tipo;Isin;Importo\n05-01-2026;Dividendo;IE00B3RBWM25;10\n05-01-2026;Bollo;;-8,55\n";
    const { mapping } = (await post("analyze", { content })).json();
    const other = (
      await anna({ method: "POST", url: "/api/portfolios", payload: { name: "Altro" } })
    ).json().id;
    const a = body({ content, mapping });
    const b = body({ content, mapping, portfolioId: other, broker: "Fineco" });
    expect((await post("commit", a)).json()).toEqual({ created: 2 });
    const p = (await post("preview", b)).json();
    expect(states(p)).toEqual({ likely: 2 });
    const include = p.movements.map((m: { key: string }) => m.key);
    expect((await post("commit", { ...b, include })).json()).toEqual({ created: 2 });
    expect((await post("commit", { ...b, include })).json()).toEqual({ created: 0 });
    for (const again of [a, b]) {
      expect(states((await post("preview", again)).json())).toEqual({ imported: 2 });
    }
  });

  it("recognises the same trade in another kind of file", async () => {
    await post("commit", body());
    const { order: _, ...columns } = DIRECTA.columns;
    const p = (await post("preview", body({ mapping: { ...DIRECTA, columns } }))).json();
    const leonardo = p.movements.find(
      (m: { securityKey: string; type: string }) =>
        m.securityKey === "IT0003132476" && m.type === "buy",
    );
    expect(leonardo).toMatchObject({ state: "likely", selected: false });
  });

  it("refuses files that are too long at every step", async () => {
    const content = `Data;Tipo;Isin\n${"05-01-2026;Acquisto;IT0003132476\n".repeat(20_001)}`;
    for (const step of ["analyze", "preview", "commit"]) {
      const res = await post(step, body({ content }));
      expect([step, res.statusCode, res.json().error]).toEqual([step, 400, "import_too_long"]);
    }
  });

  it("sends a security to another portfolio", async () => {
    const other = (
      await anna({ method: "POST", url: "/api/portfolios", payload: { name: "Azioni" } })
    ).json().id;
    const securities = { ...alias(), IT0003132476: { portfolioId: other } };
    expect((await post("commit", body({ securities }))).statusCode).toBe(200);
    const moved = (
      await anna({ method: "GET", url: `/api/movements?portfolioId=${other}` })
    ).json();
    expect(moved).toMatchObject([{ assetName: "Eni", type: "buy" }]);
  });

  it("uses the ECB rate when the file has none, and says when there is none", async () => {
    await ctx.db
      .insertInto("fx_rates")
      .values({ currency: "USD", date: "2026-03-02", rate: "1.25" })
      .execute();
    const content =
      "Date,Type,Isin,Shares,Price,Currency\n2026-03-03,Buy,US0378331005,2,100,USD\n2026-03-01,Buy,US0378331005,1,100,USD\n";
    const { mapping } = (await post("analyze", { content })).json();
    const p = (await post("preview", body({ content, mapping }))).json();
    expect(p.movements).toMatchObject([
      { date: "2026-03-01", state: "invalid", problem: "fx_rate_not_found" },
      { date: "2026-03-03", state: "new", cashEur: "-160" },
    ]);
  });

  it("keeps users apart", async () => {
    const bruno = await userAgent(ctx, "bruno");
    expect((await post("preview", body(), bruno)).statusCode).toBe(404);
    expect((await post("commit", body(), bruno)).statusCode).toBe(404);
    const own = (
      await bruno({ method: "POST", url: "/api/portfolios", payload: { name: "B" } })
    ).json().id;
    const steal = { ...alias(), IT0003132476: { portfolioId: pf } };
    expect(
      (await post("commit", body({ portfolioId: own, securities: steal }), bruno)).statusCode,
    ).toBe(404);
    // What Anna imported or chose says nothing to Bruno.
    await post("commit", body());
    const p = (await post("preview", body({ portfolioId: own, securities: {} }), bruno)).json();
    expect(states(p).imported).toBeUndefined();
    expect(p.securities.find((s: { key: string }) => s.key === "IT0005594491").assetId).toBeNull();
    // A security entered by hand is its creator's.
    await ctx.db
      .updateTable("assets")
      .set({ owner_id: 1 })
      .where("id", "=", ids.IT0003132476 as number)
      .execute();
    const q = (
      await post(
        "preview",
        body({ portfolioId: own, securities: { IT0003132476: { assetId: ids.IT0003132476 } } }),
        bruno,
      )
    ).json();
    expect(q.securities.find((s: { key: string }) => s.key === "IT0003132476").assetId).toBeNull();
  });

  it("imports a Trade Republic file: securities only, bonds with accrued interest, crypto", async () => {
    const head =
      '"datetime","date","account_type","category","type","asset_class","name","symbol","shares","price","amount","fee","tax","currency","original_amount","original_currency","fx_rate","description","transaction_id","counterparty_name","counterparty_iban","payment_reference","mcc_code"';
    const row = (c: string[]) => `"","${c.join('","')}","","","","","x","","","",""`;
    const tr = [
      head,
      row([
        "2026-01-02",
        "DEFAULT",
        "CASH",
        "TRANSFER_INBOUND",
        "",
        "",
        "",
        "",
        "",
        "5000.00",
        "",
        "",
        "EUR",
      ]).replace('"x"', '"c1"'),
      row([
        "2026-01-05",
        "DEFAULT",
        "TRADING",
        "BUY",
        "FUND",
        "All-World",
        "IE00BK5BQT80",
        "10",
        "100.000000",
        "-1000.00",
        "-1.00",
        "",
        "EUR",
      ]).replace('"x"', '"t1"'),
      row([
        "2026-01-07",
        "DEFAULT",
        "TRADING",
        "BUY",
        "BOND",
        "BTP",
        "IT0005594483",
        "2000",
        "0.985000",
        "-2010.00",
        "-1.00",
        "2.50",
        "EUR",
      ]).replace('"x"', '"t2"'),
      row([
        "2026-01-09",
        "DEFAULT",
        "CASH",
        "TAX_OPTIMIZATION",
        "",
        "",
        "",
        "",
        "",
        "0.000000",
        "",
        "-0.40",
        "EUR",
      ]).replace('"x"', '"c2"'),
      row([
        "2026-01-12",
        "DEFAULT",
        "TRADING",
        "BUY",
        "CRYPTO",
        "Bitcoin",
        "BTC",
        "0.0001",
        "60000.000000",
        "-6.00",
        "",
        "",
        "EUR",
      ]).replace('"x"', '"t3"'),
    ].join("\n");
    // A crypto-asset is known by its symbol, even before anyone holds it.
    await ctx.db
      .insertInto("assets")
      .values({
        owner_id: null,
        type: "crypto",
        name: "Bitcoin",
        ticker: "BTC",
        quote_currency: "EUR",
        tax_class: "standard",
        price_provider: "manual",
        created_at: "now",
      })
      .execute();
    const a = (await post("analyze", { content: tr })).json();
    expect(a.preset).toMatchObject({ id: null, name: "Trade Republic", broker: "Trade Republic" });
    expect(a.labels.map((l: { label: string }) => l.label)).toEqual(["BUY"]);
    expect(a.issueCount).toBe(0);

    const trBody = { ...body(), content: tr, mapping: TRADE_REPUBLIC, broker: "Trade Republic" };
    const p = (await post("preview", trBody)).json();
    expect(p.issues).toEqual([]);
    expect(states(p)).toEqual({ new: 4 });
    expect(p.securities.find((s: { key: string }) => s.key === "BTC")).toMatchObject({
      assetName: "Bitcoin",
      assetType: "crypto",
      matchedBy: "ticker",
    });
    // biome-ignore lint/suspicious/noExplicitAny: checked by the assertions
    const bond = p.movements.find((m: any) => m.type === "buy" && m.securityKey === "IT0005594483");
    expect(bond).toMatchObject({ price: "98.5", fees: "1", cashEur: "-2011" });
    // biome-ignore lint/suspicious/noExplicitAny: checked by the assertions
    expect(p.movements.find((m: any) => m.type === "tax")).toMatchObject({
      taxKind: "withholding",
      cashEur: "2.5",
    });
    expect((await post("commit", trBody)).json()).toEqual({ created: 4 });
    const list = (await anna({ method: "GET", url: "/api/movements" })).json();
    const cash = list.reduce((s: number, m: { cashEur: string }) => s + Number(m.cashEur), 0);
    expect(cash).toBeCloseTo(-1001 - 2011 + 2.5 - 6, 6);
  });

  it("saves presets per user, preferred to the built-in one", async () => {
    const save = (name: string) =>
      anna({
        method: "PUT",
        url: "/api/import/presets",
        payload: { name, broker: "Directa", mapping: { ...DIRECTA, kinds: {} } },
      });
    const first = await save("Mio");
    expect(first.statusCode).toBe(200);
    expect((await save("Mio")).json().id).toBe(first.json().id);
    const list = (await anna({ method: "GET", url: "/api/import/presets" })).json();
    expect(list.map((p: { name: string }) => p.name)).toEqual(["Mio", "Directa", "Trade Republic"]);
    expect((await post("analyze", { content: FILE })).json().preset.name).toBe("Mio");
    const bruno = await userAgent(ctx, "bruno");
    const del = (as: typeof anna) =>
      as({ method: "DELETE", url: `/api/import/presets/${first.json().id}` });
    expect((await del(bruno)).statusCode).toBe(404);
    expect((await del(anna)).statusCode).toBe(204);
  });
});

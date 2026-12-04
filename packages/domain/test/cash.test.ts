import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  balanceAt,
  type CashLock,
  type CashMovement,
  type CashPoint,
  type CashSummary,
  cashEffect,
  cashSeries,
  cashSummary,
  checkLock,
  correctionDelta,
  deleteAccount,
  netWorth,
  netWorthSeries,
} from "../src/cash.ts";
import { dateOf, dayNumber } from "../src/days.ts";
import { type DecimalString, dec, round, toDecimalString } from "../src/decimal.ts";

/** Golden Example R, from domain.md "Cash accounts and goals". */
const golden = JSON.parse(readFileSync(new URL("./fixtures/cash.json", import.meta.url), "utf8"));
const TODAY: string = golden.today;
const A = 1;
const B = 2;
const AUTO = 1;
const VACANZE = 2;
const GOALS = [
  { id: AUTO, target: "15000" },
  { id: VACANZE, target: null },
];
const money = (v: DecimalString) => {
  const s = round(v, 2);
  const [i, f = ""] = s.split(".");
  return `${i}.${f.padEnd(2, "0")}`;
};
const percent = (v: DecimalString | null) =>
  v === null ? null : money(dec(v).times(100).toFixed());
const shortOf = (v: DecimalString | null) => (v === null ? null : money(v));

/** A tiny in-memory store that applies the user's steps the way the server will. */
class Store {
  movements: CashMovement[] = [];
  locks: CashLock[] = [];
  accounts = [A, B];
  private next = 1;

  open(account: number, date: string, amount: DecimalString) {
    this.correct(account, date, amount);
  }
  transfer(from: number, to: number, date: string, amount: DecimalString) {
    this.movements.push({ id: this.next++, type: "transfer", date, amount, account: from, to });
  }
  /** Records the correction and returns its Δ. */
  correct(account: number, date: string, balance: DecimalString): DecimalString {
    const delta = correctionDelta(this.movements, account, date, balance);
    if (!dec(delta).isZero()) {
      this.movements.push({
        id: this.next++,
        type: "correction",
        date,
        amount: delta,
        account,
        to: null,
      });
    }
    return delta;
  }
  lock(goal: number, account: number, amount: DecimalString) {
    const current = this.locks.find((l) => l.goal === goal && l.account === account);
    const check = checkLock({
      amount,
      current: current?.amount ?? "0",
      balance: balanceAt(this.movements, account, TODAY),
      locked: toDecimalString(
        this.locks
          .filter((l) => l.account === account)
          .reduce((t, l) => t.plus(dec(l.amount)), dec("0")),
      ),
    });
    if (!check.ok) return check;
    this.locks = this.locks.filter((l) => l !== current);
    if (!dec(amount).isZero()) this.locks.push({ goal, account, amount });
    return check;
  }
  summary(): CashSummary {
    return cashSummary({
      accounts: this.accounts,
      goals: GOALS,
      locks: this.locks,
      movements: this.movements,
      today: TODAY,
    });
  }
  account(id: number) {
    const a = this.summary().accounts.find((x) => x.id === id);
    if (!a) throw new Error(`no account ${id}`);
    return a;
  }
  goal(id: number) {
    const g = this.summary().goals.find((x) => x.id === id);
    if (!g) throw new Error(`no goal ${id}`);
    return g;
  }
  remove(account: number) {
    const { removed, corrections } = deleteAccount(this.movements, account);
    this.movements = this.movements
      .filter((m) => !removed.includes(m.id))
      .map((m) => {
        const c = corrections.find((x) => x.id === m.id);
        return c ? { ...m, type: "correction", account: c.account, amount: c.amount, to: null } : m;
      });
    this.locks = this.locks.filter((l) => l.account !== account);
    this.accounts = this.accounts.filter((a) => a !== account);
    return corrections;
  }
}

/** Expands the change points of the example into one point per day up to today. */
function everyDay(changes: [string, string][]): { date: string; balance: string }[] {
  const out: { date: string; balance: string }[] = [];
  const first = changes[0];
  if (!first) return out;
  let balance = first[1];
  for (let d = dayNumber(first[0]); d <= dayNumber(TODAY); d++) {
    const date = dateOf(d);
    balance = changes.find((c) => c[0] === date)?.[1] ?? balance;
    out.push({ date, balance });
  }
  return out;
}
const asMoney = (points: CashPoint[]) =>
  points.map((p) => ({ date: p.date, balance: money(p.balance) }));

describe("cash: golden Example R", () => {
  const s = new Store();

  it("1. opening balances and a transfer", () => {
    s.open(A, "2026-01-05", "5000.00");
    s.open(B, "2026-01-10", "12000.00");
    s.transfer(A, B, "2026-01-20", "1500.00");
    expect(money(s.account(A).balance)).toBe(golden.step1.A);
    expect(money(s.account(B).balance)).toBe(golden.step1.B);
  });

  it("2. a correction stores the difference", () => {
    expect(money(s.correct(A, "2026-02-03", "3820.50"))).toBe(golden.step2.delta);
  });

  it("3. goals lock cash", () => {
    for (const [g, a, x] of [
      [AUTO, B, "10000.00"],
      [AUTO, A, "2000.00"],
      [VACANZE, A, "1000.00"],
    ] as const) {
      expect(s.lock(g, a, x)).toEqual({ ok: true });
    }
    expect(percent(s.goal(AUTO).progress)).toBe(golden.step3.autoProgress);
    expect(s.goal(VACANZE).progress).toBeNull();
    for (const id of [A, B] as const) {
      const a = s.account(id);
      const want = golden.step3[id === A ? "A" : "B"];
      expect({
        locked: money(a.locked),
        available: money(a.available),
        short: shortOf(a.short),
      }).toEqual(want);
    }
    const t = s.summary();
    expect([money(t.cash), money(t.locked), money(t.available)]).toEqual([
      golden.step3.cash,
      golden.step3.locked,
      golden.step3.available,
    ]);
  });

  it("4. raising a lock beyond the available is refused, with the most allowed", () => {
    const check = s.lock(VACANZE, A, "2000.00");
    expect(check.ok).toBe(golden.step4.ok);
    expect(check.ok ? null : money(check.max)).toBe(golden.step4.max);
  });

  it("5. a correction below the locks is accepted and flags the account and its goals", () => {
    expect(money(s.correct(A, "2026-02-10", "2400.00"))).toBe(golden.step5.delta);
    const a = s.account(A);
    expect({ available: money(a.available), short: shortOf(a.short) }).toEqual(golden.step5.A);
    expect({ Auto: s.goal(AUTO).flagged, Vacanze: s.goal(VACANZE).flagged }).toEqual(
      golden.step5.flagged,
    );
  });

  it("6. lowering locks is always allowed and clears the flag", () => {
    expect(s.lock(VACANZE, A, "500.00")).toEqual({ ok: true });
    const a = s.account(A);
    expect({ available: money(a.available), short: shortOf(a.short) }).toEqual(
      golden.step6.afterVacanze.A,
    );
    expect(s.lock(AUTO, A, "1900.00")).toEqual({ ok: true });
    const want = golden.step6.afterAuto;
    const b = s.account(A);
    expect({ available: money(b.available), short: shortOf(b.short) }).toEqual(want.A);
    expect({ Auto: s.goal(AUTO).flagged, Vacanze: s.goal(VACANZE).flagged }).toEqual(want.flagged);
    expect(money(s.goal(AUTO).locked)).toBe(want.autoLocked);
    expect(percent(s.goal(AUTO).progress)).toBe(want.autoProgress);
  });

  it("7. a correction in the past moves every later balance", () => {
    expect(money(s.correct(B, "2026-01-15", "12250.00"))).toBe(golden.step7.delta);
    const b = s.account(B);
    expect({ balance: money(b.balance), available: money(b.available) }).toEqual(golden.step7.B);
  });

  it("8. totals, net worth and the series", () => {
    const t = s.summary();
    const want = golden.step8;
    expect([money(t.cash), money(t.locked), money(t.available)]).toEqual([
      want.cash,
      want.locked,
      want.available,
    ]);
    expect(money(netWorth(golden.portfolios, t.cash))).toBe(want.netWorth);
    expect(asMoney(cashSeries(s.movements, null, TODAY))).toEqual(everyDay(want.seriesChanges));
  });

  it("10. the net worth series: investments and cash, day by day", () => {
    const want = golden.step10;
    // One point per day from the first portfolio movement, as the valuation series gives them.
    const first = dayNumber(want.investments[0][0]);
    const investments = Array.from({ length: dayNumber(TODAY) - first + 1 }, (_, i) => {
      const date = dateOf(first + i);
      const [, value] = [...want.investments].reverse().find(([from]: [string]) => from <= date);
      return { date, value: dec(value) };
    });
    const series = netWorthSeries(investments, s.movements, TODAY);
    expect(series[0]?.date).toBe("2026-01-05");
    expect(series.at(-1)?.date).toBe(TODAY);
    expect(series).toHaveLength(dayNumber(TODAY) - dayNumber("2026-01-05") + 1);
    const changes = series
      .filter((p, i) => i === 0 || p.total !== series[i - 1]?.total)
      .map((p) => [p.date, money(p.total)]);
    expect(changes).toEqual(want.changes);
    for (const p of series) {
      expect(dec(p.investments).plus(dec(p.cash)).eq(dec(p.total))).toBe(true);
    }
    // A horizon starting later begins with the state of that day; cash alone, or investments alone.
    const late = netWorthSeries(investments, s.movements, TODAY, "2026-02-03");
    expect([late[0]?.date, money(late[0]?.total ?? "0")]).toEqual(["2026-02-03", "65870.50"]);
    expect(netWorthSeries([], s.movements, TODAY)[0]).toMatchObject({ investments: "0" });
    const alone = netWorthSeries(investments, [], TODAY);
    expect(alone[0]).toMatchObject({ date: "2026-01-08", cash: "0", total: "48000" });
    expect(netWorthSeries([], [], TODAY)).toEqual([]);
  });

  it("9. deleting an account keeps the other balances", () => {
    const left = s.remove(A);
    const want = golden.step9;
    expect(left).toHaveLength(1);
    const moved = s.movements.find((m) => m.id === left[0]?.id);
    expect({
      account: moved?.account === B ? "B" : "?",
      date: moved?.date,
      amount: money(moved?.amount ?? "0"),
    }).toEqual(want.transferBecomes);
    expect(money(s.account(B).balance)).toBe(want.B);
    expect(money(s.goal(AUTO).locked)).toBe(want.autoLocked);
    expect(percent(s.goal(AUTO).progress)).toBe(want.autoProgress);
    expect(money(s.goal(VACANZE).locked)).toBe(want.vacanzeLocked);
    expect(money(s.summary().cash)).toBe(want.cash);
    expect(asMoney(cashSeries(s.movements, null, TODAY))).toEqual(everyDay(want.seriesChanges));
  });
});

describe("cash: edges", () => {
  const t = (id: number, from: number, to: number, date: string, amount: string): CashMovement => ({
    id,
    type: "transfer",
    date,
    amount,
    account: from,
    to,
  });
  const c = (id: number, account: number, date: string, amount: string): CashMovement => ({
    id,
    type: "correction",
    date,
    amount,
    account,
    to: null,
  });

  it("a transfer moves money out of one account and into the other only", () => {
    const m = t(1, A, B, "2026-01-01", "10");
    expect(cashEffect(m, A).toFixed()).toBe("-10");
    expect(cashEffect(m, B).toFixed()).toBe("10");
    expect(cashEffect(m, 3).toFixed()).toBe("0");
  });

  it("editing a correction computes Δ again without itself", () => {
    const ms = [c(1, A, "2026-01-01", "100"), c(2, A, "2026-01-05", "50")];
    // Moving the second correction to a new balance of 120 on the same date: 120 − 100.
    expect(correctionDelta(ms, A, "2026-01-05", "120", 2)).toBe("20");
    // A correction the same as the balance records nothing.
    expect(correctionDelta(ms, A, "2026-01-05", "150")).toBe("0");
  });

  it("movements after the date do not count for the balance at that date", () => {
    const ms = [c(1, A, "2026-01-01", "100"), c(2, A, "2026-01-05", "50")];
    expect(balanceAt(ms, A, "2026-01-04")).toBe("100");
    expect(balanceAt(ms, A, "2025-12-31")).toBe("0");
  });

  it("the series of one account, and a horizon starting later", () => {
    const ms = [
      c(1, A, "2026-02-01", "100"),
      c(2, B, "2026-02-02", "40"),
      t(3, A, B, "2026-02-03", "30"),
    ];
    expect(cashSeries(ms, A, "2026-02-04")).toEqual([
      { date: "2026-02-01", balance: "100" },
      { date: "2026-02-02", balance: "100" },
      { date: "2026-02-03", balance: "70" },
      { date: "2026-02-04", balance: "70" },
    ]);
    expect(cashSeries(ms, B, "2026-02-04", "2026-02-03")).toEqual([
      { date: "2026-02-03", balance: "70" },
      { date: "2026-02-04", balance: "70" },
    ]);
    // A horizon before the first movement starts at the first movement.
    expect(cashSeries(ms, null, "2026-02-02", "2026-01-01")).toEqual([
      { date: "2026-02-01", balance: "100" },
      { date: "2026-02-02", balance: "140" },
    ]);
    expect(cashSeries([], null, "2026-02-04")).toEqual([]);
    expect(cashSeries(ms, 9, "2026-02-04")).toEqual([]);
  });

  it("a short account cannot raise a lock, only keep or lower it", () => {
    expect(checkLock({ amount: "60", current: "50", balance: "40", locked: "80" })).toEqual({
      ok: false,
      max: "50",
    });
    expect(checkLock({ amount: "50", current: "50", balance: "40", locked: "80" })).toEqual({
      ok: true,
    });
    expect(checkLock({ amount: "0", current: "50", balance: "40", locked: "80" })).toEqual({
      ok: true,
    });
  });

  it("a goal locked beyond its target is reached, with progress at most 100%", () => {
    const sum = cashSummary({
      accounts: [A],
      goals: [{ id: 1, target: "100" }],
      locks: [{ goal: 1, account: A, amount: "150" }],
      movements: [c(1, A, "2026-01-01", "200")],
      today: "2026-01-02",
    });
    expect(sum.goals[0]).toMatchObject({
      locked: "150",
      progress: "1",
      reached: true,
      flagged: false,
    });
  });

  it("a negative balance without locks is not short; with locks, short by the locks not covered", () => {
    const summary = (locked: string | null) =>
      cashSummary({
        accounts: [A],
        goals: [{ id: 1, target: null }],
        locks: locked === null ? [] : [{ goal: 1, account: A, amount: locked }],
        movements: [c(1, A, "2026-01-01", "-25.5")],
        today: "2026-01-02",
      });
    expect(summary(null).accounts[0]).toEqual({
      id: A,
      balance: "-25.5",
      locked: "0",
      available: "-25.5",
      short: null,
    });
    expect(summary("10").accounts[0]).toMatchObject({ available: "-35.5", short: "10" });
    expect(summary("10").goals[0]?.flagged).toBe(true);
  });
});

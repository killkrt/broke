import { Decimal } from "decimal.js";
import { dateOf, dayNumber } from "./days.ts";
import { type DecimalString, dec, toDecimalString } from "./decimal.ts";

/**
 * Cash accounts and goals (domain.md "Cash accounts and goals"). Pure: the server reads the rows,
 * these functions compute balances, locks, the checks and the series. All amounts are EUR.
 */

export type CashMovementType = "correction" | "transfer";

export interface CashMovement {
  readonly id: number;
  readonly type: CashMovementType;
  readonly date: string;
  /** Correction: the signed difference. Transfer: > 0, from `account` to `to`. */
  readonly amount: DecimalString;
  /** The account of a correction, the source of a transfer. */
  readonly account: number;
  /** The destination of a transfer; null for a correction. */
  readonly to: number | null;
}

export interface CashGoal {
  readonly id: number;
  readonly target: DecimalString | null;
}

export interface CashLock {
  readonly goal: number;
  readonly account: number;
  readonly amount: DecimalString;
}

const ZERO = new Decimal(0);

/** The effect of one movement on one account: 0 when it does not touch it. */
export function cashEffect(movement: CashMovement, account: number): Decimal {
  if (movement.type === "correction") {
    return movement.account === account ? dec(movement.amount) : ZERO;
  }
  if (movement.account === account) return dec(movement.amount).neg();
  if (movement.to === account) return dec(movement.amount);
  return ZERO;
}

/** `balance_a(d)`: the effects on `account` of the movements dated on or before `date`. */
export function balanceAt(
  movements: readonly CashMovement[],
  account: number,
  date: string,
): DecimalString {
  let total = ZERO;
  for (const m of movements) {
    if (m.date <= date) total = total.plus(cashEffect(m, account));
  }
  return toDecimalString(total);
}

/**
 * The difference a correction stores: `Δ = X − balance_a(date)`, the balance at the end of that date
 * without the correction itself (`without`, when it is being edited). 0 means nothing to record.
 */
export function correctionDelta(
  movements: readonly CashMovement[],
  account: number,
  date: string,
  newBalance: DecimalString,
  without?: number,
): DecimalString {
  const others = without === undefined ? movements : movements.filter((m) => m.id !== without);
  return toDecimalString(dec(newBalance).minus(dec(balanceAt(others, account, date))));
}

export interface AccountSummary {
  readonly id: number;
  readonly balance: DecimalString;
  readonly locked: DecimalString;
  /** `balance − locked`; negative when the account is short. */
  readonly available: DecimalString;
  /** The part of the locks the balance does not cover, `min(locked, −available)`; null when none. */
  readonly short: DecimalString | null;
}

export interface GoalSummary {
  readonly id: number;
  readonly locked: DecimalString;
  readonly target: DecimalString | null;
  /** `locked / target`, at most 1; null without a target. */
  readonly progress: DecimalString | null;
  /** Locked at least the target. */
  readonly reached: boolean;
  /** One of its locks is on a short account. */
  readonly flagged: boolean;
}

export interface CashSummary {
  readonly accounts: readonly AccountSummary[];
  readonly goals: readonly GoalSummary[];
  /** `C`: the balances of every account. */
  readonly cash: DecimalString;
  /** `L`: every lock. */
  readonly locked: DecimalString;
  /** `C − L`. */
  readonly available: DecimalString;
}

/** Balances, locks and goals today, in the order the accounts and goals are given. */
export function cashSummary(input: {
  readonly accounts: readonly number[];
  readonly goals: readonly CashGoal[];
  readonly locks: readonly CashLock[];
  readonly movements: readonly CashMovement[];
  readonly today: string;
}): CashSummary {
  const lockedOn = (account: number) =>
    input.locks.reduce((t, l) => (l.account === account ? t.plus(dec(l.amount)) : t), ZERO);
  let cash = ZERO;
  let locked = ZERO;
  const short = new Set<number>();
  const accounts = input.accounts.map((id): AccountSummary => {
    const balance = dec(balanceAt(input.movements, id, input.today));
    const lock = lockedOn(id);
    const available = balance.minus(lock);
    cash = cash.plus(balance);
    locked = locked.plus(lock);
    const uncovered = Decimal.min(lock, available.neg());
    if (uncovered.gt(0)) short.add(id);
    return {
      id,
      balance: toDecimalString(balance),
      locked: toDecimalString(lock),
      available: toDecimalString(available),
      short: uncovered.gt(0) ? toDecimalString(uncovered) : null,
    };
  });
  const goals = input.goals.map((goal): GoalSummary => {
    const own = input.locks.filter((l) => l.goal === goal.id);
    const total = own.reduce((t, l) => t.plus(dec(l.amount)), ZERO);
    const ratio = goal.target === null ? null : total.div(dec(goal.target));
    return {
      id: goal.id,
      locked: toDecimalString(total),
      target: goal.target,
      progress: ratio === null ? null : toDecimalString(Decimal.min(ratio, 1)),
      reached: ratio?.gte(1) === true,
      flagged: own.some((l) => short.has(l.account)),
    };
  });
  return {
    accounts,
    goals,
    cash: toDecimalString(cash),
    locked: toDecimalString(locked),
    available: toDecimalString(cash.minus(locked)),
  };
}

/** Net worth: the headline value of the Total plus every cash balance. */
export function netWorth(portfolios: DecimalString, cash: DecimalString): DecimalString {
  return toDecimalString(dec(portfolios).plus(dec(cash)));
}

export type LockCheck = { readonly ok: true } | { readonly ok: false; readonly max: DecimalString };

/**
 * Whether the lock of a goal on an account may become `amount` (≥ 0; 0 removes it). Lowering is
 * always allowed; raising up to `balance − (locked − current)`. When refused, `max` is the most the
 * lock may be: that limit, or the current lock when the account is already short.
 */
export function checkLock(input: {
  readonly amount: DecimalString;
  /** The lock of this goal on this account now; 0 when there is none. */
  readonly current: DecimalString;
  /** The account's balance today. */
  readonly balance: DecimalString;
  /** Every lock on the account now, this one included. */
  readonly locked: DecimalString;
}): LockCheck {
  const amount = dec(input.amount);
  const current = dec(input.current);
  const limit = dec(input.balance).minus(dec(input.locked).minus(current));
  if (amount.lte(current) || amount.lte(limit)) return { ok: true };
  return { ok: false, max: toDecimalString(Decimal.max(limit, current)) };
}

export interface CashPoint {
  readonly date: string;
  readonly balance: DecimalString;
}

/**
 * The cash day by day: `Σ balance_a(d)` over every account (`account` null), or one account's
 * balance. From the first movement that counts (or `from`, when later) to `today`; empty when
 * there is none by today.
 */
export function cashSeries(
  movements: readonly CashMovement[],
  account: number | null,
  today: string,
  from: string | null = null,
): CashPoint[] {
  const effect = (m: CashMovement): Decimal =>
    account === null ? (m.type === "correction" ? dec(m.amount) : ZERO) : cashEffect(m, account);
  const touches = (m: CashMovement) =>
    account === null || m.account === account || m.to === account;
  const byDay = new Map<string, Decimal>();
  let first: string | null = null;
  for (const m of movements) {
    if (m.date > today || !touches(m)) continue;
    if (first === null || m.date < first) first = m.date;
    byDay.set(m.date, (byDay.get(m.date) ?? ZERO).plus(effect(m)));
  }
  if (first === null) return [];
  const start = from !== null && from > first ? from : first;
  if (start > today) return [];
  let balance = ZERO;
  for (const [date, delta] of byDay) {
    if (date < start) balance = balance.plus(delta);
  }
  const points: CashPoint[] = [];
  for (let day = dayNumber(start); day <= dayNumber(today); day++) {
    const date = dateOf(day);
    balance = balance.plus(byDay.get(date) ?? ZERO);
    points.push({ date, balance: toDecimalString(balance) });
  }
  return points;
}

export interface NetWorthPoint {
  readonly date: string;
  /** The value of every portfolio at the close of the day; 0 before the first movement. */
  readonly investments: DecimalString;
  /** Every account; 0 before the first cash movement. */
  readonly cash: DecimalString;
  readonly total: DecimalString;
}

/**
 * Net worth day by day (domain.md "Net worth series"): the Total's valuation series plus the cash.
 * `investments` has one point per calendar day from the first portfolio movement, oldest first.
 * From the earlier of the two first movements (or `from`, when later) to `today`; empty when there
 * is none by today.
 */
export function netWorthSeries(
  investments: readonly { readonly date: string; readonly value: Decimal }[],
  movements: readonly CashMovement[],
  today: string,
  from: string | null = null,
): NetWorthPoint[] {
  const cash = cashSeries(movements, null, today);
  const firstInvested = investments[0]?.date;
  const firstCash = cash[0]?.date;
  let first: string | null = null;
  for (const d of [firstInvested, firstCash]) {
    if (d !== undefined && d <= today && (first === null || d < first)) first = d;
  }
  if (first === null) return [];
  const start = from !== null && from > first ? from : first;
  const valueOn = (day: number): Decimal =>
    firstInvested === undefined
      ? ZERO
      : (investments[day - dayNumber(firstInvested)]?.value ?? ZERO);
  const cashOn = (day: number): Decimal =>
    firstCash === undefined ? ZERO : dec(cash[day - dayNumber(firstCash)]?.balance ?? "0");
  const points: NetWorthPoint[] = [];
  for (let day = dayNumber(start); day <= dayNumber(today); day++) {
    const v = valueOn(day);
    const c = cashOn(day);
    points.push({
      date: dateOf(day),
      investments: toDecimalString(v),
      cash: toDecimalString(c),
      total: toDecimalString(v.plus(c)),
    });
  }
  return points;
}

/** A transfer of a deleted account, turned into a correction on the other account. */
export interface LeftCorrection {
  /** The transfer that becomes this correction (same date and note). */
  readonly id: number;
  readonly account: number;
  /** The transfer's effect on `account`: + when it received, − when it sent. */
  readonly amount: DecimalString;
}

/**
 * What deleting `account` leaves (domain.md): its corrections go, and each transfer with another
 * account becomes a correction on that account with the same effect, so no other balance changes.
 */
export function deleteAccount(
  movements: readonly CashMovement[],
  account: number,
): { readonly removed: number[]; readonly corrections: LeftCorrection[] } {
  const removed: number[] = [];
  const corrections: LeftCorrection[] = [];
  for (const m of movements) {
    if (m.type === "correction") {
      if (m.account === account) removed.push(m.id);
    } else if (m.account === account && m.to !== null) {
      corrections.push({ id: m.id, account: m.to, amount: m.amount });
    } else if (m.to === account) {
      corrections.push({
        id: m.id,
        account: m.account,
        amount: toDecimalString(dec(m.amount).neg()),
      });
    }
  }
  return { removed, corrections };
}

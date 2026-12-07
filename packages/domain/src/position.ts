import { Decimal } from "decimal.js";

const ROUND_DOWN = Decimal.ROUND_DOWN;

import { type DecimalString, dec, toDecimalString } from "./decimal.ts";

/**
 * Calculation engine, parts 0 and 1: positions from trades, splits and income, plus the tax
 * register totals (docs/domain.md, "Position" and "Headline numbers"). No I/O.
 */

export type AssetType = "stock" | "etf" | "etc_etn" | "bond" | "crypto";

export type TradeType = "buy" | "sell" | "redemption";

interface MovementBase {
  readonly id: string | number;
  /** YYYY-MM-DD */
  readonly date: string;
  /** Creation order, the last tie-breaker on the same date. Defaults to the input order. */
  readonly sequence?: number;
}

export interface Trade extends MovementBase {
  readonly type: TradeType;
  /** Units, or nominal for bonds. > 0. */
  readonly quantity: DecimalString;
  /** Unit price in the movement currency, or % of nominal for bonds. */
  readonly price: DecimalString;
  /** EUR. */
  readonly fees: DecimalString;
  /** Units of the movement currency per 1 EUR. */
  readonly fxRate: DecimalString;
  /** Bonds: paid on a buy, received on a sell; in the movement currency. */
  readonly accruedInterest?: DecimalString | null | undefined;
}

export interface Income extends MovementBase {
  readonly type: "dividend" | "coupon";
  /** Movement currency. */
  readonly grossAmount: DecimalString;
  /** Movement currency; part of the tax register. */
  readonly taxWithheld: DecimalString;
  readonly fxRate: DecimalString;
}

export interface Split extends MovementBase {
  readonly type: "split";
  readonly splitNew: DecimalString;
  readonly splitOld: DecimalString;
}

/** Every movement that belongs to a position (a `tax` movement does not). */
export type AssetMovement = Trade | Income | Split;

export type TaxKind = "capital_gain" | "withholding" | "stamp_duty" | "other";

export interface TaxPayment {
  readonly id: string | number;
  readonly date: string;
  readonly kind: TaxKind;
  /** EUR; negative for a tax credit. */
  readonly amount: DecimalString;
}

export interface PositionState {
  readonly quantity: DecimalString;
  /** K: cost of the open quantity, EUR, fees included. */
  readonly totalCost: DecimalString;
  /** K / q for shares, K / q × 100 for bonds; 0 when nothing is held. EUR. */
  readonly averagePrice: DecimalString;
  readonly realisedGain: DecimalString;
  /** Σ cost released by sells and redemptions (k): what was sold had cost this, EUR. */
  readonly costReleased: DecimalString;
  /** Buy costs (fees included) minus sell and redemption proceeds (net of fees). */
  readonly netDeposits: DecimalString;
  /** Σ (gross − withheld) / rate of dividends and coupons, EUR. */
  readonly netIncome: DecimalString;
  /** Accrued received on sells minus accrued paid on buys, EUR. */
  readonly accruedIncome: DecimalString;
  /** Σ withheld / rate on dividends and coupons, EUR. */
  readonly taxWithheld: DecimalString;
}

export interface PositionStep extends PositionState {
  readonly movementId: string | number;
}

export interface Position {
  readonly state: PositionState;
  /** State after each movement, in processing order. */
  readonly steps: readonly PositionStep[];
}

/** A movement the quantity held on its date does not allow. */
export class PositionError extends Error {
  readonly code: "negative_quantity" | "nothing_held";
  readonly date: string;
  readonly movementId: string | number;
  /** Quantity held just before the offending movement. */
  readonly held: DecimalString;

  constructor(
    code: PositionError["code"],
    date: string,
    movementId: string | number,
    held: DecimalString,
  ) {
    super(
      code === "nothing_held"
        ? `Nothing held on ${date}`
        : `Quantity would become negative on ${date}`,
    );
    this.name = "PositionError";
    this.code = code;
    this.date = date;
    this.movementId = movementId;
    this.held = held;
  }
}

/** A sell would take the quantity below zero on `date`. */
export class NegativeQuantityError extends PositionError {
  constructor(date: string, movementId: string | number, held: DecimalString) {
    super("negative_quantity", date, movementId, held);
    this.name = "NegativeQuantityError";
  }
}

/** A split dated when nothing is held. */
export class NothingHeldError extends PositionError {
  constructor(date: string, movementId: string | number) {
    super("nothing_held", date, movementId, "0");
    this.name = "NothingHeldError";
  }
}

export function isIncome(m: AssetMovement): m is Income {
  return m.type === "dividend" || m.type === "coupon";
}

/** f in domain.md: bonds are quoted as a percentage of nominal. */
export function priceFactor(type: AssetType): Decimal {
  return type === "bond" ? dec("0.01") : dec("1");
}

const TYPE_RANK: Record<string, number> = {
  split: 0,
  buy: 1,
  sell: 2,
  redemption: 2,
  dividend: 3,
  coupon: 3,
};

/** domain.md "Processing order": date; then split, buy, sell/redemption, income; then creation order. */
export function processingOrder<T extends { date: string; type: string; sequence?: number }>(
  movements: readonly T[],
): T[] {
  return movements
    .map((m, index) => ({ m, key: m.sequence ?? index }))
    .sort(
      (a, b) =>
        a.m.date.localeCompare(b.m.date) ||
        (TYPE_RANK[a.m.type] ?? 9) - (TYPE_RANK[b.m.type] ?? 9) ||
        a.key - b.key,
    )
    .map(({ m }) => m);
}

export function computePosition(type: AssetType, movements: readonly AssetMovement[]): Position {
  const f = priceFactor(type);
  let q = dec("0");
  let k = dec("0");
  let realised = dec("0");
  let releasedTotal = dec("0");
  let deposits = dec("0");
  let netIncome = dec("0");
  let accrued = dec("0");
  let withheld = dec("0");
  const steps: PositionStep[] = [];

  const snapshot = (): PositionState => ({
    quantity: toDecimalString(q),
    totalCost: toDecimalString(k),
    averagePrice: toDecimalString(q.isZero() ? q : k.div(q).div(f)),
    realisedGain: toDecimalString(realised),
    costReleased: toDecimalString(releasedTotal),
    netDeposits: toDecimalString(deposits),
    netIncome: toDecimalString(netIncome),
    accruedIncome: toDecimalString(accrued),
    taxWithheld: toDecimalString(withheld),
  });

  for (const m of processingOrder(movements)) {
    if (m.type === "split") {
      if (q.isZero()) throw new NothingHeldError(m.date, m.id);
      // Brokers credit whole units of 1e-8 and pay the rest in cash (recorded as a sell).
      q = q.times(dec(m.splitNew)).div(dec(m.splitOld)).toDecimalPlaces(8, ROUND_DOWN);
    } else if (isIncome(m)) {
      const x = dec(m.fxRate);
      const w = dec(m.taxWithheld);
      netIncome = netIncome.plus(dec(m.grossAmount).minus(w).div(x));
      withheld = withheld.plus(w.div(x));
    } else {
      const n = dec(m.quantity);
      const x = dec(m.fxRate);
      const c = dec(m.fees);
      const gross = n.times(dec(m.price)).times(f).div(x);
      const accruedEur = m.accruedInterest ? dec(m.accruedInterest).div(x) : dec("0");
      if (m.type === "buy") {
        const cost = gross.plus(c);
        k = k.plus(cost);
        q = q.plus(n);
        deposits = deposits.plus(cost);
        accrued = accrued.minus(accruedEur);
      } else {
        if (n.greaterThan(q)) {
          throw new NegativeQuantityError(m.date, m.id, toDecimalString(q));
        }
        const proceeds = gross.minus(c);
        // Closing the whole position releases all of K, so no rounding residue is left behind.
        const released = n.equals(q) ? k : k.div(q).times(n);
        realised = realised.plus(proceeds.minus(released));
        releasedTotal = releasedTotal.plus(released);
        k = k.minus(released);
        q = q.minus(n);
        deposits = deposits.minus(proceeds);
        accrued = accrued.plus(accruedEur);
      }
    }
    steps.push({ movementId: m.id, ...snapshot() });
  }
  return { state: snapshot(), steps };
}

/** Income received (net income + accrued) of the movements dated in [from, to], EUR. */
export function incomeBetween(
  movements: readonly AssetMovement[],
  from: string,
  to: string,
): DecimalString {
  let total = dec("0");
  for (const m of movements) {
    if (m.date < from || m.date > to) continue;
    if (isIncome(m)) {
      total = total.plus(dec(m.grossAmount).minus(dec(m.taxWithheld)).div(dec(m.fxRate)));
    } else if (m.type !== "split" && m.accruedInterest) {
      const a = dec(m.accruedInterest).div(dec(m.fxRate));
      total = m.type === "buy" ? total.minus(a) : total.plus(a);
    }
  }
  return toDecimalString(total);
}

export interface Valuation {
  /** q · price · f / fxNow, EUR. */
  readonly value: DecimalString;
  /** V − K. */
  readonly gain: DecimalString;
  /** gain / K as a fraction; 0 when K is 0. */
  readonly gainPercent: DecimalString;
}

export function valuePosition(
  type: AssetType,
  state: Pick<PositionState, "quantity" | "totalCost">,
  price: DecimalString,
  fxRate: DecimalString,
): Valuation {
  const value = dec(state.quantity).times(dec(price)).times(priceFactor(type)).div(dec(fxRate));
  const cost = dec(state.totalCost);
  const gain = value.minus(cost);
  return {
    value: toDecimalString(value),
    gain: toDecimalString(gain),
    gainPercent: toDecimalString(cost.isZero() ? cost : gain.div(cost)),
  };
}

export interface Totals {
  readonly value: DecimalString;
  readonly investedCapital: DecimalString;
  readonly gain: DecimalString;
  readonly gainPercent: DecimalString;
  readonly netDeposits: DecimalString;
  readonly realisedGain: DecimalString;
  /** Net income + accrued income. */
  readonly incomeReceived: DecimalString;
  /** Tax movements + tax withheld on income. */
  readonly taxesPaid: DecimalString;
  /** V − net deposits + income received (domain.md "Total gain and simple return"). */
  readonly totalGain: DecimalString;
  /** Total gain over net deposits; null when they are 0 or less. */
  readonly totalGainPercent: DecimalString | null;
  /** Realised gain over the cost of what was sold; null when nothing was sold. */
  readonly realisedPercent: DecimalString | null;
}

/** Headline numbers summed over positions (domain.md, "Headline numbers"). */
export function totals(
  positions: readonly { state: PositionState; valuation: Pick<Valuation, "value"> }[],
  taxes: readonly Pick<TaxPayment, "amount">[] = [],
): Totals {
  let value = dec("0");
  let invested = dec("0");
  let deposits = dec("0");
  let realised = dec("0");
  let released = dec("0");
  let income = dec("0");
  let taxesPaid = dec("0");
  for (const p of positions) {
    value = value.plus(dec(p.valuation.value));
    invested = invested.plus(dec(p.state.totalCost));
    deposits = deposits.plus(dec(p.state.netDeposits));
    realised = realised.plus(dec(p.state.realisedGain));
    released = released.plus(dec(p.state.costReleased));
    income = income.plus(dec(p.state.netIncome)).plus(dec(p.state.accruedIncome));
    taxesPaid = taxesPaid.plus(dec(p.state.taxWithheld));
  }
  for (const t of taxes) taxesPaid = taxesPaid.plus(dec(t.amount));
  const gain = value.minus(invested);
  const total = value.minus(deposits).plus(income);
  return {
    value: toDecimalString(value),
    investedCapital: toDecimalString(invested),
    gain: toDecimalString(gain),
    gainPercent: toDecimalString(invested.isZero() ? invested : gain.div(invested)),
    netDeposits: toDecimalString(deposits),
    realisedGain: toDecimalString(realised),
    incomeReceived: toDecimalString(income),
    taxesPaid: toDecimalString(taxesPaid),
    totalGain: toDecimalString(total),
    totalGainPercent: deposits.greaterThan(0) ? toDecimalString(total.div(deposits)) : null,
    realisedPercent: released.isZero() ? null : toDecimalString(realised.div(released)),
  };
}

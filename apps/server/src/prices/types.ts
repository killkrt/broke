import type { DecimalString } from "@broke/domain";
import type { AssetType, PriceProviderId } from "../db/schema.ts";

/** One daily close; `date` is the exchange's local date. */
export interface DailyBar {
  readonly date: string;
  readonly close: DecimalString;
}

/** One intraday bar of the last session; `at` is an ISO 8601 UTC instant. */
export interface IntradayBar {
  readonly at: string;
  readonly price: DecimalString;
}

export interface Quote {
  readonly price: DecimalString;
  /** When the price was traded (ISO UTC); about 15 minutes before it is received. */
  readonly asOf: string;
  /** Bars of the last session when the source sent them along with the price. */
  readonly bars?: readonly IntradayBar[];
}

/**
 * A source of prices for assets bound to it (guardrail 3). `key` is the provider's own identifier
 * stored in assets.price_key. Search lives in AssetSearch, which combines several providers.
 */
export interface PriceProvider {
  readonly id: Exclude<PriceProviderId, "manual">;
  /** Daily closes from `from` (inclusive) to today, oldest first. */
  daily(key: string, from: string): Promise<DailyBar[]>;
  /** Bars of the last session, oldest first; empty when the provider has none for this asset. */
  intraday(key: string): Promise<IntradayBar[]>;
  /** Most recent price, or null when the provider has nothing for this key. */
  latest(key: string): Promise<Quote | null>;
}

/** A candidate asset found by search, ready to be created. */
export interface AssetCandidate {
  readonly name: string;
  readonly type: AssetType | null;
  readonly isins: readonly string[];
  readonly ticker: string | null;
  readonly exchange: string | null;
  readonly currency: string | null;
  /** Where prices would come from; null when no provider covers it (manual price). */
  readonly provider: Exclude<PriceProviderId, "manual"> | null;
  readonly priceKey: string | null;
  /** Last price seen while resolving, to help the user recognise the security. */
  readonly lastPrice: DecimalString | null;
  /** Bonds: what the data sources say, to prefill the form (the user confirms or corrects it). */
  readonly bond?: {
    readonly government: boolean;
    readonly couponRate: DecimalString | null;
    readonly maturityDate: string | null;
    readonly couponFrequency: 1 | 2 | 4 | 12 | null;
  };
}

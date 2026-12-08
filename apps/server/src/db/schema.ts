import type { Generated } from "kysely";

/** Kysely table types. One interface per table; keep in step with migrations. Decimals are TEXT. */
export interface MetaTable {
  key: string;
  value: string;
}

export interface UsersTable {
  id: Generated<number>;
  username: string;
  display_name: string;
  password_hash: string;
  is_admin: Generated<number>;
  /** Benchmark of the Total. */
  benchmark_asset_id: Generated<number | null>;
  /** Language of the interface (D34); null follows the device. */
  language: Generated<Language | null>;
  created_at: string;
}

export type Language = "it" | "en";

export type SessionClient = "web" | "ios";

export interface SessionsTable {
  id: Generated<number>;
  user_id: number;
  token_hash: string;
  client: SessionClient;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
}

export interface PortfoliosTable {
  id: Generated<number>;
  owner_id: number;
  name: string;
  benchmark_asset_id: Generated<number | null>;
  /** Order chosen by the user, from 0; ties broken by id. */
  position: Generated<number>;
  created_at: string;
}

export type AssetType = "stock" | "etf" | "etc_etn" | "bond" | "crypto";
export type TaxClass = "standard" | "government";
export type PriceProviderId = "borsa_italiana" | "onvista" | "manual";

export interface AssetsTable {
  id: Generated<number>;
  owner_id: number | null;
  type: AssetType;
  name: string;
  ticker: string | null;
  exchange: string | null;
  quote_currency: string;
  tax_class: TaxClass;
  maturity_date: string | null;
  coupon_rate: string | null;
  coupon_frequency: number | null;
  price_provider: PriceProviderId;
  price_key: string | null;
  /** 1: only a benchmark (an index, or a security nobody has added to hold), hidden elsewhere (D18). */
  compare_only: Generated<number>;
  created_at: string;
}

export interface AssetIsinsTable {
  asset_id: number;
  isin: string;
}

export type MovementType = "buy" | "sell" | "redemption" | "dividend" | "coupon" | "split" | "tax";
export type TaxKind = "capital_gain" | "withholding" | "stamp_duty" | "other";

export interface MovementsTable {
  id: Generated<number>;
  portfolio_id: number;
  asset_id: number | null;
  type: MovementType;
  date: string;
  currency: string;
  fx_rate: string;
  quantity: string | null;
  price: string | null;
  fees: string | null;
  accrued_interest: string | null;
  gross_amount: string | null;
  tax_withheld: string | null;
  split_new: string | null;
  split_old: string | null;
  tax_kind: TaxKind | null;
  amount: string | null;
  broker: string | null;
  note: string | null;
  /** The row of a broker's file it was imported from (domain.md "CSV import"). */
  import_key: Generated<string | null>;
  generated: Generated<number>;
  created_at: string;
  updated_at: string;
}

export interface DailyPricesTable {
  asset_id: number;
  date: string;
  close: string;
}

export interface LatestPricesTable {
  asset_id: number;
  price: string;
  as_of: string;
  fetched_at: string;
}

export interface FxRatesTable {
  currency: string;
  date: string;
  rate: string;
}

/** The ECB's euro short-term rate (migration 0014): the risk-free rate of the statistics. */
export interface RiskFreeRatesTable {
  date: string;
  /** Percent per year; it has been negative. */
  rate: string;
}

export interface RedemptionDismissalsTable {
  portfolio_id: number;
  asset_id: number;
  created_at: string;
}

export interface AssetProfilesTable {
  asset_id: number;
  as_of: string | null;
  fetched_at: string;
}

export interface AssetCountriesTable {
  asset_id: number;
  country: string;
  percent: string;
}

export interface AssetMixTable {
  asset_id: number;
  class: "equity" | "bond" | "cash" | "commodity" | "other";
  percent: string;
}

export interface AssetSectorsTable {
  asset_id: number;
  sector:
    | "technology"
    | "financials"
    | "consumer"
    | "industrials"
    | "health_care"
    | "energy"
    | "materials"
    | "utilities"
    | "real_estate"
    | "cash"
    | "other";
  percent: string;
}

export interface AssetClassChoicesTable {
  owner_id: number;
  asset_id: number;
  class: "equity" | "bond" | "commodity" | "crypto" | "cash" | "other";
}

export interface ImportAliasesTable {
  owner_id: number;
  security_key: string;
  asset_id: number;
}

export interface ImportPresetsTable {
  id: Generated<number>;
  owner_id: number;
  name: string;
  broker: string | null;
  /** JSON of the domain's ImportMapping. */
  mapping: string;
  updated_at: string;
}

export type CashMovementType = "correction" | "transfer";

export interface CashAccountsTable {
  id: Generated<number>;
  owner_id: number;
  name: string;
  created_at: string;
}

export interface CashMovementsTable {
  id: Generated<number>;
  owner_id: number;
  type: CashMovementType;
  date: string;
  /** Correction: the signed difference, never 0. Transfer: > 0, from account_id to to_account_id. */
  amount: string;
  account_id: number;
  to_account_id: number | null;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface GoalsTable {
  id: Generated<number>;
  owner_id: number;
  name: string;
  target: string | null;
  created_at: string;
}

export interface CashLocksTable {
  owner_id: number;
  goal_id: number;
  account_id: number;
  amount: string;
}

export type PlanState = "active" | "closed";

/** Savings plans (migration 0013, domain.md "Savings plan (PAC)"). */
export interface PlansTable {
  id: Generated<number>;
  owner_id: number;
  portfolio_id: number;
  state: PlanState;
  /** EUR, > 0. */
  target: string;
  target_date: string;
  /** EUR, > 0; null without a budget. */
  budget: string | null;
  created_on: string;
  closed_on: string | null;
  /** YYYY-MM: the last month recorded in plan_months. */
  recorded_through: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlanClassesTable {
  id: Generated<number>;
  owner_id: number;
  plan_id: number;
  name: string;
  /** Percent, 0 exactly when retired. */
  weight: string;
  retired: number;
  position: number;
}

export interface PlanSecuritiesTable {
  id: Generated<number>;
  owner_id: number;
  plan_id: number;
  class_id: number;
  asset_id: number;
  /** Percent of the class, 0 exactly when retired. */
  share: string;
  fractional: number;
  retired: number;
  position: number;
}

export interface PlanLinksTable {
  owner_id: number;
  plan_id: number;
  portfolio_id: number;
  movement_id: number;
}

export interface PlanMonthsTable {
  owner_id: number;
  plan_id: number;
  /** YYYY-MM */
  month: string;
  asset_id: number;
  class_id: number | null;
  class_name: string;
  asked_units: string;
  /** EUR per unit on the month's last day; null when there was none. */
  price: string | null;
  asked_amount: string;
}

export interface Database {
  meta: MetaTable;
  users: UsersTable;
  sessions: SessionsTable;
  portfolios: PortfoliosTable;
  assets: AssetsTable;
  asset_isins: AssetIsinsTable;
  movements: MovementsTable;
  daily_prices: DailyPricesTable;
  latest_prices: LatestPricesTable;
  fx_rates: FxRatesTable;
  risk_free_rates: RiskFreeRatesTable;
  redemption_dismissals: RedemptionDismissalsTable;
  asset_profiles: AssetProfilesTable;
  asset_countries: AssetCountriesTable;
  asset_mix: AssetMixTable;
  asset_sectors: AssetSectorsTable;
  asset_class_choices: AssetClassChoicesTable;
  import_aliases: ImportAliasesTable;
  import_presets: ImportPresetsTable;
  cash_accounts: CashAccountsTable;
  cash_movements: CashMovementsTable;
  goals: GoalsTable;
  cash_locks: CashLocksTable;
  plans: PlansTable;
  plan_classes: PlanClassesTable;
  plan_securities: PlanSecuritiesTable;
  plan_links: PlanLinksTable;
  plan_months: PlanMonthsTable;
}

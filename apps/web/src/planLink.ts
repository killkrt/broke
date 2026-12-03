import type { Schemas } from "./api/client.ts";
import type { Movement } from "./queries.ts";

/*
 * Links between movements and a portfolio's active savings plan (design.md "Linking movements";
 * domain.md "Savings plan (PAC)", Link). Pure, so the rules are tested without a page.
 */

export type LinkResult = Schemas["LinkResult"];
/** The server's reasons, plus one of the page's own: the portfolio has no active plan. */
export type LinkRefusalCode = LinkResult["refused"][number]["code"] | "no_plan";

/** Active plan of each portfolio that has one. */
export type ActivePlans = ReadonlyMap<number, number>;

/** "linked" / "not_linked" to the active plan of the movement's portfolio. */
export type LinkState = "linked" | "not_linked";
export const LINK_STATES: readonly LinkState[] = ["linked", "not_linked"];

/** Linked to the active plan of its portfolio (links to closed plans do not count). */
export function isLinked(
  m: Pick<Movement, "portfolioId" | "planIds">,
  plans: ActivePlans,
): boolean {
  const plan = plans.get(m.portfolioId);
  return plan !== undefined && m.planIds.includes(plan);
}

/** Only a buy or a sell of a security of the plan (retired ones included) can be linked. */
export function canLink(
  type: Movement["type"],
  assetId: number | null | undefined,
  planAssets: ReadonlySet<number> | null,
): boolean {
  return (
    (type === "buy" || type === "sell") &&
    assetId !== null &&
    assetId !== undefined &&
    planAssets?.has(assetId) === true
  );
}

/**
 * Whether saving drops the links the movement has (domain.md "Changes that touch the links"): it
 * moves to another portfolio, changes asset or becomes neither a buy nor a sell.
 */
export function dropsLinks(
  before: Pick<Movement, "portfolioId" | "assetId" | "planIds"> | null | undefined,
  after: { type: Movement["type"]; portfolioId: number | null; assetId: number | null },
): boolean {
  if (!before || before.planIds.length === 0) return false;
  return (
    before.portfolioId !== after.portfolioId ||
    before.assetId !== after.assetId ||
    (after.type !== "buy" && after.type !== "sell")
  );
}

/** The selected movements by the active plan of their portfolio; the others have none. */
export function byPlan(
  movements: readonly Pick<Movement, "id" | "portfolioId">[],
  plans: ActivePlans,
): { groups: Map<number, number[]>; noPlan: number[] } {
  const groups = new Map<number, number[]>();
  const noPlan: number[] = [];
  for (const m of movements) {
    const plan = plans.get(m.portfolioId);
    if (plan === undefined) noPlan.push(m.id);
    else groups.set(plan, [...(groups.get(plan) ?? []), m.id]);
  }
  return { groups, noPlan };
}

/** What a link or unlink did, over every plan asked, for the message. */
export interface LinkOutcome {
  linked: boolean;
  changed: number;
  unchanged: number;
  /** Count of the movements left out, by reason, in a fixed order. */
  refused: [LinkRefusalCode, number][];
}

const REASONS: readonly LinkRefusalCode[] = [
  "not_a_trade",
  "not_in_plan",
  "other_portfolio",
  "no_plan",
];

export function linkOutcome(
  linked: boolean,
  results: readonly LinkResult[],
  noPlan: readonly number[],
): LinkOutcome {
  const counts = new Map<LinkRefusalCode, number>();
  const add = (code: LinkRefusalCode, n: number) => counts.set(code, (counts.get(code) ?? 0) + n);
  for (const r of results) for (const x of r.refused) add(x.code, 1);
  // Unlinking a movement of a portfolio without a plan changes nothing: it was not linked.
  if (linked && noPlan.length > 0) add("no_plan", noPlan.length);
  return {
    linked,
    changed: results.reduce((s, r) => s + r.changed, 0),
    unchanged: results.reduce((s, r) => s + r.unchanged, 0) + (linked ? 0 : noPlan.length),
    refused: REASONS.flatMap((c) => {
      const n = counts.get(c);
      return n ? [[c, n] as [LinkRefusalCode, number]] : [];
    }),
  };
}

/** The filters the plan adds to Movimenti; empty lists keep everything. */
export interface PlanFilter {
  links?: readonly LinkState[] | undefined;
  /** "2026-12" */
  months?: readonly string[] | undefined;
  assetIds?: readonly number[] | undefined;
}

export function matchesPlanFilter(m: Movement, f: PlanFilter, plans: ActivePlans): boolean {
  if (f.months?.length && !f.months.includes(m.date.slice(0, 7))) return false;
  if (f.assetIds?.length && (m.assetId === null || !f.assetIds.includes(m.assetId))) return false;
  if (f.links?.length === 1) {
    return (f.links[0] === "linked") === isLinked(m, plans);
  }
  return true;
}

/**
 * The filters given in the address of Movimenti (the plan's note on purchases not linked):
 * `?portafoglio=3&piano=non-collegati&mese=2026-12&titoli=7,9`. Null when there are none. The
 * note counts buys, so a month of a plan keeps the buys only.
 */
export function filterFromSearch(search: URLSearchParams): {
  portfolioIds?: number[];
  types?: Movement["type"][];
  links?: LinkState[];
  months?: string[];
  assetIds?: number[];
} | null {
  const portfolio = Number(search.get("portafoglio"));
  const plan = search.get("piano");
  const month = search.get("mese");
  const assets = (search.get("titoli") ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  const links: LinkState[] | undefined =
    plan === "non-collegati" ? ["not_linked"] : plan === "collegati" ? ["linked"] : undefined;
  const months = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? [month] : undefined;
  const out = {
    ...(Number.isInteger(portfolio) && portfolio > 0 ? { portfolioIds: [portfolio] } : {}),
    ...(links ? { links } : {}),
    ...(months ? { months } : {}),
    ...(assets.length ? { assetIds: assets } : {}),
    ...(links?.[0] === "not_linked" && months ? { types: ["buy" as const] } : {}),
  };
  return Object.keys(out).length > 0 ? out : null;
}

/** Address parameters read by filterFromSearch, removed once read. */
export const FILTER_PARAMS = ["portafoglio", "piano", "mese", "titoli"] as const;

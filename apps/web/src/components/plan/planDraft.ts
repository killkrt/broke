import { type DecimalString, dec, toDecimalString } from "@broke/domain";
import type { Schemas } from "../../api/client.ts";
import { parseMoney, parseUserDecimal, toInputText } from "../../format.ts";

/**
 * The plan form's state and its checks (design.md "Plan form", domain.md "Savings plan (PAC)":
 * entities, "Removing a security or a class"). Pure, so the sums and what a removal does are
 * tested without a browser. Every number is a decimal string; none goes through a float.
 */

type Plan = Schemas["Plan"];
type Body = Schemas["PlanBodyInput"];
export type AssetType = Schemas["AssetType"];

export interface DraftSecurity {
  /** Stable React key, also for a security not saved yet. */
  readonly key: string;
  /** The saved security's id (its links follow it); null for one added here. */
  readonly id: number | null;
  readonly assetId: number;
  readonly name: string;
  readonly ticker: string | null;
  readonly isin: string | null;
  readonly type: AssetType;
  /** The share of the class as typed, in the language's format; empty when retired. */
  readonly share: string;
  readonly fractional: boolean;
  /** Linked movements: a security with some is retired when removed, not removed. */
  readonly linked: number;
  /** Retired, or taken out here while it has links: retired as long as its share stays empty. */
  readonly parked: boolean;
}

export interface DraftClass {
  readonly key: string;
  readonly id: number | null;
  readonly name: string;
  /** The weight as typed; empty when retired. */
  readonly weight: string;
  readonly securities: readonly DraftSecurity[];
}

export interface Draft {
  readonly target: string;
  readonly targetDate: string;
  readonly budget: string;
  readonly classes: readonly DraftClass[];
}

let counter = 0;
export const newKey = (): string => `k${++counter}`;

/** A new plan starts with these classes (concept), named in the user's language. */
export function newDraft(classNames: readonly string[]): Draft {
  return {
    target: "",
    targetDate: "",
    budget: "",
    classes: classNames.map((name) => ({
      key: newKey(),
      id: null,
      name,
      weight: "",
      securities: [],
    })),
  };
}

/** A percent of the server ("65", "0") as the user would type it; empty for 0 (retired). */
const percentText = (v: DecimalString) => (dec(v).isZero() ? "" : toInputText(v));

export function draftFromPlan(plan: Plan): Draft {
  return {
    target: toInputText(plan.target),
    targetDate: plan.targetDate,
    budget: plan.budget === null ? "" : toInputText(plan.budget),
    classes: plan.classes.map((c) => ({
      key: newKey(),
      id: c.id,
      name: c.name,
      weight: c.retired ? "" : percentText(c.weight),
      securities: plan.securities
        .filter((x) => x.classId === c.id)
        .map((x) => ({
          key: newKey(),
          id: x.id,
          assetId: x.assetId,
          name: x.name,
          ticker: x.ticker,
          isin: x.isin,
          type: x.assetType,
          share: x.retired ? "" : percentText(x.share),
          fractional: x.fractional,
          linked: x.linked,
          parked: x.retired,
        })),
    })),
  };
}

export function securityFromAsset(a: Schemas["Asset"]): DraftSecurity {
  return {
    key: newKey(),
    id: null,
    assetId: a.id,
    name: a.name,
    ticker: a.ticker,
    isin: a.isins[0] ?? null,
    type: a.type,
    share: "",
    fractional: false,
    linked: 0,
    parked: false,
  };
}

// ---------- Retired ----------

export const isRetired = (x: DraftSecurity): boolean => x.parked && x.share.trim() === "";

/** A class is retired when all its securities are, and it has no weight typed. */
export const isClassRetired = (c: DraftClass): boolean =>
  c.securities.length > 0 && c.securities.every(isRetired) && c.weight.trim() === "";

// ---------- Percentages ----------

export type PercentError = "invalid" | "range" | "decimals";

/** A weight or share: `> 0`, `≤ 100`, up to 2 decimals (domain.md). Null when empty. */
export function parsePercent(
  text: string,
): { value: DecimalString } | { error: PercentError } | null {
  if (text.trim() === "") return null;
  const v = parseUserDecimal(text.replace(/%\s*$/, ""));
  if (v === null) return { error: "invalid" };
  const d = dec(v);
  if (d.lte(0) || d.gt(100)) return { error: "range" };
  if (d.decimalPlaces() > 2) return { error: "decimals" };
  return { value: v };
}

const percentValue = (text: string): DecimalString | null => {
  const p = parsePercent(text);
  return p && "value" in p ? p.value : null;
};

export type SumKind = "ok" | "missing" | "over";

export interface SumState {
  readonly kind: SumKind;
  /** The sum, in percent. */
  readonly sum: DecimalString;
  /** How far from 100, in percent points, without sign. */
  readonly gap: DecimalString;
}

/** The sum of typed percentages against 100 (a field not readable yet counts 0). */
export function sumState(texts: readonly string[]): SumState {
  const total = texts.reduce((s, t) => s.plus(dec(percentValue(t) ?? "0")), dec("0"));
  const gap = dec("100").minus(total);
  return {
    kind: gap.isZero() ? "ok" : gap.isPositive() ? "missing" : "over",
    sum: toDecimalString(total),
    gap: toDecimalString(gap.abs()),
  };
}

export const activeClasses = (d: Draft): DraftClass[] =>
  d.classes.filter((c) => !isClassRetired(c));
export const activeSecurities = (c: DraftClass): DraftSecurity[] =>
  c.securities.filter((x) => !isRetired(x));

/** Sum of the weights of the active classes. */
export const classesSum = (d: Draft): SumState => sumState(activeClasses(d).map((c) => c.weight));

/** Sum of the shares of a class's active securities; null for a retired class. */
export const sharesSum = (c: DraftClass): SumState | null =>
  isClassRetired(c) ? null : sumState(activeSecurities(c).map((x) => x.share));

/** Save is possible only once every sum is 100% (design.md). */
export function sumsOk(d: Draft): boolean {
  const active = activeClasses(d);
  return (
    active.length > 0 &&
    classesSum(d).kind === "ok" &&
    active.every((c) => activeSecurities(c).length > 0 && sharesSum(c)?.kind === "ok")
  );
}

/** Each active security's target weight `t_i = w_c · s_i`, as a fraction, in the plan's order. */
export function targetWeights(
  d: Draft,
): { key: string; name: string; className: string; weight: DecimalString }[] {
  return activeClasses(d).flatMap((c) => {
    const w = dec(percentValue(c.weight) ?? "0");
    return activeSecurities(c).map((x) => ({
      key: x.key,
      name: x.name,
      className: c.name,
      weight: toDecimalString(w.times(dec(percentValue(x.share) ?? "0")).div(10000)),
    }));
  });
}

// ---------- Field errors ----------

/** What is wrong with the form, field by field: i18n keys under `planForm.errors`. */
export interface DraftErrors {
  target: string | null;
  targetDate: string | null;
  budget: string | null;
  classes: Map<string, { name: string | null; weight: string | null; empty: string | null }>;
  shares: Map<string, string | null>;
}

const percentMessage = (e: PercentError) =>
  e === "range" ? "percentRange" : e === "decimals" ? "percentDecimals" : "percentInvalid";

/** `originalDate`: the saved target date, which may stay as it is even when past (domain.md). */
export function draftErrors(d: Draft, today: string, originalDate: string | null): DraftErrors {
  const money = (text: string) => {
    const v = parseMoney(text);
    return v !== null && dec(v).gt(0);
  };
  const classes = new Map<
    string,
    { name: string | null; weight: string | null; empty: string | null }
  >();
  const shares = new Map<string, string | null>();
  for (const c of d.classes) {
    const retired = isClassRetired(c);
    const w = parsePercent(c.weight);
    const active = activeSecurities(c);
    classes.set(c.key, {
      name: c.name.trim() === "" ? "nameRequired" : null,
      weight: retired
        ? null
        : w === null
          ? "weightRequired"
          : "error" in w
            ? percentMessage(w.error)
            : null,
      empty: retired
        ? null
        : c.securities.length === 0
          ? "classEmpty"
          : active.length === 0
            ? "classAllRetired"
            : null,
    });
    for (const x of c.securities) {
      const p = parsePercent(x.share);
      shares.set(
        x.key,
        isRetired(x)
          ? null
          : p === null
            ? "shareRequired"
            : "error" in p
              ? percentMessage(p.error)
              : null,
      );
    }
  }
  return {
    target: d.target.trim() === "" ? "targetRequired" : money(d.target) ? null : "amountInvalid",
    targetDate:
      d.targetDate === ""
        ? "dateRequired"
        : d.targetDate < today && d.targetDate !== originalDate
          ? "datePast"
          : null,
    budget: d.budget.trim() === "" || money(d.budget) ? null : "amountInvalid",
    classes,
    shares,
  };
}

export function hasErrors(e: DraftErrors): boolean {
  return (
    e.target !== null ||
    e.targetDate !== null ||
    e.budget !== null ||
    [...e.classes.values()].some((c) => c.name || c.weight || c.empty) ||
    [...e.shares.values()].some((s) => s !== null)
  );
}

// ---------- Changes ----------

const mapClass = (d: Draft, key: string, f: (c: DraftClass) => DraftClass | null): Draft => ({
  ...d,
  classes: d.classes.flatMap((c) => {
    if (c.key !== key) return [c];
    const next = f(c);
    return next ? [next] : [];
  }),
});

/**
 * Takes a security out: one with linked movements is retired in its place (share emptied), one
 * without is dropped (domain.md). When the class is left with retired securities only, it is
 * retired too (weight emptied).
 */
export function removeSecurity(d: Draft, classKey: string, key: string): Draft {
  return mapClass(d, classKey, (c) => {
    const securities = c.securities.flatMap((x) =>
      x.key !== key
        ? [x]
        : x.id !== null && x.linked > 0
          ? [{ ...x, share: "", parked: true }]
          : [],
    );
    const allRetired = securities.length > 0 && securities.every(isRetired);
    return { ...c, securities, weight: allRetired ? "" : c.weight };
  });
}

/** Whether the remove button of a security does anything (a retired one with links stays). */
export const canRemoveSecurity = (x: DraftSecurity): boolean => !(isRetired(x) && x.linked > 0);

/**
 * Takes a class out: its securities with links stay retired and the class with them (weight
 * emptied); without any, the class goes.
 */
export function removeClass(d: Draft, classKey: string): Draft {
  return mapClass(d, classKey, (c) => {
    const kept = c.securities
      .filter((x) => x.id !== null && x.linked > 0)
      .map((x) => ({ ...x, share: "", parked: true }));
    return kept.length === 0 ? null : { ...c, weight: "", securities: kept };
  });
}

export const canRemoveClass = (c: DraftClass): boolean =>
  !(c.securities.length > 0 && c.securities.every((x) => isRetired(x) && x.linked > 0));

/** Moves a security to the end of another class ("Sposta in…"); it keeps its id and links. */
export function moveSecurity(d: Draft, fromKey: string, key: string, toKey: string): Draft {
  const from = d.classes.find((c) => c.key === fromKey);
  const x = from?.securities.find((s) => s.key === key);
  if (!x || fromKey === toKey) return d;
  return {
    ...d,
    classes: d.classes.map((c) =>
      c.key === fromKey
        ? { ...c, securities: c.securities.filter((s) => s.key !== key) }
        : c.key === toKey
          ? { ...c, securities: [...c.securities, x] }
          : c,
    ),
  };
}

export function moveClass(d: Draft, from: number, to: number): Draft {
  const classes = [...d.classes];
  const [c] = classes.splice(from, 1);
  if (c) classes.splice(to, 0, c);
  return { ...d, classes };
}

// ---------- Saving ----------

/** The body of the request: the whole definition in the form's order (api, PlanBody). */
export function toBody(d: Draft): Body {
  return {
    target: parseMoney(d.target) ?? d.target,
    targetDate: d.targetDate,
    budget: d.budget.trim() === "" ? null : (parseMoney(d.budget) ?? d.budget),
    classes: d.classes.map((c) => ({
      id: c.id,
      name: c.name.trim(),
      weight: isClassRetired(c) ? null : (percentValue(c.weight) ?? c.weight),
      securities: c.securities.map((x) => ({
        id: x.id,
        assetId: x.assetId,
        share: isRetired(x) ? null : (percentValue(x.share) ?? x.share),
        fractional: x.fractional,
      })),
    })),
  };
}

/**
 * Whether saving would retire or remove something saved: a security or class left out, or a
 * security that becomes retired. Then the form asks the server (dry run) and confirms first.
 */
export function takesSomethingOut(plan: Plan, d: Draft): boolean {
  const securities = new Map(d.classes.flatMap((c) => c.securities).map((x) => [x.id, x]));
  const classes = new Set(d.classes.map((c) => c.id));
  return (
    plan.securities.some((x) => {
      const now = securities.get(x.id);
      return !now || (!x.retired && isRetired(now));
    }) || plan.classes.some((c) => !classes.has(c.id))
  );
}

/** The confirmation's lists, by name, from the dry run's answer. */
export function removalLists(
  plan: Plan,
  outcome: Pick<Schemas["PlanUpdate"], "retired" | "removed">,
): {
  retired: string[];
  removed: string[];
  retiredClasses: string[];
  removedClasses: string[];
} {
  const name = (assetId: number) => plan.securities.find((x) => x.assetId === assetId)?.name ?? "";
  return {
    retired: outcome.retired.securities.map((x) => name(x.assetId)),
    removed: outcome.removed.securities.map((x) => name(x.assetId)),
    retiredClasses: outcome.retired.classes.map((c) => c.name),
    removedClasses: outcome.removed.classes.map((c) => c.name),
  };
}

// ---------- Server refusals ----------

export interface ServerFieldError {
  readonly code: string;
  readonly field: "targetDate" | "classes" | "class" | "security" | null;
  readonly classKey: string | null;
  readonly securityKey: string | null;
}

/**
 * Where a refusal of the server belongs in the form. `details.class` and `details.security` are
 * indices in the body, which follows the form's order.
 */
export function placeServerError(
  d: Draft,
  code: string,
  details: Record<string, string | number>,
): ServerFieldError {
  const ci = typeof details.class === "number" ? details.class : null;
  const si = typeof details.security === "number" ? details.security : null;
  const c = ci === null ? undefined : d.classes[ci];
  const x = c && si !== null ? c.securities[si] : undefined;
  const base = { code, classKey: c?.key ?? null, securityKey: x?.key ?? null };
  if (code === "plan_target_date_past") return { ...base, field: "targetDate" };
  if (code === "plan_weights_sum" || code === "plan_no_class") return { ...base, field: "classes" };
  if (x) return { ...base, field: "security" };
  if (c) return { ...base, field: "class" };
  return { ...base, field: null };
}

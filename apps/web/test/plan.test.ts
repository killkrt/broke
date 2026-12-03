import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { StateChip } from "../src/components/plan/common.tsx";
import { PlanAllocationCard } from "../src/components/plan/PlanAllocationCard.tsx";
import { PlanCardView } from "../src/components/plan/PlanCard.tsx";
import { PlanHeadline } from "../src/components/plan/PlanHeadline.tsx";
import { PurchasesCard } from "../src/components/plan/PurchasesCard.tsx";
import { ThisMonthCard } from "../src/components/plan/ThisMonthCard.tsx";
import { setFormatLanguage } from "../src/format.ts";
import i18n from "../src/i18n/index.ts";
import type { Plan, PlanSummary } from "../src/planQueries.ts";
import { planRoute } from "../src/planQueries.ts";
import exampleS from "./fixtures/plan-s.json" with { type: "json" };

/**
 * The plan's page and card on Example S (domain.md), as the API answered it on 2026-12-03 with the
 * invented inputs (one buy of Equity this month left unlinked, which changes no figure).
 */

const plan = exampleS as Plan;
const clone = (): Plan => structuredClone(plan);

function render<P extends object>(component: FunctionComponent<P>, props: P): string {
  return renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(component as FunctionComponent<object>, props)),
  );
}

/** The text a person reads: tags out, entities and Intl's narrow spaces as plain ones. */
function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&")
    .replace(/[  ]/g, " ")
    .replace(/\s+/g, " ");
}

const hrefs = (html: string) =>
  [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]?.replaceAll("&amp;", "&"));

const summary = (over: Partial<PlanSummary> = {}): PlanSummary => ({
  id: plan.id,
  portfolioId: plan.portfolioId,
  state: "active",
  target: plan.target,
  targetDate: plan.targetDate,
  budget: plan.budget,
  createdOn: plan.createdOn,
  closedOn: null,
  date: plan.figures.date,
  deposited: plan.figures.deposited,
  value: plan.figures.value,
  gain: plan.figures.gain,
  progress: plan.figures.progress,
  reached: false,
  late: false,
  proposed: plan.figures.thisMonth?.proposed ?? null,
  notLinked: plan.figures.thisMonth?.notLinked ?? null,
  ...over,
});

const closedSummary = summary({
  id: 99,
  state: "closed",
  closedOn: "2026-11-02",
  proposed: null,
  notLinked: null,
});

afterEach(async () => {
  await i18n.changeLanguage("it");
  setFormatLanguage("it");
});

describe("plan headline (Example S)", () => {
  it("shows value, deposited of the target, gain, progress and months left", () => {
    const out = text(render(PlanHeadline, { plan }));
    expect(out).toContain("22.409 ,50 €");
    expect(out).toContain("21.322,40 € di 40.000,00 €");
    expect(out).toContain("+1.087,10 € (+5,10%)");
    expect(out).toContain("53,31%");
    expect(out).toContain("entro il 31 dicembre 2027 · 13 mesi rimanenti");
  });

  it("shows a closed plan at its closing date", () => {
    const closed = clone();
    closed.state = "closed";
    closed.closedOn = "2026-12-03";
    closed.figures.closed = true;
    closed.figures.thisMonth = null;
    const out = text(render(PlanHeadline, { plan: closed }));
    expect(out).toContain("situazione al 3 dicembre 2026, giorno della chiusura");
    expect(out).not.toContain("mesi rimanenti");
    // Nothing to buy nor this month's figures for a closed plan.
    expect(render(PurchasesCard, { plan: closed })).toBe("");
    expect(render(ThisMonthCard, { plan: closed })).toBe("");
  });

  it("caps the progress shown at 100%", () => {
    const reached = clone();
    reached.figures.progress = "1.25";
    expect(text(render(PlanHeadline, { plan: reached }))).toContain("100,00%");
  });
});

describe("purchases of the month (Example S)", () => {
  const html = render(PurchasesCard, { plan });
  const out = text(html);

  it("proposes 51 Equity and 23 Agg, nothing of Gold and Infl, 1.367,26 € in all", () => {
    expect(out).toMatch(/World Equity ETF .* 51 .* 1\.249,50 €/);
    expect(out).toMatch(/Global Aggregate Bond ETF .* 23 .* 117,76 €/);
    expect(out).toContain("Totale del mese 1.367,26 €");
    expect(out.indexOf("Azioni")).toBeLessThan(out.indexOf("Commodities"));
    expect(out.indexOf("Commodities")).toBeLessThan(out.indexOf("Bond"));
    // Rows with nothing to buy are muted.
    expect(html.match(/plan-buy-row muted-row/g)).toHaveLength(2);
  });

  it("opens the movement form filled for the purchase, linked to the plan", () => {
    const links = hrefs(html);
    const p = plan.portfolioId;
    const equity = plan.securities.find((s) => s.ticker === "EQTY")?.assetId;
    const gold = plan.securities.find((s) => s.ticker === "GOLD")?.assetId;
    expect(links).toContain(
      `/movimenti/nuovo?tipo=buy&portafoglio=${p}&titolo=${equity}&quantita=51&piano=${plan.id}`,
    );
    // Nothing to buy: the form opens without a quantity.
    expect(links).toContain(
      `/movimenti/nuovo?tipo=buy&portafoglio=${p}&titolo=${gold}&piano=${plan.id}`,
    );
  });

  it("says how many buys of this month are not linked, with the way to link them", () => {
    expect(out).toContain("1 acquisto di questo mese su un titolo del piano non è collegato");
    const ids = plan.securities.map((s) => s.assetId).join(",");
    expect(hrefs(html)).toContain(
      `/movimenti?portafoglio=${plan.portfolioId}&piano=non-collegati&mese=2026-12&titoli=${ids}`,
    );
  });

  it("gives a retired security no row", () => {
    const retired = clone();
    const s = retired.securities.find((x) => x.ticker === "INFL");
    if (s) s.retired = true;
    expect(text(render(PurchasesCard, { plan: retired }))).not.toContain("Inflation-Linked");
  });
});

describe("this month (Example S)", () => {
  it("shows the required deposit, months left, the estimates and the budget's margin", () => {
    const out = text(render(ThisMonthCard, { plan }));
    expect(out).toContain("1.367,26 €");
    expect(out).toContain("1.436,74 €");
    expect(out).toContain("13 · fino a dicembre 2027");
    expect(out).toContain("≈ 41.087,10 €");
    expect(out).toContain("1.400,00 €");
    expect(out).toContain("+32,74 €");
    expect(out).toContain("≈ 39.522,40 €");
  });

  it("without a budget, no margin", () => {
    const plain = clone();
    plain.budget = null;
    const out = text(render(ThisMonthCard, { plan: plain }));
    expect(out).not.toContain("Margine");
    expect(out).not.toContain("solo budget");
  });

  it("warns when the date has passed", () => {
    const late = clone();
    late.figures.late = true;
    expect(text(render(ThisMonthCard, { plan: late }))).toContain("La data obiettivo è passata");
  });
});

describe("plan allocation (Example S)", () => {
  it("pairs target and current weight per class, with the difference in points", () => {
    const out = text(render(PlanAllocationCard, { plan }));
    expect(out).toContain("Azioni 70,00% → 56,30% −13,70 pt");
    expect(out).toContain("Commodities 10,00% → 16,55% +6,55 pt");
    expect(out).toContain("Bond 20,00% → 27,15% +7,15 pt");
  });

  it("opens each class on its securities: units of the target and what is missing", () => {
    const out = text(render(PlanAllocationCard, { plan }));
    expect(out).toContain("515 di 1.174 quote · 43,87%");
    expect(out).toContain("mancano 659");
    expect(out).toContain("900 di 1.204 quote · 74,75%");
    expect(out).toContain("15 di 21 quote · 71,43%");
    expect(out).toContain("60 di 66 quote · 90,91%");
  });

  it("lists retired securities and classes last, dimmed, at target 0%", () => {
    const changed = clone();
    const agg = changed.securities.find((x) => x.ticker === "AGGB");
    const gold = changed.securities.find((x) => x.ticker === "GOLD");
    for (const s of [agg, gold]) {
      if (!s) continue;
      s.retired = true;
      const f = changed.figures.securities.find((x) => x.securityId === s.id);
      if (f) Object.assign(f, { retired: true, target: "0", progress: null });
    }
    const commodities = changed.figures.classes.find((c) => c.name === "Commodities");
    if (commodities) Object.assign(commodities, { retired: true, target: "0" });
    const html = render(PlanAllocationCard, { plan: changed });
    const out = text(html);
    expect(out.indexOf("Bond")).toBeLessThan(out.indexOf("Commodities"));
    expect(out).toContain("Commodities 0,00% → 16,55%");
    expect(out.indexOf("Inflation-Linked")).toBeLessThan(out.indexOf("Global Aggregate"));
    expect(out).toMatch(/Global Aggregate Bond ETF Ritirato 0,00% → 20,56%/);
    expect(html).toContain('class="plan-class retired"');
    expect(html.match(/plan-security retired/g)).toHaveLength(2);
  });

  it("flags a security without a price and one with more units than the portfolio holds", () => {
    const flagged = clone();
    const [a, b] = flagged.figures.securities;
    if (a) Object.assign(a, { noPrice: true });
    if (b) Object.assign(b, { moreThanHeld: true, held: "3" });
    const out = text(render(PlanAllocationCard, { plan: flagged }));
    expect(out).toContain("Nessun prezzo");
    expect(out).toContain("Il piano conta 60 quote, il portafoglio ne ha 3");
  });
});

describe("plan card on the portfolio page", () => {
  it("shows deposited of the target, progress, the date and what to buy", () => {
    const html = render(PlanCardView, {
      portfolioId: plan.portfolioId,
      plans: [summary(), closedSummary],
    });
    const out = text(html);
    expect(out).toContain("21.322,40 € di 40.000,00 €");
    expect(out).toContain("53,31%");
    expect(out).toContain("entro dicembre 2027");
    expect(out).toContain("Da comprare questo mese 1.367,26 €");
    expect(out).toContain("1 acquisto non collegato");
    expect(out).toContain("1 piano chiuso");
    expect(hrefs(html)).toContain(`/piani/${plan.id}`);
    expect(hrefs(html)).toContain(`/portafogli/${plan.portfolioId}/piani`);
  });

  it("says when this month's purchases are done, the target reached or the date passed", () => {
    const card = (over: Partial<PlanSummary>) =>
      text(render(PlanCardView, { portfolioId: 1, plans: [summary(over)] }));
    expect(card({ proposed: "0", notLinked: 0 })).toContain("Acquisti del mese fatti");
    expect(card({ proposed: "0", reached: true })).toContain("Obiettivo raggiunto");
    const late = card({ late: true });
    expect(late).toContain("Data superata");
    expect(late).toContain("Da comprare questo mese");
    expect(card({ notLinked: 0 })).not.toContain("non collegat");
  });

  it("without an active plan, one line to create one, and the closed plans", () => {
    const html = render(PlanCardView, { portfolioId: 7, plans: [closedSummary] });
    expect(text(html)).toContain("Piano di accumulo");
    expect(text(html)).toContain("Crea");
    expect(hrefs(html)).toContain("/portafogli/7/piano/nuovo");
    expect(hrefs(html)).toContain("/portafogli/7/piani");
    expect(text(render(PlanCardView, { portfolioId: 7, plans: [] }))).not.toContain("chius");
  });

  it("state chip: reached, late, closed with its date", () => {
    const chip = (p: Parameters<typeof StateChip>[0]["plan"]) =>
      text(render(StateChip, { plan: p }));
    const base = { state: "active" as const, closedOn: null, reached: false, late: false };
    expect(chip({ ...base, reached: true })).toContain("Raggiunto");
    expect(chip({ ...base, late: true })).toContain("In ritardo");
    expect(chip({ ...base, state: "closed", closedOn: "2026-11-02" })).toContain(
      "Chiuso il 2 novembre 2026",
    );
    expect(render(StateChip, { plan: base })).toBe("");
  });

  it("in English", async () => {
    await i18n.changeLanguage("en");
    setFormatLanguage("en");
    const out = text(render(PlanCardView, { portfolioId: 1, plans: [summary()] }));
    expect(out).toContain("€21,322.40 of €40,000.00");
    expect(out).toContain("To buy this month €1,367.26");
  });
});

describe("plan routes", () => {
  it("know the plan or the portfolio they belong to", () => {
    expect(planRoute("/piani/4")).toEqual({ planId: 4 });
    expect(planRoute("/piani/4/modifica")).toEqual({ planId: 4 });
    expect(planRoute("/portafogli/2/piani")).toEqual({ portfolioId: 2 });
    expect(planRoute("/portafogli/2/piano/nuovo")).toEqual({ portfolioId: 2 });
    expect(planRoute("/portafogli/2")).toBeNull();
    expect(planRoute("/pianificazione")).toBeNull();
  });
});

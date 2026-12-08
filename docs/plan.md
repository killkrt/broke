# broke — Development plan

What to build is defined in [concept.md](concept.md) (owned by the user). This file defines the milestones and tasks and holds the state of every task. How to work is in [workflow.md](workflow.md). Where we are right now is in [status.md](status.md).

## Shape of the plan

- **Vertical slices.** M1–M5 each deliver backend and web app together for one group of features. The installed app for iPhone and iPad comes last (M6), on the finished web app.
- **Every milestone ends with a user review.** The user tries the result as a product; they do not review code. A milestone is closed only when the user approves it.
- **Rolling detail.** M0 and M1 (now in [plan-archive.md](plan-archive.md)) are broken down fully. Later milestones list their tasks at title level; the first task of each milestone is to refine them in light of the previous review.

Task states: `[ ]` todo · `[~]` in progress · `[x]` done · `[!]` blocked (reason in status.md).

## Guardrails for every milestone

These hold across the whole project. Breaking one needs an entry in [decisions.md](decisions.md).

1. **Exact decimals.** Money, prices, quantities and FX rates are exact decimals in storage, API and calculations. Never binary floats.
2. **Pure calculation engine.** Cost basis, invested capital, TWR, XIRR, period change and tax estimate live in one module with no I/O. It is tested against worked examples from `docs/domain.md` whose expected values were produced independently of the implementation (see workflow, sub-agents).
3. **Price providers behind one interface.** Tests use recorded fixtures and never hit the network. Manual price is a provider like any other.
4. **One machine-readable API contract.** The web client is generated from it, and so would any other client. No hand-written duplicate types.
5. **No hard-coded user-facing text.** All strings go through i18n, in Italian and English; numbers, dates and currency use the formats of the account's language (D34).
6. **Owner on everything.** Every portfolio has an owner and every query is scoped by it, so sharing can be added later.
7. **The user's data is real from M1 on.** The user enters real transactions during reviews. Every schema change ships with a migration; never require a database reset.
8. **The concept is not changed silently.** If a task shows the concept is wrong or incomplete, ask the user (workflow, questions).

## Closed milestones

M0–M18 are in [plan-archive.md](plan-archive.md), which is not read at the start of a session. When a milestone is approved and closed, move its section there.

---

## M19 — Bonds bought at issue, composition and asset classes

Request (2026-12-08), from the feedback of another user: a BTP Valore bought at issue is not found by the ISIN the broker shows; the page of a security should say what it is made of (countries and so on); the allocation should compare equities, bonds and commodities.

Checked on the sources on 2026-12-08:

- Placement ISIN `IT0005672016` (BTP Valore October 2032): Borsa Italiana has no series, OpenFIGI and onvista do not know it. Its trading ISIN `IT0005672024` is on MOT and OpenFIGI calls it `BTPS 2.6 10/28/32 VALR`, sector `Govt`. Same for `IT0005594491` (placement) and `IT0005594483` (trading) of the BTP Valore May 2030. In both pairs the two national numbers are consecutive, once the placement one first, once the trading one.
- onvista's `funds/ISIN:…/breakdowns`, already asked for the countries, also carries `instrumentBreakdown` (equity ETF: `Aktien 99.53`, `Barmittel 0.35`, `Fonds 0.12`; bond ETF: `Anleihen 99.88`, `Barmittel und sonst. VM 0.12`) and `branchBreakdown` (sectors, German names that differ between equity and bond funds: `Finanzen`, `Banken`, `diverse Branchen`, …).

Exit criteria:

- Searching `IT0005672016`, in the movement form and in an import, proposes the BTP Valore October 2032 priced on MOT, with both ISINs; nothing has to be created by hand.
- Allocazione has a grouping "Classe": Azioni, Obbligazioni, Commodities, Crypto, Liquidità, Altro, Non assegnato. A portfolio of ETFs only is split by what the ETFs hold, not shown as 100% ETF.
- The class of a security can be set by hand by each user, and put back to automatic.
- The page of a security has a card "Composizione": classes, areas with their countries, sectors, and the date of the data; a security the source says nothing about shows why the card is empty.
- Every new number has its formula and a worked example in domain.md, with expected values produced independently of the code.

Guardrails that matter here: 3 (recorded fixtures, onvista included), 4 (API changes additive only, D22), 7 (migrations, no reset), 8 (concept.md updated on 2026-12-08 with these three requests).

Order: T1 stands alone. T2 → T3 → T4 and T5 (in parallel: disjoint files once the API of T3 is fixed) → T6.

- [x] **M19-T1 Bonds bought at issue.** Search finds a government bond by its placement ISIN.
  - `prices/search.ts`: when an ISIN starting with `IT` resolves to nothing at all, try its two neighbours (national number ± 1, check digit recomputed) as `<ISIN>.MOT`. A neighbour is accepted only when Borsa has a price for it and OpenFIGI says `marketSector = Govt`; otherwise the answer stays "not found". The candidate is the trading security (name, coupon, maturity, price key of the neighbour) with both ISINs, the trading one first.
  - ISIN check digit (Luhn on the letters expanded to digits) as a pure function in `packages/domain`, with tests on real ISINs.
  - `POST /assets`: the identity rebuilt on the server keeps the placement ISIN (today it is rebuilt from a search by the first ISIN, which would lose it). When the trading security already exists as a shared asset, the server adds the placement ISIN to it itself: it comes from the sources, not from the client, so it does not break D15.
  - `resolve-many` (import): a file carrying the placement ISIN gets the same candidate; the name-based proposal and `import_aliases` stay for what the heuristic does not find.
  - Web: the confirmation dialog says that the security was found under its trading ISIN and that the searched one is kept with it (it/en).
  - Tests on recorded fixtures: both pairs above; a neighbour that is not a government bond is refused; a foreign ISIN does not try; an existing shared asset gains the ISIN. One e2e step searching `IT0005672016`.
  - Docs: domain.md (Asset, CSV import), decisions.md (the heuristic and its evidence), install.md not touched.
  - Out of scope: moving the movements of an asset already created by hand to the found one (the user edits them); the step-up coupon of a BTP Valore.
- [ ] **M19-T2 Composition data.** The asset mix and the sectors of an ETF, stored next to its countries.
  - `prices/countries.ts` becomes the composition source: from the one `breakdowns` answer, countries (as today), `instrumentBreakdown` → classes, `branchBreakdown` → sectors. Stocks, bonds, ETC/ETNs and crypto-assets: no new request.
  - Classes: `equity` (Aktien), `bond` (Anleihen, Renten), `cash` (Barmittel…, Geldmarkt, Kasse), `commodity` (Rohstoffe, Edelmetalle), else `other` (Fonds, Derivate, Sonstige…). Sectors: a fixed list of about a dozen keys (GICS-like, plus `government` and `other`) with a table of the German names seen; a name not in the table counts as `other` and is logged once, never guessed.
  - Migration 0015: `asset_mix (asset_id, class, percent)` and `asset_sectors (asset_id, sector, percent)`, same shape and checks as `asset_countries`; it empties `asset_profiles` so that every asset is asked again at the next start (countries are rewritten by the same refresh; a failure leaves the old ones).
  - Same weekly refresh, same rules as the countries: negative or absurd percentages dropped, the date of the breakdown in `asset_profiles.as_of`.
  - Fixtures recorded for: an equity ETF (the one already there), a bond ETF, a multi-asset ETF, a gold ETC (nothing published). Record the German names of at least ten ETFs of different kinds to fill the two tables.
  - Docs: decisions.md D18 extended; architecture.md if the service is renamed.
- [ ] **M19-T3 Asset classes in the engine and the API.**
  - domain.md "Allocation", new part **Class**: a security's class weights are: the user's choice (100% of one class) if there is one; else `stock` → equity, `bond` → bond, `crypto` → crypto, `etc_etn` → commodity, `etf` → its published mix (what is missing to 100 is other; over 100 divided by the sum, as for the areas); an ETF without a mix is **unassigned**. Example L continued with a bond ETF, a multi-asset ETF and a choice by hand; expected values from a sub-agent that sees domain.md only (workflow, sub-agents).
  - `packages/domain` `allocation()`: a `class` grouping from `Holding.classes`; pure, no I/O.
  - Migration 0016: `asset_class_choices (owner_id, asset_id, class)`, one row per user and asset, deleted with either. A choice is the user's own even on a shared asset (D15 untouched).
  - API, additive: `byClass` in `GET /allocation`; `GET /assets/:id/composition` (classes, areas with countries, sectors, `asOf`, the user's choice, and for each part whether it is published or derived from the type); `PUT /assets/:id/class` with a class or `null` for automatic. OpenAPI and the generated client updated.
  - Tests: engine against the fixture of Example L; API: owner scoping of the choice (a user never sees or changes another's), an asset the user cannot see is 404.
- [ ] **M19-T4 Allocation by class (web).**
  - `AllocationView`: grouping "Classe", first in the switch; "Tipo" stays as it is. Same list, bars and palette rules as the other groupings; "Non assegnato" last, as for the areas. Available in the page and in the Overview card.
  - The device's saved grouping is kept; a device with none starts on "Classe".
  - Texts in it/en, an (i) saying that ETFs are split by what they hold and that the class of a security is changed from its page. design.md. e2e step on Totale and on a portfolio.
- [ ] **M19-T5 Composition card on the position page (web).**
  - After "Prezzo e acquisti": card "Composizione" with three blocks, each only when it has data: Classe (one stacked bar with legend), Area (areas, each opening on its countries, as in Allocazione), Settori (bars, largest first, "Altro" last). Under the title "Dati al <date>" when the source gives one.
  - "Classe" control: `Automatica` or one of the classes; saving it changes the card and every allocation of the user at once. Disabled offline.
  - Empty state per kind: ETC/ETN and crypto-assets ("la fonte non pubblica la composizione"), an ETF not yet asked or unknown to the source.
  - iPhone and iPad widths checked in WebKit; texts in it/en; design.md; e2e step on an ETF and on a bond.
- [ ] **M19-T6 Close.** `npm run check`; full `npm run e2e` (onvista answered again on 2026-12-08: the benchmark step owed since 2026-12-04 should run); scoped code review of the diff of `apps/server` and `packages/domain`; manual check of the three new things; review note `docs/reviews/M19.md`; test image.

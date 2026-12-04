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

M0–M16 are in [plan-archive.md](plan-archive.md), which is not read at the start of a session. When a milestone is approved and closed, move its section there.

---

## M17 — More charts and statistics

**Goal:** seven charts and statistics the user chose on 2026-12-04 among those proposed: net worth over time, the chart of a position with its purchases, the positions map, receipts by month, risk measures with the rolling return, the correlation between securities, the maturities per year (concept "Views"; formulas in domain.md, marked M17; look in design.md "Charts").

**User reviews:** each of the seven on their real data, on the computer and on the iPhone, for the Total and one portfolio.

**Needs from the user:** nothing.

- [x] **M17-T0 Plan this milestone.** domain.md (net worth series, positions map, price and purchases with Example U, income by month and maturities with Example N continued, risk, rolling return and correlation with Example V), concept, design, this list.
- [x] **M17-T1 Net worth over time.** Engine: the net worth series (investments, cash, sum per day; Example R step 10). `GET /api/net-worth/series` by horizon, from the Total's valuation series and the cash movements. Liquidità: card "Patrimonio nel tempo", two stacked areas (a stacked mode of the line chart), horizons as the cash chart; kept offline.
- [x] **M17-T2 Price and purchases of a position.** Engine: price, average cost and trades in today's units (Example U; fixture by a sub-agent together with T4's). `GET /api/positions/chart` for a security in one portfolio or the Total. Position page: card "Prezzo e acquisti" with markers on the line chart, legend, horizons; kept offline.
- [x] **M17-T3 Positions map.** Engine: value, weight, return and contribution per security over a horizon (checked against Example Q). `GET /api/positions/map`. Squarified treemap in the web app (pure layout function, tested); switch Lista / Mappa on the positions card with its own horizon, kept on the device; tooltip and link to the position; kept offline.
- [x] **M17-T4 Receipts by month and maturities per year.** Engine: income by month, expected yield on cost and on value, maturities per year (Example N continued). `GET /api/calendar` extended. Calendario: card "Entrate per mese" (stacked bars: a stacked mode of the bar chart) with the three figures; bars per year in "Scadenze" from two maturities.
- [x] **M17-T5 Risk and rolling return.** Migration: table of the €STR; the ECB provider fetches it with the exchange rates (recorded fixture, no network in tests). Engine: Sharpe, Sortino, mean risk-free rate, beta and correlation with the benchmark, rolling twelve-month return with the benchmark's (Example V; fixture by a sub-agent). `GET /api/statistics` extended. Statistiche: cards "Rischio e rendimento" and "Rendimento mobile a 12 mesi".
- [x] **M17-T6 Correlation between securities.** Engine: sample, volatilities, correlation matrix, average correlation, weights and shares of the risk (Example V). `GET /api/statistics` extended (provider-priced securities, the 15 largest). Statistiche: card "Correlazione tra titoli" with the matrix and "Peso e rischio"; readable on the iPhone.
- [ ] **M17-T7 Review scenario and note.** `e2e/m17-scenario.ts` covers the seven on the review data; upgrade from the previous image; Italian and English strings; scoped code review; `docs/reviews/M17.md`.

- [x] **M17-T8 Fixes from the milestone code review.** Price and purchases: a position closed before a split recorded only in another portfolio is drawn in today's units like its price; prices keep eight decimals (a crypto-asset under a cent). Review scenarios: selectors that the new cards made ambiguous are exact; the old image's scenario also skips the benchmark when onvista answers 429.

**Exit criteria:** every number of the seven agrees with its example in domain.md; each chart works on desktop, iPad and iPhone, in both themes and both languages, and offline in the installed app; `npm run check` and the review scenario pass; the user approves.

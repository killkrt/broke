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

M0–M20 are in [plan-archive.md](plan-archive.md), which is not read at the start of a session. When a milestone is approved and closed, move its section there.

---

## M21 — Headline: gain of the horizon under the value, TWR beside it

Request (2026-12-11): under the current value the amount was the change of the horizon in euro and the percent its TWR, which is not the ratio of the two and misleads (−11,99 € next to +31,69%). The user wants the gain in euro with its own percent there, and the TWR where the total gain was. Chosen by the user on 2026-12-11: the line under the value keeps following the horizon of the chart (gain of the horizon and its simple return; over `Max` the total gain on net deposits), the TWR of the horizon takes the third headline figure, and the total gain since the first movement takes the TWR's place among the figures below.

Exit criteria: under the value, euro and percent are the total gain of the horizon and its simple return (domain.md "Gain over a horizon"), the last point of the chart Guadagno → Totale; over `Max` they are the total gain and its percent on net deposits; the third headline figure is the TWR of the horizon; the second figure below is the total gain since the first movement, whatever the horizon; every (i) says what its figure is, in both languages.

- [x] **M21-T1 Plan and documents.** This list; domain.md (the simple return of the horizon as a number of the performance), design.md and concept.md.
- [x] **M21-T2 Engine, API and headline.** `simple` on the performance (domain, API contract, generated client); the headline and the figures below in `OverviewPage`; strings and hints in Italian and English; review scenario.
- [x] **M21-T3 Close.** `npm run check`; `e2e/run.sh --only m13` (review scenario with the new steps on the line under the value, and the English interface; the benchmark step skipped, onvista 429); no code review sub-agent (a few lines of the engine, covered by tests); review note `docs/reviews/M21.md`; test image `2026.12.11-4d8cc0f`.

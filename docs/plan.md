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

M0–M17 are in [plan-archive.md](plan-archive.md), which is not read at the start of a session. When a milestone is approved and closed, move its section there.

---

## M18 — Horizon of the positions list

Request (2026-12-07): in the positions list, a way to choose the horizon of the gain/loss column (since always, day, week, month, …).

Exit criteria: the list of Totale and of a portfolio has a horizon switch `Sempre · 1G · 1S · 1M · YTD · 1A`, kept on the device; `Sempre` shows the gain/loss on cost as today; any other shows, per security, its change in EUR and its return (TWR) over the horizon, the same figures as the map; on iPhone the figures under the value follow the same choice.

- [x] M18-T1: horizon switch on the positions list (web only, data from `/api/positions/map`); design.md; e2e step.
- [x] M18-T2: close: `npm run check`, `npm run e2e`, manual check, review note.
- [x] M18-T3 (asked on 2026-12-07, chosen by the user): "Guadagno totale" in the headline (value − net deposits + income, % on net deposits); four more portfolio charts: Versato (value and net deposits), Guadagno, Rend. semplice, Drawdown; domain.md "Total gain and simple return" with Example E continued; e2e steps.
- [x] M18-T4: close again: check, e2e, review note, test image; `e2e/run.sh --only` (asked by the user: the full run takes about 25 minutes).
- [x] M18-T5 (asked on 2026-12-07): gain/loss on cost over time (the figure of Getquin); "Guadagno" becomes one chart with `Sul carico · Totale` and `€ · %` ("Rend. semplice" folded into it, chosen by the user); realised gains as a percent of the cost of what was sold.
- [x] M18-T6 (asked on 2026-12-07): the percentage under gain/loss, total gain and realised gains in `gain` / `loss`; a tooltip on each chart kind and gain choice saying what it shows.

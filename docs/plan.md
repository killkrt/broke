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

M0–M14 are in [plan-archive.md](plan-archive.md), which is not read at the start of a session. When a milestone is approved and closed, move its section there.

---

## M15 — Savings plan (PAC)

**Goal:** on a portfolio the user sets up a savings plan (amount to deposit, target date, classes and securities with their percentages), links movements to it by hand, and every month sees what to buy for each security and how the plan is going. It replaces the user's Google Sheet "PAC - Piano di accumulo" (asked by the user, 2026-12-03; concept "Savings plan (PAC)", domain.md "Savings plan (PAC)").

**User reviews:** rebuilds the plan of their sheet on their real portfolio, links the purchases already made, and compares the figures and the purchases of the month with the sheet; records and links a purchase; on the computer and on the iPhone.

**Needs from the user:** nothing. The sheet has been read: its formulas are in domain.md; Example S has its shape, with invented data (D30).

Detailed in T2 (domain.md "Savings plan (PAC)" completed, design.md, D36). T3 first; T4 needs T3; once T4's contract is fixed, T5, T6 and T7 touch disjoint files and can run in parallel; T8 follows T7 (same page).

- [x] **M15-T1 Concept.** The user's choices asked and written in concept.md; formulas and Example S rebuilt from the sheet in domain.md; this list.
- [x] **M15-T2 Plan this milestone.** domain.md "Savings plan (PAC)" checked against the engine and completed (prices and units, splits, month record, closed plan, removals, end states); design.md (screens, components, charts, navigation); D36; this list.
- [x] **M15-T3 Data model and engine.**
  - Migration 0013: `plans` (owner, portfolio, state, target amount, target date, budget, created on, closed on, last recorded month), one `active` per portfolio by a partial unique index; `plan_classes` (name, weight, retired, position); `plan_securities` (class, asset, share, fractional, retired, position; asset unique per plan); weight or share is 0 exactly when retired; `plan_links` (plan, movement; key on both; cascade on movement and plan delete); `plan_months` (plan, month, asset, class id nullable, class name, asked units, price, asked amount). Owner on each row with foreign keys through `(owner_id, id)` as D32; decimal `TEXT` with `CHECK`; weights and shares `> 0` and `≤ 100`. Portfolio delete cascades to its plans. Migration test from the M14 schema with data: every portfolio number unchanged.
  - Engine, pure, in `packages/domain/src/plan.ts`: units by day of the linked movements with the portfolio's splits (no error when the plan holds none at a split); every number of domain.md "Numbers" and "This month" (`b_i` in today's units, reached, late, flags for no price and for more units than the portfolio holds); the asked figures of a month as at its last day; month by month (bought, fully bought, class of the record); the series `Dep_t`, `V_t`, gain per month and the projections; the check that a set of links leaves no negative units; retired securities and classes (counted everywhere, target 0, never proposed).
  - `series.ts`: expose the portfolio's unit price of an asset on each day (the valuer's price, splits and closed-holding scales included) without changing any existing result; the plan multiplies it by its own units.
  - Fixtures: Example S, both steps, from the sheet (`plan.json`). Example T added to domain.md (inputs only) for what Example S does not cover: a split with part of the position not linked and the plan holding none at a second split; a linked sell (deposited down, not netted from `b_i`); a fractional security; a USD security; a month recorded at month end and not changed by a later price; a late plan (`m = 1`) and a reached one (nothing proposed); a closed plan read at its closing date; a security retired (still counted, nothing proposed) and one removed. Its expected values computed by a sub-agent from domain.md only.
  - Tests: Example S and T; the engine refuses nothing the API should check (the API refuses); the full check passes.
- [x] **M15-T4 Plan API.**
  - `GET /portfolios/:id/plans` (active and closed, with the card's figures); `POST /portfolios/:id/plans`; `GET /plans/:id` (definition, numbers, securities with their figures and flags, purchases of the month, purchases not linked); `PUT /plans/:id` (whole definition; classes and securities keep their ids, so links survive a move between classes; a removed security with links is retired, one without is deleted with its record rows; a retired one comes back with a share; the response lists what is retired and what removed, and `dryRun` returns it without saving, for the confirmation); `POST /plans/:id/close`; `DELETE /plans/:id`; `GET /plans/:id/months`; `GET /plans/:id/series`; `POST /plans/:id/links` with movement ids and `linked: true | false`: a movement that cannot be linked is left out with a code (`not_a_trade`, `not_in_plan`, `other_portfolio`), so the result says how many were linked and why the others were not (design.md); the rest change together, or none when the plan's units would go negative (409 `plan_units_negative` with the asset and the date); a closed plan or someone else's movement refuses the whole request.
  - Validation: sums exactly 100% over the active classes and securities, at least one active security per active class and one active class per plan, no `bond`, one active plan per portfolio, target date not in the past when changed, closed plans read-only.
  - Ended months recorded before any read or write of the plan and before any movement write in its portfolio (domain.md "Month by month"), in the same transaction; closing records the closing month.
  - Movements: `planIds` (links) in every movement response (additive, D22); filter `linked=true|false` on the active plan of each movement's portfolio; links dropped on move, asset change, type change; edit, delete and move refused when the plan's units would go negative, with a code naming the plan; asset type to `bond` refused while in a plan.
  - Tests: Example S through the API; owner scoping (user A never reads, links or edits B's plan, and cannot link B's movement); every refusal; the month record frozen across a month change (clock injected); contract regenerated.
- [x] **M15-T5 Plan form.**
  - Route and entry points (design.md "Plan card", "Plan form"): create from the portfolio's plan card, edit from the plan page menu.
  - Amount, date, optional budget; classes added, renamed, removed, reordered with the grip (mouse, finger, keyboard); securities picked with the usual search without bonds, share, "In frazioni", "Sposta in…", remove; a new plan starts with Azioni, Commodities, Bond.
  - Sums checked as the user types, save disabled until 100%; live summary of target weights; server refusals shown in the field.
  - Removing a security or class: confirmation listing what is retired and what removed (dry run); retired ones shown dimmed in place, brought back by typing a share. Close and delete from the plan page menu, with what goes.
  - it, en; desktop, iPad, iPhone; disabled without a connection. Component tests for the sums and the confirmations.
- [x] **M15-T6 Linking movements.**
  - Movement form: the switch "Collegato al piano di accumulo" only for a buy or sell of a security of the portfolio's active plan; on when opened from the purchases of the month (prefilled buy); the summary says when an edit drops the link; refusal for negative plan units shown as the other quantity refusals.
  - Movimenti: "PAC" chip on linked rows; filter "Piano: collegati / non collegati" (with the other filters, kept in the URL); "Collega al piano" and "Scollega" in the multi-select bar, with the result and the reasons for what was not linked.
  - The link from the note on purchases not linked: Movimenti filtered on the portfolio, this month, the plan's securities, not linked.
  - CSV export: a column with the plan link (empty when not linked); the import ignores it.
  - it, en; desktop, iPad, iPhone. Tests: filter, bulk link and unlink with refusals, the switch's visibility.
- [x] **M15-T7 Plan page, figures and portfolio card.**
  - Plan card on the portfolio page (side column; after the chart on iPhone), its states, and the one-line "Crea" when there is no active plan; closed plans listed from it and from the plan page.
  - Plan page: headline with state chip; purchases of the month (row opens the prefilled movement form; total; the note on purchases not linked); this month's figures with the estimates; allocation of the plan with the classes opening on their securities and the flags; retired securities and classes dimmed, last, target 0%.
  - Reached, late and closed states as in domain.md "End"; a closed plan read-only.
  - Offline viewing (answers kept as the rest, D29); it, en; desktop, iPad (both orientations), iPhone. Component tests on Example S's figures.
- [x] **M15-T8 Plan charts and month by month.**
  - Deposited and value with the projections; gain per month; month by month bars and table (matrix on desktop, rows that open on iPhone), fully bought months marked; months before the plan with bought only. Reuses the hand-drawn SVG charts (D17).
  - it, en; desktop, iPad, iPhone; offline viewing.
- [x] **M15-T9 Review scenario and note.** Playwright: Example S built in the running app (plan form, links from the list and from the form), its figures and purchases of the month checked, the buy of the Equity units proposed recorded from the row and linked, the proposal dropping to zero; a security retired and brought back, and one without links removed, with the confirmations; close and a new plan; iPhone size. Upgrade from the M14 image keeps the data and leaves every portfolio number unchanged; the plan in backup and restore. Code review of the diff (domain, server, numbers in web) and its fixes. Review note in Italian.

- [x] **M15-T10 Example S with invented data.** Publishing to GitHub stopped: Example S held the user's real purchases (D30). Same shape with invented securities, prices and quantities in domain.md; expected values computed again by a sub-agent from domain.md only; domain, server and web tests, the web fixture (regenerated from the API) and the e2e scenario follow.

**Exit criteria:** every row of the concept's "Savings plan (PAC)" rules works in the running app; with the sheet's inputs the app shows the sheet's figures (checked by the user; Example S, with invented data, by the tests); the numbers of the portfolios are unchanged; desktop and iPhone; the user approves.

**Not in this milestone:** the sheet's "Glide" (suggested path of the percentages year by year): a later milestone, as the user chose.

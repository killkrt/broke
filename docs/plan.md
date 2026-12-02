# broke — Development plan

What to build is defined in [concept.md](concept.md) (owned by the user). This file defines the milestones and tasks and holds the state of every task. How to work is in [workflow.md](workflow.md). Where we are right now is in [status.md](status.md).

## Shape of the plan

- **Vertical slices.** M1–M5 each deliver backend and web app together for one group of features. The installed app for iPhone and iPad comes last (M6), on the finished web app.
- **Every milestone ends with a user review.** The user tries the result as a product; they do not review code. A milestone is closed only when the user approves it.
- **Rolling detail.** M0 and M1 are broken down fully. Later milestones list their tasks at title level; the first task of each milestone is to refine them in light of the previous review.

Task states: `[ ]` todo · `[~]` in progress · `[x]` done · `[!]` blocked (reason in status.md).

## Guardrails for every milestone

These hold across the whole project. Breaking one needs an entry in [decisions.md](decisions.md).

1. **Exact decimals.** Money, prices, quantities and FX rates are exact decimals in storage, API and calculations. Never binary floats.
2. **Pure calculation engine.** Cost basis, invested capital, TWR, XIRR, period change and tax estimate live in one module with no I/O. It is tested against worked examples from `docs/domain.md` whose expected values were produced independently of the implementation (see workflow, sub-agents).
3. **Price providers behind one interface.** Tests use recorded fixtures and never hit the network. Manual price is a provider like any other.
4. **One machine-readable API contract.** The web client is generated from it, and so would any other client. No hand-written duplicate types.
5. **No hard-coded user-facing text.** All strings go through i18n; numbers, dates and currency use Italian formats.
6. **Owner on everything.** Every portfolio has an owner and every query is scoped by it, so sharing can be added later.
7. **The user's data is real from M1 on.** The user enters real transactions during reviews. Every schema change ships with a migration; never require a database reset.
8. **The concept is not changed silently.** If a task shows the concept is wrong or incomplete, ask the user (workflow, questions).

---

## M0 — Foundations

**Goal:** close the open points that block development, fix the look, and have an empty project that runs end to end.

**User reviews:** mockups of the key screens; price coverage of their own securities; answers to the open questions.

**Needs from the user:** graphic reference in `docs/design/reference/`; a list of 10–20 securities representative of their real portfolio (ISIN); the home server type (NAS model or mini PC).

- [x] **M0-T1 Architecture.** Choose framework, database, repo layout, API contract tooling, auth approach, test strategy. Starting proposal, to confirm or replace: TypeScript monorepo; Node backend; shared package for domain types and calculation engine; React web app; SQLite as a single file (few users, trivial backup); OpenAPI contract generated from backend schemas. Output: `docs/architecture.md` (short) and entries in decisions.md.
- [x] **M0-T2 Price source spike.** Compare free sources on the user's securities list: coverage (EU ETFs, US stocks, ETC/ETN, BTP and retail bonds), search by ISIN/ticker/name, daily history depth, intraday availability (needed for the "day" horizon and the one-minute refresh), FX rates, rate limits, terms of use. Output: coverage table, chosen first provider, what falls back to manual price.
- [x] **M0-T3 Domain and calculation spec.** Write `docs/domain.md`: entities, movement types and their fields, bond specifics, and the exact formula for every number the app shows, each with a worked numeric example. Resolve here: ETC/ETN taxation; the three "Assumptions to confirm" in the concept; the calendar question logged in status.md.
- [x] **M0-T4 Design.** From the user's reference, fill [design.md](design.md) and build navigable HTML mockups of the key screens at desktop, iPhone and iPad sizes. Blocked until the reference is provided.
- [x] **M0-T5 Scaffolding.** Repo structure, one command to lint, test and build everything, Docker Compose that starts backend and web app, a placeholder page that reads a value from the backend. Target the user's server architecture.

**Exit criteria:** the user has approved the mockups and the price source; every open point in the concept is closed or explicitly deferred with a milestone; `docker compose up` shows the placeholder page; M1 tasks are refined.

---

## M1 — First end-to-end slice

**Goal:** the user can record real purchases and see what they are worth now.

**User reviews:** logs in, creates a portfolio, enters real buys and sells (ETFs and at least one BTP), sees positions valued at current prices with invested capital and gain/loss, in both themes, on desktop and iPhone-sized browser.

Refined at the end of M0 (architecture, domain.md, design.md, D13). Tasks after T2 depend on T2; T3–T5 and T7 can run in parallel once the schema and the API contract of each are fixed.

- [x] **M1-T1 Refine this milestone** (done in M0).
- [x] **M1-T2 Data model and migrations.** Tables: users, sessions, portfolios (owner), assets (type, name, ticker, exchange, quote currency, tax class, bond fields, provider binding), asset ISINs (one asset, several ISINs), movements (one table, type column, decimal `TEXT` columns with `CHECK` on format; buy/sell used now, other types in M2), daily prices, latest prices with timestamp, FX rates. Migration test: a database created at every previous migration, with data, upgrades to the latest without loss.
- [x] **M1-T3 Accounts and login.** First administrator created by a CLI command in the container; login and logout; `HttpOnly` cookie for web, bearer token for iOS on the same sessions; login rate limit; owner scoping enforced in one place and tested (user A never sees B's data). Login screen as in design.md.
- [x] **M1-T4 Portfolios.** Create, rename, delete (delete refused while it has movements, with explanation).
- [x] **M1-T5 Assets.** Search by ISIN, ticker or name through the provider chain (D13 resolution order); create from a search result; manual creation when not found; type and tax class proposed (government for Italian and white-list government bonds) and editable.
- [x] **M1-T6 Price providers.** `PriceProvider` interface (search, latest, daily history, intraday) with Borsa Italiana, onvista and ECB FX implementations; recorded fixtures, no network in tests; history downloaded on first add; price cache; refresh every minute while a client has polled in the last few minutes; timestamp of the last update in the API. Borsa timestamps (Rome wall-clock encoded as epoch) normalised.
- [x] **M1-T7 Calculation engine, part 0.** In `packages/domain`: quantity and weighted average cost per asset per portfolio for buy and sell, value, invested capital, gain/loss, for shares and bonds (domain.md examples A, B, C without income). Golden fixtures computed by a sub-agent from domain.md only.
- [x] **M1-T8 Buy and sell movements.** Create, edit, delete; date, quantity (nominal for bonds), price (% for bonds), fees in EUR, currency and FX rate, accrued interest for bonds, broker label; validation that no quantity goes negative at any date; form as in the mockup with a live summary.
- [x] **M1-T9 App shell and positions view.** Design tokens, light and dark following the system, sidebar on desktop/iPad, tab bar on phone; Totale and portfolio tabs; headline value, invested capital, gain/loss, last update; positions table. No charts yet (M3).
- [x] **M1-T10 i18n and Italian formats** wired through everything built so far; a test fails on user-facing strings outside the catalogue.
- [x] **M1-T11 Review scenario end to end.** Playwright script of the review scenario against the Docker image; clean install and upgrade from the M0 image keep data.

- [x] **M1-T12 Fixes from the milestone code review.** Shared assets editable only by an administrator and created from server-side data; login throttle race; Italian number parsing for prices; stale FX rate in the form; Rome date for "future"; edit check inside the transaction; optional trusted proxy; type change with accrued interest; overview placeholder; daily history timing; close-time in summer.

- [x] **M1-T13 Fixes from the milestone verification.** Delete-portfolio dialog states the movement count; FX rates fetched on demand for any currency; not-found page for movements; login throttle per address no longer locks out other users; clearer messages (minutes, "in data", nothing held); stale errors and refetches; logout in the review scenario.

**Exit criteria:** the review scenario works in Docker from a clean install; data entered survives a restart and an upgrade; the engine passes the golden examples.

---

## M2 — Movements and calculations

**Goal:** the user's whole real portfolio can be recorded and the headline numbers are right.

**User reviews:** enters their full history by hand for at least one portfolio and compares cost basis and gain/loss with their broker.

**Needs from the user:** nothing new; their real history during the review.

Refined at the start of M2 (2026-11-29). M1 already delivered per-transaction currency and FX rate for buys and sells, bond nominal, price in % and accrued interest; what is left of the original "Bonds" and "Multi-currency" tasks is folded into T3 and T6. Each movement type is a vertical slice (engine, API, form, list). The schema from M1-T2 already has every movement column.

- [x] **M2-T1 Refine this milestone.**
- [x] **M2-T2 Calculation engine, part 1.** On top of part 0: splits (`q · new/old`, `K` unchanged), dividends and coupons (net income, withholding), accrued interest as income, redemption as a sell at 100 with no fees, `tax` movements, taxes paid, net deposits; processing order of domain.md. Golden fixtures for Examples C and D and a new multi-currency example (USD dividend with withholding, split, sell), computed by a sub-agent from domain.md only.
- [x] **M2-T3 Dividends and coupons.** API: the movement body and response become one union over every type, validated per type (dividend not on bonds, coupon only on bonds, withholding ≤ gross); currency and FX rate as for trades (ECB rate proposed for foreign currencies). Form variants as in the mockup with the net in the live summary; a coupon on a coupon date is prefilled from the schedule (nominal held × rate / frequency) and the withholding from the tax class. Movements list shows every type. Overview: income received ("Cedole e dividendi", this year and since the start).
- [x] **M2-T4 Splits and reverse splits.** Ratio new:old, refused when nothing is held on that date; live summary with quantity and average price before → after. Quantity checks of later sells see the split. Delivered with T3 (same form and API change).
- [x] **M2-T5 Taxes paid and the tax register.** `tax` movement (kind, amount in EUR, negative for a credit, asset optional). Register page: per year and per kind, withholdings on receipts included, with the rows behind each total. Overview shows taxes paid.
- [x] **M2-T6 Bond redemption at maturity.** On the maturity date the server records a `redemption` at 100 for the whole nominal held in each portfolio, marked as generated; it follows later changes to that nominal until the user edits it; a deleted one is not recreated. Runs at startup and daily. Migration for the dismissal record.
- [x] **M2-T7 Manual prices and position detail.** Position detail page (design inventory): cost, average price, value, gain, realised gain, income and taxes of one security in one portfolio or in the Total, with its movements. For assets with manual price source: enter and delete dated prices there; the latest one values the position (price source "manual" in the API and the UI).
- [x] **M2-T8 Move and filter movements.** Multi-select with the floating action bar ("Sposta in…", "Elimina"); bulk move and bulk delete in one transaction, refused as a whole if any quantity would go negative; filters by portfolio, type, broker label and year.
- [x] **M2-T9 Review scenario.** Playwright scenario extended to every movement type, manual price, move and tax register; upgrade from the M1 image keeps data.

- [x] **M2-T10 Fixes from the milestone code review.** A generated redemption is never written against a history that contradicts it (the payout recorded as a sell); it follows a corrected maturity and disappears when the asset stops being a matured bond (resync on asset update); an edited or moved one is dismissed, and a user's partial early redemption counts; split quantities truncated to 8 decimals; closed positions keep realised gain and income in the position detail; separator on the phone list.

**Exit criteria:** engine passes the golden examples from domain.md; numbers match the broker on the user's sample positions, or each difference is explained.

---

## M3 — Returns and charts

**Goal:** the user sees how the portfolio has performed over time.

**User reviews:** the value chart and the four return measures on their real data, across all horizons.

Refined at the start of M3 (2026-11-30). Found while refining: both price sources rewrite history after a split (NVDA 2024-06-07 reads about 110, not 1 100), and Borsa publishes a day's close only overnight. domain.md "Valuation series" now says how prices meet splits.

- [x] **M3-T1 Refine this milestone.**
- [x] **M3-T2 Price and FX history.** History is kept up to date whether or not a client is open: each tracked asset whose last close is older than the last weekday is loaded (on startup, then at most every 3 hours per asset); the current day's row is never stored as a close (the latest quote covers it); each load overlaps the last week, corrects revised closes, and downloads the whole history again when the source has rewritten it (split). FX the same way. Matured bonds are not asked for again.
- [x] **M3-T3 Valuation series.** In `packages/domain`: `V_d`, `B_d`, `S_d`, `I_d` per calendar day over a set of positions, with price carry-forward, trade prices before the first close, splits against adjusted and unadjusted price series, FX. Golden fixtures for Examples I and J computed by a sub-agent from domain.md only. The overview uses the same price rules, so its value is the last point of the series.
- [x] **M3-T4 Returns.** Daily return, TWR over a horizon, change per day/week/month, XIRR. Golden fixtures for Examples E, F, I, J, K (same sub-agent).
- [x] **M3-T5 Performance API.** `GET /api/performance` for one portfolio or the Total, by horizon (`1d`, `1w`, `1m`, `ytd`, `1y`, `max`, custom): change, TWR, XIRR, daily points, bars. Responsive on a 10-year history with 50 securities (measured).
- [x] **M3-T6 Charts and KPIs.** Overview as in the mockup: headline change and TWR of the horizon, TWR and XIRR among the KPIs, chart card with Valore / Rendimento / Variazioni and the horizon control, custom range, crosshair and tooltip (touch included), dashed line where prices are stale. The benchmark button comes with M4.
- [x] **M3-T7 Day chart.** Intraday bars kept in memory by the price service (no extra requests); `1d` returns the last session minute by minute against the previous close.
- [x] **M3-T8 Review scenario.** Playwright scenario extended to the charts and horizons; upgrade from the M2 image keeps data; the new features checked by hand.

- [x] **M3-T9 Fixes from the milestone code review.** Splits after a position was sold (recorded in another portfolio, or nowhere); a split before any new price; the day's return chart ends at the day's return; history loads apart from the refresh of latest prices and a requested refresh always runs; bars shared between requests with a capped wait; one rate fallback everywhere; manual prices in the day chart; XIRR counted from the first money at work; closes older than a restated history; KPIs dimmed while a horizon loads.

**Exit criteria:** engine passes the golden examples for returns; charts are responsive on a multi-year history.

---

## M4 — Analysis

**Goal:** the remaining views from the concept.

Refined at the start of M4 (2026-11-30). Found while refining: onvista gives the country breakdown of ETFs (monthly), the country of a company and of a bond's issuer, so geography is in; it also has indices with 10 years of closes, so the benchmark can be an index or an ETF, as in the concept. domain.md "Analysis views" now fixes the open details (FX, splits, missing data).

**User reviews:** allocation, benchmark, calendar and latent tax on their real portfolio.

**Needs from the user:** nothing new.

- [x] **M4-T1 Refine this milestone.**
- [x] **M4-T2 Calculation engine, part 3.** In `packages/domain`: allocation by type, currency, security and area; latent tax; calendar (coupons, redemptions, expected dividends) and income per year; benchmark series. Golden fixtures for Examples L–P computed by a sub-agent from domain.md only.
- [x] **M4-T3 Allocation.** Countries of each asset from onvista (by ISIN, for ETFs, stocks and bonds), kept in the database and refreshed weekly, never blocking a request; migration. `GET /api/allocation` for one portfolio or the Total. Allocation page (ring and list; Tipo / Valuta / Titolo / Area, with countries under each area) and the card in the overview.
- [x] **M4-T4 Benchmark.** One benchmark per user, stored on the server: an index (onvista) or any ETF or stock found by search; a few ready-made indices. (One per portfolio since T10.) Its history is loaded and refreshed like a held asset's, and it never appears among the securities when it is an index. `GET /api/performance` returns it aligned with the points. Dashed line, legend and tooltip on the return chart, picker at the top right.
- [x] **M4-T5 Calendar.** `GET /api/calendar`: next 12 months of coupons and expected dividends, every bond maturity, income per year. Calendar page and the "Prossimi incassi" card.
- [x] **M4-T6 Latent tax.** In the overview API (total and per position); card in the overview and figure in the position detail, styled as an estimate.
- [x] **M4-T7 Layout and navigation.** Overview with the side column of the mockup; Allocazione and Calendario in the sidebar; "Analisi" tab on the phone.
- [x] **M4-T8 Review scenario.** Playwright scenario extended to the new views; upgrade from the M3 image keeps data; the new features checked by hand.
- [x] **M4-T9 Fixes from the milestone code review.** Calendar rate of currencies the ECB does not publish; numbers of a source too long to be written out; a security chosen as a benchmark stays for comparison only until someone adds it; countries kept on a rename and not overwritten by a late answer; no benchmark line without a rate or, over one day, without a price of the session; missing history loaded when a benchmark is chosen again; known securities beyond the fifth match found.

- [x] **M4-T10 Benchmark per portfolio** (user's review answer, 2026-11-30). Each portfolio and the Total have their own benchmark, changeable at any time; migration keeps the one already chosen on every portfolio.

**Exit criteria:** every view in the concept's "Views" section exists on the web.

---

## M5 — Import, export and going live

**Goal:** web version 1 complete, running on the user's home server with their real data.

Refined at the start of M5 (2026-11-30). The user's real Directa export (`private/`, never committed) was analysed: 545 rows, 249 orders, 55 securities. The rules of the import are in domain.md "CSV import". Decided by the user: one portfolio per file, changeable per security; nightly backup plus download and restore from the administrator's settings; image built on Unraid from the (private) repository; Tailscale for access and HTTPS.

**User reviews:** the import of their real Directa file; export; a backup restored; the other accounts; the install on their server.

**Needs from the user:** nothing until T8; then the install on Unraid with the guide (push of `main` to GitHub, deploy key, Tailscale).

- [x] **M5-T1 Refine this milestone.**
- [x] **M5-T2 Import engine.** In `packages/domain`, pure: CSV reading (separator, quotes, preamble before the header, BOM), number and date formats, mapping from columns and operation labels to movements, joining of rows of one order and of withholdings to receipts, stable import key per movement, built-in Directa preset. Test on an anonymised file covering every Directa row type; on the real file, the cash of the movements must equal the cash of the rows to the cent.
- [x] **M5-T3 Import API.** Movement rules moved out of the routes so that form and import share them. Analyse a file, preview (securities, movements with state new / duplicate / error, quantity problems), confirm all or none; import key on movements, remembered securities per user, saved presets per broker; migration. Securities resolved from the file's ticker and ISIN without OpenFIGI where possible (its limit is 25 requests a minute).
- [x] **M5-T4 Import wizard (web).** Four steps: file, columns, securities and preview, done; creation of all the missing securities together, asking only what the source does not say (bonds). "Importa CSV" in the sidebar and in Movimenti.
- [x] **M5-T5 CSV export.** All movements, or those filtered, as a file that opens in an Italian spreadsheet; from Movimenti and Impostazioni.
- [x] **M5-T6 Backup and restore.** Consistent copy of the database every night (7 daily, 4 weekly) and before every migration; list, create, download and restore for administrators; restore checks the file first, keeps a copy of the current data and signs everyone out; `cli.ts restore` for an empty second machine.
- [x] **M5-T7 Accounts.** Administrators create accounts, reset passwords, change the administrator flag, delete an account with its data (never the last administrator nor oneself); everyone changes their own name and password and signs out other devices.
- [x] **M5-T8 Deployment.** Compose file and update script for Unraid (clone, build, start), HTTPS through `tailscale serve`, Italian install and upgrade guide `docs/install.md`.
- [x] **M5-T9 Hardening.** Security headers, body limits, error and empty states on every page, speed with the user's real data; API contract frozen for iOS.
- [x] **M5-T10 Review scenario.** Playwright extended to import, export, backup and restore on a second container, accounts; upgrade from the M4 image keeps data; import of the real file checked by hand.
- [x] **M5-T11 Fixes from the milestone code review**, review note.
- [x] **M5-T12 Import notice** (user's review, 2026-11-30). The securities step says to add the securities first, instead of announcing that they are left out.
- [x] **M5-T13 Explanations of the figures** (user's review, 2026-11-30). An (i) next to every figure of the overview's headline; pressing it says what the figure means.
- [x] **M5-T14 What stays out of an import** (user's review, 2026-11-30). The last step lists the securities left out with their movements and the reason, and asks once more before importing when something stays out that the user did not choose to leave out.
- [x] **M5-T15 Own address behind nginx** (user's install, 2026-12-01). `NETWORK`, `IP`, `PROXY` in `config.env` put the container on its own network; forwarded headers trusted only from the proxy; guide.
- [x] **M5-T16 Image in a registry** (user's install, 2026-12-01). `deploy/release.sh`, Unraid template, guide.
- [x] **M5-T17 Private Docker Hub** (user's install, 2026-12-01). Replaces the first registry; the release stops on a public repository.
- [x] **M5-T18 Directa notes in PDF** (asked by the user, 2026-12-01, after the close). One or more order notes uploaded in the import instead of a CSV; same keys as the CSV; what is not understood is left out with the reason.

**Exit criteria:** installed on the home server; a backup has been restored successfully on a second machine; the API contract is frozen for iOS.

**Closed 2026-12-01 by the user.** Installed on Unraid, confirmed by the user. Contract unchanged since the approval. Restore verified on a second container (T10); on the Unraid server it was not reported.

---

## M6 — Installed app on iPhone and iPad (PWA)

**Goal:** broke on the Home Screen of iPhone and iPad, full screen, usable without a connection with the last downloaded data. Replaces the native app and the former M7 (D27).

**User reviews:** installs it on their iPhone and iPad from the server, uses it for a few days, at home and outside, with the VPN on and off.

**Needs from the user:** nothing; their nginx has a public certificate (user, 2026-12-01).

- [x] **M6-T1 Refine this milestone.** From native to PWA: concept, decision, plan, design.
- [x] **M6-T2 Installable.** Web manifest, icons (including `apple-touch-icon`), theme colours in both themes, names through i18n where possible; right content types and caching from the server, CSP for manifest and worker. Own icon, full screen, no browser bars when opened from the Home Screen.
- [x] **M6-T3 Fit to the screen.** Safe areas (notch, home indicator, landscape) on tab bar, floating "+", sheets and headers; touch targets; no zoom on focused fields; back navigation and reload without browser bars; links and downloads (CSV, backup) that open outside the app; iPad portrait and landscape.
- [x] **M6-T4 Service worker and updates.** App shell cached, so it opens without a connection; a new release takes over cleanly, without a page of one version loading files of another, and never blocks someone from reaching the server. API answers are never cached by the worker.
- [x] **M6-T5 Offline data.** Last answers of Totale, portfolios, positions, movements, allocation and calendar kept on the device only in the installed app, per account; erased at sign-out and when the session is refused. Server unreachable is told apart from session expired: the first shows the stored data with date and time, the second asks to sign in.
- [x] **M6-T6 Read-only without a connection.** Entering, editing, moving and deleting are disabled with the reason; they come back by themselves when the server answers. One-minute refresh resumes when the app returns to the foreground.
- [x] **M6-T7 Review scenario.** Playwright: install criteria, opening with the server stopped, upgrade from the M5 image, sign-out erases the stored data, a second account never sees the first one's; WebKit at iPhone and iPad sizes. Real iOS behaviour (icon, safe areas, storage) is checked by the user on the devices, and in the simulator where its runtime is available.
- [x] **M6-T8 Guide.** Installation on iPhone and iPad in `docs/install.md`, certificate included, also for the other users.
- [x] **M6-T9 Fixes from the milestone code review**, review note.

**Exit criteria:** every row of the concept's platform table is satisfied; the user has the app installed on their own iPhone and iPad against the home server.

**Closed 2026-12-02 by the user**, after trying the trial image on their iPhone and iPad. This was the last planned milestone.

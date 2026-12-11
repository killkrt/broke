# broke — Archived milestones

Milestones approved by the user and closed, moved out of [plan.md](plan.md) so that sessions do not read them at startup. Kept as history and as the reference level of detail for task lists (M1). Not read at the start of a session.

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

---

## M7 — Movement filters

**Goal:** find movements quickly in Movimenti: by text, and by several values of the same filter at once (asked by the user, 2026-12-02).

**User reviews:** the filters in Movimenti on the computer and on the iPhone, with their real data.

**Needs from the user:** nothing.

- [x] **M7-T1 Plan this milestone.**
- [x] **M7-T2 Search by text.** A search field in the filters of Movimenti: matches the security's name, ticker and ISINs, the note and the tax kind; case and accents ignored, every word must match. Works offline (assets and movements are on the device).
- [x] **M7-T3 Several values per filter.** Portfolio, type, broker and year each accept several values (for example purchases and sales); a pill opens a list of check boxes, "Tutti" clears it. Export and selection follow the filtered list.
- [x] **M7-T4 Review scenario and note.** Playwright covers both filters; review note.
- [x] **M7-T5 Review scenario runs again** (user, 2026-12-02). The invented Directa fixture held a gold ETC no price source finds, so the M5 scenario stopped at the import; replaced with one they find.

**Exit criteria:** both filters work in the running app at desktop and iPhone sizes, also offline; the user approves.

**Closed 2026-12-02 by the user.**

## M8 — Fixes from use

**Goal:** fix what the user finds while using the app (opened 2026-12-02).

**User reviews:** each fix in the running app.

**Needs from the user:** nothing.

- [x] **M8-T1 Plan this milestone.**
- [x] **M8-T2 Movimenti keeps its state** (user, 2026-12-02). Search, filters and selected movements are no longer lost when opening a movement and coming back: they are kept for the session (`sessionStorage`), cleared on sign-out and when the app is closed.

**Exit criteria:** every fix works in the running app; the user approves.

**Closed 2026-12-02 by the user.**

## M9 — Portfolio order

**Goal:** the user chooses the order of the portfolios (asked by the user, 2026-12-03); that order is used everywhere portfolios are listed.

**User reviews:** reordering in Portafogli on the computer and on the iPhone, then the tabs of Totale.

**Needs from the user:** nothing; the way to reorder (a handle to drag) was chosen on 2026-12-03.

- [x] **M9-T1 Plan this milestone.**
- [x] **M9-T2 Reorder portfolios.** Position per portfolio (migration keeps the creation order), `PUT /portfolios/order` with every portfolio exactly once, a new portfolio goes last; in Portafogli a handle to drag with mouse or finger, arrows from the keyboard, saved on drop, the list changes at once and comes back if the server refuses; disabled offline. Review scenario in Chromium and WebKit at iPhone size.

**Exit criteria:** the chosen order survives a reload and shows in tabs, sidebar, pickers and filters; desktop and iPhone; the user approves.

**Closed 2026-12-03 by the user**, asking for the release straight away.

## M10 — Statistics

**Goal:** a Statistiche page with statistics and infographics for one portfolio or the Total, over a chosen horizon (asked by the user, 2026-12-03; the user chose every proposed statistic, plus the annualised return per security and extras at Opus's choice).

**User reviews:** the page on their real data, on the computer and on the iPhone, for the Total and one portfolio, on a few horizons.

**Needs from the user:** nothing.

- [x] **M10-T1 Plan this milestone.** domain.md "Statistics" (formulas and Example Q), concept, design, this list.
- [x] **M10-T2 Calculation engine, statistics.** In `packages/domain`: returns by month and year, benchmark per year, drawdown, market days, volatility and records, distribution, gain breakdown, securities, concentration, deposits over time, counts. Golden fixtures for Example Q computed by a sub-agent from domain.md only.
- [x] **M10-T3 Statistics API.** `GET /api/statistics` for one portfolio or the Total and a horizon (`1m`, `ytd`, `1y`, `max`, custom); per-security series built from the same positions as the overview. Measured on 10 years and 50 securities whose prices move every day: about 1 s for max, 0.4 s for a year, then kept until the data changes.
- [x] **M10-T4 Statistiche page.** Sidebar entry and "Analisi" on the phone; portfolio picker and horizon; cards as in design.md (heat map, drawdown, distribution, waterfall, securities, deposits, fees and concentration, key figures); kept for offline use like the other figures; desktop, iPad and iPhone.
- [x] **M10-T5 Review scenario and note.** Playwright covers the page; upgrade from the M9 image; review note.
- [x] **M10-T6 Fixes from the milestone code review.** Statistics kept per clamped horizon, at most five per series; the year table kept too; the drawdown chart starts at 0 on `s`. Accepted: the per-position series stay in the shared series cache (memory, not correctness).

**Exit criteria:** every statistic in domain.md "Statistics" is on the page and agrees with Example Q; desktop and iPhone; the user approves.

## M11 — Cash accounts and goals

**Goal:** the user tracks their cash beside the investments: cash accounts with a balance they correct by hand, transfers between accounts, goals that lock part of the cash, and a net worth figure (asked by the user, 2026-12-03; concept "Cash accounts and goals").

**User reviews:** creates their real accounts and goals, corrects a balance, transfers, locks cash, on the computer and on the iPhone; checks that the Total and the returns have not changed.

**Needs from the user:** nothing.

- [x] **M11-T1 Plan this milestone.** domain.md "Cash accounts and goals" (rules and Example R), concept, design, this list.
- [x] **M11-T2 Data model and engine.** Migration: cash accounts and goals (owner on both), cash movements, locks; decimal `TEXT` columns with `CHECK`; migration test from the M10 schema with data. In `packages/domain`, pure: balance at a date, locked, available, short accounts, totals, net worth, daily cash series, the check on a lock, the difference of a correction, the corrections left by a deleted account. Fixture from Example R.
- [x] **M11-T3 Cash API.** Accounts: create (with opening balance and date), rename, delete. Corrections and transfers: create, edit, delete. `GET /api/cash` (accounts with balance, locked, available and short; goals with locked, progress and flag; totals; net worth) and the cash series by horizon, total or one account. Goals: create, rename, target, delete; set the locks of a goal. Owner scoping tested (user A never sees or moves B's cash); contract regenerated.
- [x] **M11-T4 Liquidità page and accounts.** Sidebar entry and tab on the phone; headline (cash, available, locked); accounts with balance, locked and available; account page with its movements and the balance after each; forms for a new account, a correction (live summary: difference and today's balance) and a transfer; edit and delete of a movement; chart of cash over time; "Patrimonio" card here and in Totale. Kept for offline viewing and read-only without a connection, like the rest. Desktop, iPad, iPhone.
- [x] **M11-T5 Goals.** List of goals with locked, target and progress; form with name, target and the amount locked on each account (available shown, refusal explained); short accounts and their goals flagged, with the way to fix it; delete of a goal and of an account with what goes.
- [x] **M11-T6 Review scenario and note.** Playwright covers Example R's steps in the running app; upgrade from the M10 image keeps data and leaves the Total unchanged; cash in the backup and restore; code review of the diff and its fixes; review note.

- [x] **M11-T7 Locked and available in two colours** (user's review, 2026-12-03). The bar of each account shows locked and available in two colours; the same bar under the headline of Liquidità and of an account.

**Exit criteria:** every row of the concept's "Cash accounts and goals" table works in the running app and agrees with Example R; the numbers of the portfolios are unchanged; desktop and iPhone; the user approves.

## M12 — Trade Republic import

**Goal:** the user imports Trade Republic's transaction export with a ready-made preset (asked by the user, 2026-12-03): only the rows of a security, bonds with their accrued interest, the taxes of each trade.

**User reviews:** the import of their real Trade Republic file, then positions and taxes against the broker.

**Needs from the user:** nothing; their export is in `private/` (never committed).

- [x] **M12-T1 Plan this milestone.** domain.md "CSV import" (tax on a trade row, unit prices, rows left out, Trade Republic), concept, this list.
- [x] **M12-T2 Trade Republic preset.** Mapping options `onlyWith` and `unitPrices`; the tax of a trade row as a tax movement; built-in preset recognised by its columns; contract regenerated; tests on invented rows; `publish.sh` also checks for the ids, IBANs and names of a Trade Republic export. Checked in the Docker image with the real file: 209 movements, no issue, cash equal to the file's to the cent.

- [x] **M12-T3 Publish check reads each export apart.** An export without its last newline joined the next file's header to its last row, and the check stopped on its own test files.

- [x] **M12-T4 Crypto-assets** (user's review, 2026-12-03: Bitcoin was not recognised; the user chose a type of its own). Type `crypto` (migration 0011, D33); onvista pair in euro found by symbol (`resolve-many` takes symbols) and by name; a symbol that is not an ISIN is the ticker, and a crypto-asset is matched by it; no countries; latent tax 33%; "Cripto" in the UI. Checked in the Docker image with the real file: all 209 movements imported, Bitcoin priced.

**Exit criteria:** the real file imports in the running app without issues; the user approves.

## M13 — English interface

**Goal:** the app can be used in English (asked by the user, 2026-12-03): each account chooses Italian or English in the settings, kept on the server; until it chooses, the device's language. Numbers, amounts, dates and typed numbers follow the language (D34).

**User reviews:** switching language in the settings, on the computer and on the iPhone; the main screens and a movement entered in English.

**Needs from the user:** nothing.

- [x] **M13-T1 Plan this milestone.** concept (Language), D34, design, architecture, guardrail 5, this list.
- [x] **M13-T2 Language of the account on the server.** Migration 0012 `users.language` (nullable, `it` | `en`); `/auth/me` and login return it; `PATCH /auth/me` sets or clears it; contract regenerated; tests.
- [x] **M13-T3 Formats follow the language.** `format.ts` per locale (`it-IT`, `en-GB`): amounts, percentages, dates, axes, country names, sizes; typed numbers parsed and shown in the language's style; CSV export in the language's format; `<html lang>`; tests for both languages.
- [x] **M13-T4 English texts.** `en.json` with the same keys and placeholders as `it.json`, checked by a test.
- [x] **M13-T5 Choosing the language.** Device language before sign-in and while the account has no choice; a "Language" choice in Settings (device, Italiano, English) that switches at once, offline cache included.
- [x] **M13-T6 Review scenario and note.** Playwright switches to English and checks a few screens and a typed amount; upgrade from the M12 image keeps data; code review of the diff; review note.

- [x] **M13-T7 Fixes from the code review.** An English comma before three digits groups thousands in every field ("1,500" was 1.5 in a price); a language changed on another device waits for the next start instead of remounting a form.

**Exit criteria:** every screen readable in English with English formats; Italian unchanged; the user approves.

## M14 — Theme choice

Requested by the user on 2026-12-03 ("aggiungi il tema light"). The light theme already existed but followed the system only; the user chose a choice in Settings (System / Light / Dark), kept per device (D35).

**Exit criteria:** in Impostazioni the user picks System, Light or Dark; the choice applies at once, lasts across reloads and sign-outs on that device, works offline, and the page never flashes the other theme while opening. System behaves as before.

- [x] M14-T1: refine the milestone; design.md, decisions.md (D35).
- [x] M14-T2: theme choice. `data-theme` on the root set before the first paint by a small script in the page head (the CSP forbids inline scripts), the script also resolves System and sets `theme-color`; light tokens under `[data-theme="light"]`; "Aspetto" card in Impostazioni with a segmented control, outside the editing lock so it works offline; it, en; unit test; e2e scenario `e2e/m14-scenario.ts` in `run.sh`.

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
- [x] **M15-T11 Fixes from the review.** Allocation card: the plan form's CSS shared the card's class names and overrode it (a long name ran out of the card, the security's progress bar had no width), the form's classes are now `plan-edit-*`; long security names wrap; one bar per class (track the whole portfolio, fill the current weight, a tick at the target) instead of two bars scaled to the longest, as the user chose.

**Exit criteria:** every row of the concept's "Savings plan (PAC)" rules works in the running app; with the sheet's inputs the app shows the sheet's figures (checked by the user; Example S, with invented data, by the tests); the numbers of the portfolios are unchanged; desktop and iPhone; the user approves.

**Not in this milestone:** the sheet's "Glide" (suggested path of the percentages year by year): a later milestone, as the user chose.

## M16 — Theme switch in the top bar

User's request of 2026-12-04: on desktop and iPad, switching between light and dark always one click away, top right.

- [x] **M16-T1 Theme switch.** A sun/moon icon button in `TopBar`, before "Movimento", hidden on phone; a click sets the opposite of the theme on screen (light or dark, D35's device choice). The choice becomes one shared store (`useSyncExternalStore`), so the switch and the Impostazioni card stay in step. e2e: `m14-scenario.ts` extended.
- [x] **M16-T2 Review** (`docs/reviews/M16.md`).

Exit criteria: on every page of desktop and iPad the switch flips the theme at once and the choice lasts across reloads; Impostazioni shows it; the iPhone layout is unchanged.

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
- [x] **M17-T7 Review scenario and note.** `e2e/m17-scenario.ts` covers the seven on the review data; upgrade from the previous image; Italian and English strings; scoped code review; `docs/reviews/M17.md`.

- [x] **M17-T8 Fixes from the milestone code review.** Price and purchases: a position closed before a split recorded only in another portfolio is drawn in today's units like its price; prices keep eight decimals (a crypto-asset under a cent). Review scenarios: selectors that the new cards made ambiguous are exact; the old image's scenario also skips the benchmark when onvista answers 429.

**Exit criteria:** every number of the seven agrees with its example in domain.md; each chart works on desktop, iPad and iPhone, in both themes and both languages, and offline in the installed app; `npm run check` and the review scenario pass; the user approves.

## M18 — Horizon of the positions list, total gain and more charts

Request (2026-12-07): in the positions list, a way to choose the horizon of the gain/loss column (since always, day, week, month, …).

Exit criteria: the list of Totale and of a portfolio has a horizon switch `Sempre · 1G · 1S · 1M · YTD · 1A`, kept on the device; `Sempre` shows the gain/loss on cost as today; any other shows, per security, its change in EUR and its return (TWR) over the horizon, the same figures as the map; on iPhone the figures under the value follow the same choice.

- [x] M18-T1: horizon switch on the positions list (web only, data from `/api/positions/map`); design.md; e2e step.
- [x] M18-T2: close: `npm run check`, `npm run e2e`, manual check, review note.
- [x] M18-T3 (asked on 2026-12-07, chosen by the user): "Guadagno totale" in the headline (value − net deposits + income, % on net deposits); four more portfolio charts: Versato (value and net deposits), Guadagno, Rend. semplice, Drawdown; domain.md "Total gain and simple return" with Example E continued; e2e steps.
- [x] M18-T4: close again: check, e2e, review note, test image; `e2e/run.sh --only` (asked by the user: the full run takes about 25 minutes).
- [x] M18-T5 (asked on 2026-12-07): gain/loss on cost over time (the figure of Getquin); "Guadagno" becomes one chart with `Sul carico · Totale` and `€ · %` ("Rend. semplice" folded into it, chosen by the user); realised gains as a percent of the cost of what was sold.
- [x] M18-T6 (asked on 2026-12-07): the percentage under gain/loss, total gain and realised gains in `gain` / `loss`; a tooltip on each chart kind and gain choice saying what it shows.
- [x] M18-T7: close: full e2e, scoped code review (no defects; the realised percent's wording fixed in domain.md); approved by the user on 2026-12-07.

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
- [x] **M19-T2 Composition data.** The asset mix and the sectors of an ETF, stored next to its countries.
  - `prices/countries.ts` becomes the composition source: from the one `breakdowns` answer, countries (as today), `instrumentBreakdown` → classes, `branchBreakdown` → sectors. Stocks, bonds, ETC/ETNs and crypto-assets: no new request.
  - Classes: `equity` (Aktien), `bond` (Anleihen, Renten), `cash` (Barmittel…, Geldmarkt, Kasse), `commodity` (Rohstoffe, Edelmetalle), else `other` (Fonds, Derivate, Sonstige…). Sectors: a fixed list of about a dozen keys (GICS-like, plus `government` and `other`) with a table of the German names seen; a name not in the table counts as `other` and is logged once, never guessed.
  - Migration 0015: `asset_mix (asset_id, class, percent)` and `asset_sectors (asset_id, sector, percent)`, same shape and checks as `asset_countries`; it empties `asset_profiles` so that every asset is asked again at the next start (countries are rewritten by the same refresh; a failure leaves the old ones).
  - Same weekly refresh, same rules as the countries: negative or absurd percentages dropped, the date of the breakdown in `asset_profiles.as_of`.
  - Fixtures recorded for: an equity ETF (the one already there), a bond ETF, a multi-asset ETF, a gold ETC (nothing published). Record the German names of at least ten ETFs of different kinds to fill the two tables.
  - Docs: decisions.md D18 extended; architecture.md if the service is renamed.
- [x] **M19-T3 Asset classes in the engine and the API.**
  - domain.md "Allocation", new part **Class**: a security's class weights are: the user's choice (100% of one class) if there is one; else `stock` → equity, `bond` → bond, `crypto` → crypto, `etc_etn` → commodity, `etf` → its published mix (what is missing to 100 is other; over 100 divided by the sum, as for the areas); an ETF without a mix is **unassigned**. Example L continued with a bond ETF, a multi-asset ETF and a choice by hand; expected values from a sub-agent that sees domain.md only (workflow, sub-agents).
  - `packages/domain` `allocation()`: a `class` grouping from `Holding.classes`; pure, no I/O.
  - Migration 0016: `asset_class_choices (owner_id, asset_id, class)`, one row per user and asset, deleted with either. A choice is the user's own even on a shared asset (D15 untouched).
  - API, additive: `byClass` in `GET /allocation`; `GET /assets/:id/composition` (classes, areas with countries, sectors, `asOf`, the user's choice, and for each part whether it is published or derived from the type); `PUT /assets/:id/class` with a class or `null` for automatic. OpenAPI and the generated client updated.
  - Tests: engine against the fixture of Example L; API: owner scoping of the choice (a user never sees or changes another's), an asset the user cannot see is 404.
- [x] **M19-T4 Allocation by class (web).**
  - `AllocationView`: grouping "Classe", first in the switch; "Tipo" stays as it is. Same list, bars and palette rules as the other groupings; "Non assegnato" last, as for the areas. Available in the page and in the Overview card.
  - The device's saved grouping is kept; a device with none starts on "Classe".
  - Texts in it/en, an (i) saying that ETFs are split by what they hold and that the class of a security is changed from its page. design.md. e2e step on Totale and on a portfolio.
- [x] **M19-T5 Composition card on the position page (web).**
  - After "Prezzo e acquisti": card "Composizione" with three blocks, each only when it has data: Classe (one stacked bar with legend), Area (areas, each opening on its countries, as in Allocazione), Settori (bars, largest first, "Altro" last). Under the title "Dati al <date>" when the source gives one.
  - "Classe" control: `Automatica` or one of the classes; saving it changes the card and every allocation of the user at once. Disabled offline.
  - Empty state per kind: ETC/ETN and crypto-assets ("la fonte non pubblica la composizione"), an ETF not yet asked or unknown to the source.
  - iPhone and iPad widths checked in WebKit; texts in it/en; design.md; e2e step on an ETF and on a bond.
- [x] **M19-T6 Close.** `npm run check`; full `npm run e2e` (onvista answered again on 2026-12-08: the benchmark step owed since 2026-12-04 should run); scoped code review of the diff of `apps/server` and `packages/domain`; manual check of the three new things; review note `docs/reviews/M19.md`; test image.

Approved by the user on 2026-12-08 (merge to `main` asked on 2026-12-08); review note [reviews/M19.md](reviews/M19.md). After review: M19-T6 matched a placement ISIN only to a retail issue (code review finding, D39).

## M20 — Gain chart from the start of the range

Request (2026-12-11): the gain chart showed the same percentage whatever the range, because every point was counted from the first movement; the user wants it to start from 0 at the start of the range. Chosen by the user on 2026-12-11: "as if bought at the start of the period" (the value at the start becomes the cost), not the same curve shifted to zero.

Exit criteria: in "Guadagno", with `Sul carico` or `Totale`, in € or %, the first point of `1S`, `1M`, `YTD`, `1A` and of a custom range is 0 and the curve is the gain of the range; over `Max` nothing changes and the last point is the headline; on `1G` the last month, from 0.

- [x] **M20-T1 Plan and formulas.** This list; domain.md "Gain over a horizon" with Example E over `(1, 4]`; design.md and concept.md.
- [x] **M20-T2 Engine, API and chart.** `rebasedCost` in `packages/domain/src/series.ts` (per position, from its value at the start); `performance` takes the positions for its points and gives `gain`, `gainBase`, `simple`, `cost` (now `K′`), `onCost`, `onCostPercent` over the horizon; expected values of the example computed by a sub-agent from the formulas only; API contract and generated client; tooltips and hints of the chart in both languages.
- [x] **M20-T3 Close.** `npm run check`; `e2e/run.sh --only m17` (review scenario with the new step on the gain of the month, M17 and M11; the benchmark step skipped, onvista 429); review note `docs/reviews/M20.md`; test image `2026.12.11-adaad6d`.

Approved by the user on 2026-12-11 (merge to `main` and release of `latest` asked on 2026-12-11); review note [reviews/M20.md](reviews/M20.md).

## M21 — Headline: gain of the horizon under the value, TWR beside it

Request (2026-12-11): under the current value the amount was the change of the horizon in euro and the percent its TWR, which is not the ratio of the two and misleads (−11,99 € next to +31,69%). The user wants the gain in euro with its own percent there, and the TWR where the total gain was. Chosen by the user on 2026-12-11: the line under the value keeps following the horizon of the chart (gain of the horizon and its simple return; over `Max` the total gain on net deposits), the TWR of the horizon takes the third headline figure, and the total gain since the first movement takes the TWR's place among the figures below.

Exit criteria: under the value, euro and percent are the total gain of the horizon and its simple return (domain.md "Gain over a horizon"), the last point of the chart Guadagno → Totale; over `Max` they are the total gain and its percent on net deposits; the third headline figure is the TWR of the horizon; the second figure below is the total gain since the first movement, whatever the horizon; every (i) says what its figure is, in both languages.

- [x] **M21-T1 Plan and documents.** This list; domain.md (the simple return of the horizon as a number of the performance), design.md and concept.md.
- [x] **M21-T2 Engine, API and headline.** `simple` on the performance (domain, API contract, generated client); the headline and the figures below in `OverviewPage`; strings and hints in Italian and English; review scenario.
- [x] **M21-T3 Close.** `npm run check`; `e2e/run.sh --only m13` (review scenario with the new steps on the line under the value, and the English interface; the benchmark step skipped, onvista 429); no code review sub-agent (a few lines of the engine, covered by tests); review note `docs/reviews/M21.md`; test image `2026.12.11-4d8cc0f`.

Approved by the user on 2026-12-11 (merge to `main` and release of `latest` asked on 2026-12-11); review note [reviews/M21.md](reviews/M21.md).

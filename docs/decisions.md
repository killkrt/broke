# broke — Decisions

Decisions that a future session needs in order not to reopen them. Product decisions are in [concept.md](concept.md); this log covers how the product is built. Newest last. Keep each entry to the decision, the reason, and what it rules out.

## D1 — Milestones are vertical slices (2026-11-29, user)

Backend and web app are delivered together per feature group; iOS follows on the finished API. Reason: the user reviews at the end of each milestone by using the product, and a backend-only milestone gives them nothing to try. Replaces the concept's original backend → web → iOS order.

## D2 — Design comes from the user's reference, validated with mockups (2026-11-29, user)

The user supplies reference material; M0 turns it into [design.md](design.md) and navigable mockups, approved before any real screen is built. Rules out designing while building.

## D3 — iOS client is native SwiftUI (2026-11-29, user; replaced by D27)

Reason: best result on iPhone and iPad, and widget and offline are standard cases. Accepted cost: two user interfaces to keep aligned. Rules out a wrapped web app and React Native. Consequence: the API contract must generate a Swift client.

## D4 — Backend is TypeScript (2026-11-29, delegated to Opus by the user)

The user asked for the choice between Rust and TypeScript to be made on efficiency and practicality for Opus, ignoring their own language skills. TypeScript wins on one language and one toolchain across backend and web, shared domain types and calculation engine, and a much faster edit–test loop. Accepted cost: weaker compile-time guarantees than Rust, covered by guardrails 1, 2 and 4 in [plan.md](plan.md) (exact decimals, independently verified golden tests, generated contract) plus strict compiler settings and runtime validation at every boundary.

## D5 — Documents in English, communication with the user in Italian (2026-11-29, user)

All documents are in English, `CLAUDE.md` and `concept.md` included, so that Opus works from one language. Review notes, other material written for the user to read, and all conversation with the user are in Italian. The app's interface is Italian regardless (English added later, D34).

## D6 — One container, server also serves the web app (2026-11-29, Opus)

The Node server serves the built SPA from the same origin as the API. Reason: one image and one volume to install on Unraid; no CORS; cookies stay simple. Rules out a separate web server container. Images are built for amd64 (the user's Unraid PC) and arm64 (development Mac).

## D7 — npm workspaces, Node 26 running TypeScript directly (2026-11-29, Opus)

No build step for the server: Node's type stripping runs the sources, so only erasable TypeScript is allowed (no enums, namespaces or parameter properties). Type checking is a separate step in `npm run check`. Rules out pnpm (not bundled with Node 26) and a transpiler for the server.

## D8 — Fastify + Zod, OpenAPI generated and committed (2026-11-29, Opus)

Route schemas are written once in Zod; they validate at runtime and generate `api/openapi.json`, from which the web and Swift clients are generated (guardrail 4). The committed file is checked for freshness so a contract change is always visible in a diff.

## D9 — SQLite with Kysely and forward-only migrations (2026-11-29, Opus)

Few users, one file, trivial backup. Kysely gives typed queries without an ORM's hidden behaviour and has a built-in migrator. Migrations run at startup and are never edited once merged (guardrail 7). Rules out Postgres unless concurrency becomes a problem.

## D10 — Decimals as strings end to end (2026-11-29, Opus)

`TEXT` in SQLite, strings in JSON, `decimal.js` in code, `Decimal` in Swift. Reason: guardrail 1; JSON numbers become binary floats in JavaScript and Swift. Rules out SQLite `REAL` and JSON numbers for any amount, price, quantity or rate.

## D11 — Opaque session tokens, cookie for web, bearer for iOS (2026-11-29, Opus)

One sessions table serves both clients; tokens are stored hashed and can be revoked. Passwords use scrypt from `node:crypto`, avoiding a native dependency. Rules out JWTs (no revocation) and an external identity provider.

## D12 — Biome and Vitest (2026-11-29, Opus)

One fast tool for lint and format; one test runner across packages. Playwright is added in M1 for the review scenarios.

## D13 — Price sources: Borsa Italiana first, onvista second, ECB for FX (2026-11-29, user)

From the M0-T2 spike (2026-11-29). Yahoo answers HTTP 429 to server clients and Stooq serves an anti-bot challenge, so neither can be relied on. Borsa Italiana's chart service (unofficial, keyless) covers everything listed in Milan, BTPs and MOT bonds included: about 10 years of daily closes and one-minute bars of the last session, about 15 minutes delayed. onvista (unofficial, keyless) provides search by ISIN, ticker and name and covers German venues. FX comes from the ECB data API (official), with Frankfurter as backup. ISIN → Milan ticker through OpenFIGI.

The user knowingly accepts the grey area of Borsa Italiana's terms (personal use only, no storage on servers) for a private cache on their home server. Both equity sources are unofficial and may change: each is a `PriceProvider` with recorded fixtures, assets keep their (provider, key) binding with a user override, and manual price is always available. US stocks in USD: onvista covers the one the user traded in 2024 (closed); the user holds none today. Twelve Data with a user key is the fallback if onvista falls short. History deeper than 10 years is not available for free.

Coverage check on the user's real securities (Directa export, 55 securities traded since April 2024: ETFs, ETCs, a crypto ETP, Italian and foreign stocks, BTPs, BOTs, a foreign government bond): every security has daily history from before its first trade. 52 come from Borsa Italiana (matured BOTs and BTPs included; 47 also have intraday bars), the 3 bought outside Milan (two on Xetra, one in the US) from onvista. None needs a manual price today. Resolution order per asset: Directa ticker → Borsa key (`<ticker>.ETF`, `<ticker>.MTA`, `<ISIN>.MOT` for `M.` tickers), then OpenFIGI, then onvista by ISIN. The per-security table is in `private/price-coverage.md` (not versioned).

## D14 — Price layer details (2026-11-29, Opus)

Borsa Italiana daily rows carry Borsa's reference price (second column), used as the daily close; the latest price is the last one-minute bar's close, falling back to the last daily close. Intraday times arrive as Rome wall-clock encoded as UTC and are converted. While a client has polled in the last 5 minutes the server refreshes latest prices every minute during trading hours (09:00–18:00 Rome, Monday–Friday) and every 30 minutes otherwise, and adds the day's closes once after 18:30. Provider JSON is parsed keeping the source text of numbers (no floats). Tests replay fixtures recorded by `apps/server/scripts/record-price-fixtures.ts`; an unrecorded request fails the test. OpenFIGI supplies Milan tickers and, for bonds, issuer sector and coupon/maturity (e.g. "BTPS 3.35 05/14/30"), used only to prefill the form.

## D15 — Assets: shared listings, verified bindings (2026-11-29, Opus)

An asset with a provider binding is shared reference data, unique per (provider, key); creating it again returns the existing one. Its identity (ISINs, ticker, exchange, currency) is rebuilt on the server from the provider; the creator only confirms name, type, tax class and bond fields. Shared assets can be corrected only by an administrator (M1 code review: any user could otherwise change everyone's numbers; confirmed by the user on 2026-11-29). Assets entered by hand belong to their creator, who can edit them. Known limit: bonds found on MOT are assumed to be in EUR. Until manual prices exist (M2-T8) a position without any provider price is valued at the price of its latest movement, flagged in the API and the UI.

## D16 — Sessions and errors (2026-11-29, Opus)

Sessions last 30 days, sliding (refreshed at most hourly). Login is throttled after 5 failures in 15 minutes per username or 20 per address; an attempt is counted before the password check, so parallel requests cannot bypass the limit. Behind a reverse proxy set `TRUST_PROXY=1` so the client address and https are read from its headers. Every API error is `{ error: code, details? }`; the server never sends user-facing text, the clients translate the code (guardrail 5).

## D17 — Valuation series: computed on request, prices as published (2026-11-30, Opus)

The daily series is not stored: it is rebuilt from movements, closes and rates, and cached in memory until any row of the database changes (`total_changes()` on the only connection). Measured on 10 years and 50 securities: about 0.5 s to build, 0.1 s afterwards. Reason: no derived data to migrate or keep in step with edits of old movements.

Closes are stored as the source publishes them. Both sources restate their past after a split (checked on NVDA 2024 and TSLA 2022), so the engine brings them back to the units of each day using the recorded splits (domain.md "Prices and splits"); a load overlaps the last week and downloads everything again when a stored close differs by more than 1%. Borsa publishes a day's close only overnight: the current day is never stored as a close, its latest quote stands in. History loads at startup and whenever the last close is older than the last weekday, at most every 3 hours per security, with no client needed; this replaces the evening and morning loads of D14.

Intraday bars stay in memory (they arrive with the latest price, no extra requests) and are lost on restart, then fetched again when someone opens "1G".

Charts are drawn by hand in SVG (two components), no chart library: the mockups' look, crosshair and dashed stretches are small, and the SwiftUI app will redraw them anyway. Points become numbers only to place pixels; text is formatted from decimal strings.

## D18 — Analysis data: countries and indices from onvista (2026-11-30, Opus)

Checked on 2026-11-30: `funds/ISIN:…/breakdowns` (`countryBreakdown`, German names, month-end data), `stocks/ISIN:…/snapshot` (`company.isoCountry`), `bonds/ISIN:…/snapshot` (`bondsIssuer.isoCountry`). Borsa Italiana and OpenFIGI have nothing equivalent. Country names are mapped to ISO codes through `Intl.DisplayNames` in German plus a few exceptions; what is not recognised counts as "other" rather than being guessed. Weights live in their own tables and are refreshed weekly in the background; a failure leaves the last ones. Since M19 (2026-12-08) the same `breakdowns` answer also gives what a fund holds by class (`instrumentBreakdown` → `asset_mix`: equity, bond, cash, commodity, other) and its sectors (`branchBreakdown` → `asset_sectors`), in `prices/composition.ts`; stocks, bonds, ETC/ETNs and crypto-assets need no new request. Both are mapped through fixed tables of the German names seen in about thirty ETFs on 2026-12-08; a name not in a table counts as other and is logged once, never guessed. Sector keys follow the source's broad groups rather than GICS (it lists IT and telecoms together and consumer goods as one): technology, financials, consumer, industrials, health_care, energy, materials, utilities, real_estate, cash (the source lists cash among sectors) and other. Funds of government bonds publish no sectors, so there is no `government` sector. Some funds publish no class mix (Vanguard LifeStrategy: countries only). Migration 0015 emptied `asset_profiles` so that every asset was asked again; a refresh that gets an answer replaces countries, mix and sectors together, one that gets nothing leaves them.

Indices, and securities chosen as a benchmark that nobody has added to hold, are rows of `assets` marked `compare_only` (an index has type `etf`, since the type has a closed check and rebuilding a table everything references is not worth it), so prices and history need no second path; `owned().assets()` leaves them out, so they cannot be searched, held or edited; adding such a security through `POST /assets` turns the row into a normal one with the type and tax class the creator confirms. Each portfolio has its benchmark (`portfolios.benchmark_asset_id`) and the Total its own (`users.benchmark_asset_id`), kept on the server for web and iOS.

## D19 — CSV import: one generic engine, Directa is a preset (2026-11-30, Opus)

The engine knows kinds of row, not brokers: a preset maps columns and operation labels to them (domain.md "CSV import"). The server is stateless between steps: the client sends the file's text again with each preview and with the confirmation, and the server recomputes everything, so nothing the preview showed is trusted back. The browser decodes the file (UTF-8, else Windows-1252). Rules out per-broker parsers and temporary upload storage.

## D20 — Backup is a SQLite file, restore restarts the server in process (2026-11-30, user and Opus)

Nightly copies and download/restore for administrators were chosen by the user. Copies are made with `node:sqlite`'s online backup in `/data/backups` (`BACKUP_DIR`). Restore checks the file (integrity, schema not newer than this server, an administrator inside), leaves it as `restore.sqlite` next to the database, then stops and starts the server inside the same process, which swaps the files before opening: no dependence on a restart policy, and a crash in between is picked up at the next start. Sessions inside a restored file are dropped, so a revoked one cannot come back.

## D21 — Image built on Unraid (2026-11-30, user)

No registry: Unraid clones the private repository with a read-only deploy key and builds the image. `deploy/unraid/update.sh` uses only `docker` (git runs in a container), so no Compose plugin is needed; the image also builds with the classic builder. HTTPS comes from `tailscale serve` on the host in front of the container, which listens on 127.0.0.1 only and trusts the proxy's headers (`TRUST_PROXY=1`). Rules out GHCR and images copied from the Mac.

## D22 — API contract frozen at M5 (2026-11-30, Opus)

`api/openapi.json` as tagged `m5` is what the iOS app is built on. From there changes are additive only (new routes, new optional request fields, new response fields); anything else needs the app and the server to change together and an entry here. `import`, `admin` and backup routes are web only.

## D23 — On Unraid, optionally its own address behind a reverse proxy (2026-12-01, user)

Completes D21. For containers that live on their own network with a reverse proxy in front for HTTPS, `NETWORK`, `IP` and `PROXY` in `config.env` give the container a fixed address there instead of a published port. Such an address is reachable by the whole LAN, so `TRUST_PROXY` takes the proxy's address: forged `X-Forwarded-*` from anyone else is ignored. `PROXY` is mandatory, since without it every client would share the proxy's address in the login limit. `tailscale serve` stays the default. Updating stays a command (the user's choice over a User Scripts button and GHCR).

## D24 — Image in a registry, Unraid template (2026-12-01, user)

Replaces D21 as the main way; `update.sh` stays as the alternative without a registry. The user wants broke managed from Unraid's Docker tab like any other container (updates). `deploy/release.sh` on the Mac builds linux/amd64 and pushes `:<version>` and `:latest`, without attestations so that the tag is one plain manifest. No CI: a self-hosted runner would need the Docker socket, root on the server in practice. Rules out GHCR (a public image would expose the server's code) and a compose file that clones the repository (no update notice, builds on the server). Unraid's own Tailscale switch is untested: it changes the entrypoint, and probably clashes with the unprivileged user and read-only filesystem.

## D25 — Private Docker Hub (2026-12-01, user)

Sets the registry of D24, the rest stands. The image is private: `release.sh` stops if Docker Hub shows the repository without a login. Visibility replaced by D31.

## D26 — Directa notes in PDF become Directa CSV rows in the browser (2026-12-01, Opus)

Completes D19. The browser extracts the text (pdf.js, loaded only when a PDF is opened) and `packages/domain` turns the notes into the text of a Directa CSV, so the server, its contract and the duplicate rules are untouched. Anything not understood is refused instead of guessed: only purchases have been seen on real notes; sales follow the CSV's rules and must add up to the cent; bonds are refused until there is a sample. Rules out reading PDFs on the server and any other broker's PDF without samples.

## D27 — Installed web app (PWA) instead of a native iOS app (2026-12-01, user)

Replaces D3; M6 becomes the PWA and M7 disappears. Reason: without the Apple Developer Program (99 $ a year) a native app stops opening every 7 days, and the user does not want to pay more than a commercial service to use their own app. Accepted cost: no widget, a less native feel, offline storage that iOS may erase. Rules out TestFlight, a free-account native build and sideloading tools (SideStore). Offline data lives only in the installed app, not in browser tabs, because figures must not stay in a shared browser (security headers, M5-T9); it is kept by the page per account, not by the service worker, so signing out can erase it. D22 stays: an installed app may be older than the server for a while, and a native client stays possible; the bearer token for `client: ios` stays in the contract, unused.

## D28 — Hand-written service worker, cache first, only in the installed app (2026-12-01, Opus)

`apps/web/sw/sw.ts`, about 70 lines, emitted by the Vite plugin `apps/web/pwa.ts` with the list of the built files and their hashes; no Workbox, because precaching one list is all it does. Files come from the device first: with the VPN off a request hangs for a long time rather than failing, so network first would make the app open slowly exactly when it matters. The hash of every file (`integrity`) keeps the files of two versions apart, and a proxy that rewrites the pages would stop the app from working offline, not from working (on a device where it is already installed, it would stay on the version it has: remove and add the icon again). A new version waits until the user accepts it ("Aggiorna") or the app is closed and opened again, so nobody loses a form. Registered only when the app is installed: a browser tab has nothing to gain from it.

## D29 — Offline data: last answers in IndexedDB, reachability by probe (2026-12-01, Opus)

Details of D27. The installed app keeps the last answers of the API (`apps/web/src/offline/`), and while it is open also asks for those of the pages not opened, so every portfolio and horizon works offline. One account at a time, erased whenever nobody is signed in; signing out without a connection erases at once and ends the session on the server at the next contact, because the cookie can only be removed by the server. Answers of another API contract are dropped at start. Whether the server is reachable is asked to it with a five-second limit: with the VPN off requests hang, and the browser's own "online" says nothing. A network error alone never signs out: only the server's own refusal of the session does. The movements list is downloaded whole and filtered in the client, so filters work offline. Rules out the TanStack persister (it stores everything in one blob and knows nothing of accounts).

## D30 — Public repository with its own history (2026-12-02, user)

Replaced by D37 (the public copy is no longer a separate tree).

The code goes public on GitHub as a new repository that starts from one commit of a cleaned tree; the full history stays in the private repository, because it holds data of the user (real movements in the CSV fixture, reference screenshots, author emails). Fixtures and examples use invented data only. `deploy/publish.sh` adds each later version as one commit, after checking the tree against the exports in `private/`; commits of this project use `noreply@noreply.com`.

## D31 — Public image on Docker Hub (2026-12-02, user)

With the code public (D30) a private image protects nothing, so the Docker Hub repository becomes public: Unraid pulls without a login and sees updates reliably. `release.sh` no longer checks the visibility. The image holds only the server sources and the built web app (`.dockerignore` leaves out `private/`, docs, deploy, tests and `.env`), so no data of the user goes in it.

## D32 — Cash rows carry their owner, joined through (owner, id) (2026-12-03, Opus)

Cash accounts, cash movements, goals and locks each have an `owner_id`, and the foreign keys from movements and locks go to `(owner_id, id)` of accounts and goals (migration 0010). The database itself then refuses a transfer or a lock that joins two owners' rows, on top of the owner scoping of every query (guardrail 6). A correction stores the difference, not the balance typed, so movements only add up and their order within a day never matters (domain.md "Cash accounts and goals"). Movements keep accounts from being deleted (`restrict`): deleting an account first turns its transfers into corrections on the other account, and deleting a user removes their cash movements first.

## D33 — Crypto-assets as a type; the CHECK widened in place (2026-12-03, user and Opus)

The user chose a type of its own for crypto-assets (Bitcoin bought on Trade Republic): priced by onvista as the pair in euro (`CRYPTO/BTCEUR@<idNotation>`), found by its symbol, no countries, latent tax 33% whatever the tax class (which stays `standard`, so the `tax_class` CHECK is untouched). `assets.type` has a CHECK, and migrations run in one transaction where `foreign_keys` cannot be switched off: rebuilding the table would make its children's foreign keys delete (cascade) or refuse (restrict) on the drop. Migration 0011 instead edits the table's text in `sqlite_schema` (`writable_schema`, the procedure SQLite documents for loosening a constraint), bumps `schema_version` and runs `integrity_check`. Node's SQLite is in defensive mode, which forbids that: `migrateToLatest` lifts it only while migrations run (`allowSchemaEdits`). A copy of the database is made before every migration (M5-T6).


## D34 — English interface: language per account, formats follow it (2026-12-03, user and Opus)

The user asked for English. Each account chooses Italian or English in the settings; the choice is a nullable `users.language` (migration 0012) returned by `/auth/me`, and null means "follow the device" (`navigator.language`: Italian if it starts with `it`, else English), which is also what the sign-in page uses. Numbers, amounts, dates and typed numbers follow the language (user's choice): English uses `en-GB` (`€1,234.56`, `3 Dec 2026`, day-first dates, euro as Europeans read it), and its inputs take a dot as decimal point and a comma as grouping. The CSV export follows it too (Italian: `;` and decimal comma; English: `,` and decimal point). Broker imports are untouched: a broker's file has its own format whatever the interface. The server sends no text, only codes, so it needs no translation. Rules out a language kept only on the device (lost per device) and English words with Italian numbers.

## D35 — Theme chosen per device, applied before the first paint (2026-12-03, user and Opus)

The user asked for the light theme, which until then only followed the system. Impostazioni gets System / Light / Dark; the user chose to keep it on the device (`localStorage`, key `broke.theme`), not in the account like the language (D34), so a Mac can stay light and an iPhone dark, the sign-in page already uses it, and it needs no migration and works offline. The theme in use is a `data-theme` attribute on the root (`light` or `dark`, never absent), and the light tokens apply under `[data-theme="light"]`, so the CSS holds each palette once. The attribute is set by `public/theme.js`, a classic script in the page head, so the page is never painted in the other theme first; an inline script would be simpler but the CSP forbids it, and the app's own module runs too late. The script also resolves "System" (and follows the system when it changes), sets `theme-color`, and applies again on the event `broke-theme` sent by Settings and on `storage` from other tabs, so the logic lives in one place. Signing out leaves the choice in place: it is not data of the account.


## D36 — Savings plan: figures computed on request, only the asked figures of ended months stored (2026-12-03, Opus)

A plan's numbers, purchases of the month and series are rebuilt from its definition, its links and the prices on every request, like the valuation series (D17): nothing derived to keep in step when an old movement is edited or linked later. The one exception is what an ended month asked, which the concept says must not change: it is written to `plan_months` lazily, the first time the plan is read or changed (or a movement of its portfolio is written) after the month ends, computed as at the month's last day, in the same transaction and before the change. It does not depend on when the user last opened the app, needs no scheduler (the server may be off at midnight), and the plan used is always the one in force at month end, since any change records first. Links are their own table keyed by (plan, movement), so a movement can stay linked to a closed plan and be linked to the new one. A plan security's price on a day is the portfolio's own unit price for that asset (`series.ts`, splits and closed-holding scales included), multiplied by the plan's units: running the valuation series on the linked movements alone would detect splits and scales from a subset and could give the same security two prices on one day. Rules out a stored snapshot of the plan's figures, and a month-end job.

## D37 — One history on gitea and GitHub, checked before every push (2026-12-04, user)

Replaces D30's separate public copy: everything (branches and tags) goes to both remotes, `gitea` and `github`. The history before 2026-12-04 still holds data of the user (real movements in old fixtures, reference screenshots, network details, the personal email), and the check below cannot recognise all of it (it came from an export no longer in `private/`), so it was not rewritten or published: `main` restarted on top of the public GitHub history (the M15 publication) with the same tree, and the old history stays on gitea only, in the branch `archive/pre-public` (tags `m0`–`m15` point into it). A pre-push hook (`.githooks/pre-push`, enabled with `git config core.hooksPath .githooks`) runs `deploy/check-data.sh` on the commits each push sends: data from the exports in `private/` (as `publish.sh` did on the tree), the strings in `private/denylist.txt`, keys and tokens, files that must stay local, and author or committer emails that are not a noreply. It refuses to send `archive/pre-public` to GitHub and lists added binary files, which it cannot read.

## D38 — Risk-free rate from the ECB; correlation on prices, one common sample (2026-12-04, Opus)

The Sharpe and Sortino ratios (M17) need a risk-free rate: the ECB's €STR, the same source as the exchange rates, kept in its own table (migration 0014, one row per published day, shared by every user) and downloaded with the rates. Before its first value (October 2019) the first one is used, as for an exchange rate; with none stored the two ratios have no value rather than a wrong one.

The correlation between securities is computed on **prices**, not on what was held when: the question is how today's portfolio moves together, so a security bought last week counts with its whole price history. All pairs use **one sample**, starting where every security has a price: a true covariance matrix, so the shares of the risk add up to 1 and can be explained; the cost is that one security with a short history shortens the sample for all, which the card says. Only provider prices count (a price entered by hand or a trade's says nothing day by day), and the matrix stops at the 15 largest securities to stay readable.

## D39 — Placement ISIN of an Italian government bond: tried through its neighbours (2026-12-08, Opus)

A BTP Valore (and other retail issues) is subscribed under a placement ISIN that no source knows: Borsa Italiana has no series for it, OpenFIGI and onvista do not know it. Its trading ISIN has the next or the previous national number (checked on 2026-12-08: `IT0005672016` → `IT0005672024`, `IT0005594491` → `IT0005594483`). So when an ISIN starting with `IT` resolves to nothing at all, its two neighbours (national number ± 1, check digit recomputed, `isinNeighbours` in `packages/domain`) are tried as `<ISIN>.MOT`. A neighbour counts only when Borsa has a price or a last close for it and OpenFIGI calls it a retail government issue (`marketSector = Govt` and `VALR` in its ticker); exactly one neighbour must count, else nothing is guessed and the answer stays "not found". The retail condition holds even for a single neighbour (M19 code review): an ordinary bond next to a number nobody knows, such as one not issued yet or a subscription whose trading ISIN is not listed yet, would otherwise get that number attached for good. The candidate is the trading listing with both ISINs, the trading one first. The placement ISIN comes from the sources' answer, not from the client, so it can be added to a shared asset of that listing that already exists (D15 holds): on search, on resolve and on creation. Not covered: movements of an asset created by hand before (the user moves them), the step-up coupon of a BTP Valore.

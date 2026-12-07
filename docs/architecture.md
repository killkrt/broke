# broke — Architecture

How the code is organised. Why each choice was made is in [decisions.md](decisions.md) (D6–D12). Product rules are in [concept.md](concept.md), formulas in `domain.md`.

## Shape

```
iPhone/iPad (PWA) ──────┐
                        ├── HTTPS over the VPN ──> one container: Node server ──> SQLite file (/data)
Browser (React SPA) ────┘                           │  serves the API and the built web app
                                                    └─> price providers (internet)
```

One Docker image runs the server, which also serves the built web app from the same origin. Deployment target: the user's Unraid server (x86-64); images are built for `linux/amd64` and `linux/arm64`.

## Repo layout

npm workspaces, one TypeScript toolchain.

| Path | What | Depends on |
| --- | --- | --- |
| `packages/domain` | Domain types, decimal helpers, the pure calculation engine. No I/O. | `decimal.js` |
| `apps/server` | HTTP API, database, migrations, auth, price providers, scheduler. | `domain` |
| `apps/web` | React single-page app. | `domain`, generated client |
| `api/openapi.json` | The API contract, generated from the server and committed. | — |
| `docker/` | Dockerfile; `compose.yaml` is at the root. | — |
| `e2e/` | Playwright review scenarios and the script that runs it against the Docker image. | — |

## Stack

| Concern | Choice |
| --- | --- |
| Runtime | Node 26 (LTS), running TypeScript directly through type stripping; only erasable syntax is allowed. |
| Language settings | TypeScript strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `erasableSyntaxOnly`. |
| HTTP | Fastify with Zod schemas on every route (`fastify-type-provider-zod`). Requests and responses are validated at runtime. |
| Contract | `@fastify/swagger` produces OpenAPI 3.1 from the route schemas; a script writes `api/openapi.json`; a test fails if the committed file is stale. |
| Clients | Web: `openapi-typescript` types plus `openapi-fetch`. On iPhone and iPad the same web app is installed on the Home Screen (D27). |
| Database | SQLite through Node's built-in `node:sqlite` (no native dependency), WAL mode, one file in `/data`. Queries through Kysely; migrations are numbered Kysely migrations, run at startup, forward only. |
| Decimals | Stored as `TEXT` in canonical decimal form; sent in JSON as strings (`"1234.56"`); computed with `decimal.js`. A number type never carries money, prices, quantities or FX rates. |
| Dates | Calendar dates as `YYYY-MM-DD` strings; instants as ISO 8601 UTC. Market dates use the exchange's local date. |
| Auth | Accounts created by an administrator. Passwords hashed with scrypt (`node:crypto`). Opaque random session tokens stored hashed in the database: an `HttpOnly`, `SameSite=Strict` cookie for the web, a bearer token for a possible native client (`client: ios`, unused). Every query takes the owner from the session. |
| Prices | One `PriceProvider` interface (search, latest, daily history, intraday); manual price is a provider. The ECB client also brings the exchange rates and the €STR (D38). An in-process scheduler refreshes latest prices while at least one client has polled in the last few minutes and keeps the daily history complete at all times. |
| Web | React, Vite, React Router, TanStack Query, `react-i18next` (`it`, `en`); numbers, dates and currency through `Intl` with `it-IT` or `en-GB`, following the account's language (D34). Design tokens as CSS custom properties. |
| Lint and format | Biome. |
| Tests | Vitest everywhere. Engine: golden examples from `domain.md` stored as JSON fixtures, computed independently. Server: API tests against an in-memory SQLite and recorded provider fixtures (no network). Web: component tests; Playwright for the review scenarios from M1. |

## Installed app

| Part | Where |
| --- | --- |
| Manifest and service worker, emitted by the build | `apps/web/pwa.ts`, `apps/web/sw/sw.ts` (D28); icons drawn by `apps/web/scripts/icons.ts` |
| Whether the app is installed; the worker's registration and updates | `apps/web/src/installed.ts`, `apps/web/src/worker.ts` |
| Server reachable or not; answers kept on the device | `apps/web/src/offline/` (D29) |
| Read-only without a connection | `components/Editing.tsx`: wrap or link through it anything that changes data |

## One command

`npm run check` runs format check, lint, type check, tests, contract freshness and the build for every workspace. It must pass before a feature branch is merged.

## Data and backup

All state is the SQLite file plus nothing else. Backup is a consistent copy of that file (SQLite online backup), every night and before every migration; restore replaces it and restarts the server in process (D20). Schema changes always ship as a migration; the user's data is never reset.

## Running

| Goal | Command |
| --- | --- |
| Install | `npm install` (Node 26) |
| Develop | `npm run dev`: server on :3000 with reload, web on :5173 proxying `/api` |
| Check everything | `npm run check` |
| Regenerate the contract and web client after changing a route | `npm run contract` |
| Review scenario in the Docker image (real browser, real price sources; `--upgrade-from main` first runs the previous image's own scenario, upgrades the volume and checks the data is unchanged through `e2e/snapshot.ts`) | `npm run e2e` or `./e2e/run.sh --upgrade-from main`; `./e2e/run.sh --only m17[,m5,…]` runs the review scenario and only those after it, to check one change quickly (a milestone closes on a full run); `E2E_NAME` and `E2E_PORT` give it its own container, volume, images and port, for two runs at once |
| Re-record price provider fixtures (only when a provider changes) | `node apps/server/scripts/record-price-fixtures.ts` |
| Run as in production | `docker compose up --build`, then http://localhost:8080 (data in the `broke-data` volume) |
| Run without Docker, for someone who is not a developer | `run-broke.bat` (Windows, double-click) or `node deploy/local/start.ts`: installs, builds when the code changed, creates the first user, starts the server on :3000 and opens the browser; data in `%LOCALAPPDATA%\broke` or `~/.broke` ([install.md](install.md) §8) |
| Create a user (the first one with `--admin`) | `docker compose exec -it broke node apps/server/src/cli.ts create-user [--admin] <username> [display name]`; outside Docker `node apps/server/src/cli.ts …`. `set-password <username>` resets a password and signs out every device; `backup` and `restore <file>` (applied at the next start). |
| Push (D37) | The same refs to `gitea` and `github`. Once per clone: `git config core.hooksPath .githooks`; the pre-push hook then runs `deploy/check-data.sh` on what each push sends and stops it if a commit holds data of the user (exports in `private/`, `private/denylist.txt`, keys, local-only files, non-noreply emails). By hand: `deploy/check-data.sh main --not --remotes=github`. The old history (`archive/pre-public`) stays on gitea. |
| Image for the Unraid server | `deploy/release.sh` builds linux/amd64 and pushes to a public Docker Hub repository (`IMAGE` in `deploy/release.env`, not committed); Unraid template `deploy/unraid/my-broke.xml`. Without a registry: `deploy/unraid/update.sh` builds on the server. ([install.md](install.md)) |

Server environment: `PORT` (3000), `HOST` (`127.0.0.1` in development so a dev database is not reachable from the LAN; `0.0.0.0` in the image), `DATA_DIR` (`./data`, `/data` in the image), `BACKUP_DIR` (`backups` inside `DATA_DIR`), `WEB_DIST` (unset in development), `TRUST_PROXY` (behind a reverse proxy that sets `X-Forwarded-*`: its address, or `1` to trust whoever connects, only when nobody else can reach the port).

The image runs as an unprivileged user. On Unraid, where `/mnt/user/appdata` belongs to `99:100`, run the container with `--user 99:100`; if `/data` is not writable the server stops at startup with a message saying so. The full install guide is [install.md](install.md) (M5-T8).

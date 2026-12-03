# broke

A self-hosted personal finance app for tracking investment portfolios (stocks, ETFs, ETCs/ETNs, bonds, crypto-assets) and the cash kept beside them, with savings goals.

- Enter movements by hand or import them from broker exports (Directa, Trade Republic).
- Value, invested capital, returns, charts, allocation and statistics, with prices fetched from public sources.
- A few accounts (family and friends) on one server; every portfolio is private to its owner.
- One web app, which can also be installed on the Home Screen of iPhone and iPad (PWA) and keeps working read-only without a connection.
- The interface is in Italian, with Italian number and date formats.

## How it is built

One Node.js server (Fastify, TypeScript run directly by Node) serves both the API and the built React web app. All data lives in one SQLite file, copied every night and before every upgrade.

| Path | What |
| --- | --- |
| `packages/domain` | Domain types and the pure calculation engine |
| `apps/server` | HTTP API, database and migrations, auth, price providers, backups |
| `apps/web` | React single-page app (Vite), also the installed app |
| `api/openapi.json` | API contract generated from the server |
| `docker/`, `compose.yaml` | Docker image |
| `deploy/` | Release scripts, Unraid template, the launcher without Docker |
| `docs/` | Concept, decisions, architecture, domain formulas, design |

More in [docs/architecture.md](docs/architecture.md).

## Run it

### With Docker

```bash
docker compose up --build
docker compose exec -it broke node apps/server/src/cli.ts create-user --admin <username> "<Display name>"
```

Open http://localhost:8080 and sign in. The command asks for the password twice, at least 10 characters. Data are kept in the `broke-data` volume.

To install it on a home server behind a reverse proxy, see [docs/install.md](docs/install.md) (in Italian).

### Without Docker

You need [Node.js](https://nodejs.org) 26 or newer and an internet connection the first time.

- **Windows**: double-click `run-broke.bat`.
- **macOS and Linux**: `node deploy/local/start.ts`

The launcher installs the libraries and builds the web app (the first time and whenever the code changes), asks for the first user, starts the server and opens http://localhost:3000 in the browser. Keep its window open while you use broke; close it to stop the server.

Data and backups are kept outside the repository, in `%LOCALAPPDATA%\broke` on Windows and `~/.broke` elsewhere, so a newer copy of the code can replace the folder. `BROKE_HOME` and `PORT` change the folder and the port.

## Build and develop

Requirements: Node.js 26 or newer (it runs TypeScript directly, so the server has no build step).

```bash
npm install
npm run dev        # server on :3000 with reload, web on :5173 proxying /api
```

`npm run dev` needs a POSIX shell. On Windows, use WSL or run `npm run dev -w @broke/server` and `npm run dev -w @broke/web` in two terminals.

Create a user for development (the database goes in `./data`):

```bash
node apps/server/src/cli.ts create-user --admin <username>
```

| Task | Command |
| --- | --- |
| Lint, type check, tests, contract freshness and build, all at once | `npm run check` |
| Tests only | `npm test` |
| Regenerate the API contract and the web client after changing a route | `npm run contract` |
| Build the web app into `apps/web/dist` | `npm run contract && npm run build` |
| Run the server with the built web app, as in production | `WEB_DIST=apps/web/dist node apps/server/src/main.ts` |
| Build the Docker image | `docker build -f docker/Dockerfile -t broke .` |

### Server settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `HOST` | `127.0.0.1` | Address to listen on (`0.0.0.0` in the image) |
| `DATA_DIR` | `./data` | Folder of the SQLite database |
| `BACKUP_DIR` | `backups` inside `DATA_DIR` | Folder of the database copies |
| `WEB_DIST` | unset | Built web app to serve; unset in development |
| `TRUST_PROXY` | unset | Behind a reverse proxy: its address (CIDR allowed), or `1` to trust anyone |

### Administration

`node apps/server/src/cli.ts` (or `docker compose exec -it broke node apps/server/src/cli.ts`):

| Command | What |
| --- | --- |
| `create-user [--admin] <username> [display name]` | Create an account |
| `set-password <username>` | Reset a password and sign out every device |
| `backup` | Make a copy of the database now |
| `restore <file>` | Replace all data with a copy, at the next start of the server |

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
5. **No hard-coded user-facing text.** All strings go through i18n; numbers, dates and currency use Italian formats.
6. **Owner on everything.** Every portfolio has an owner and every query is scoped by it, so sharing can be added later.
7. **The user's data is real from M1 on.** The user enters real transactions during reviews. Every schema change ships with a migration; never require a database reset.
8. **The concept is not changed silently.** If a task shows the concept is wrong or incomplete, ask the user (workflow, questions).

## Closed milestones

M0–M11 are in [plan-archive.md](plan-archive.md), which is not read at the start of a session. When a milestone is approved and closed, move its section there.

---

## M12 — Trade Republic import

**Goal:** the user imports Trade Republic's transaction export with a ready-made preset (asked by the user, 2026-12-03): only the rows of a security, bonds with their accrued interest, the taxes of each trade.

**User reviews:** the import of their real Trade Republic file, then positions and taxes against the broker.

**Needs from the user:** nothing; their export is in `private/` (never committed).

- [x] **M12-T1 Plan this milestone.** domain.md "CSV import" (tax on a trade row, unit prices, rows left out, Trade Republic), concept, this list.
- [x] **M12-T2 Trade Republic preset.** Mapping options `onlyWith` and `unitPrices`; the tax of a trade row as a tax movement; built-in preset recognised by its columns; contract regenerated; tests on invented rows; `publish.sh` also checks for the ids, IBANs and names of a Trade Republic export. Checked in the Docker image with the real file: 209 movements, no issue, cash equal to the file's to the cent.

- [x] **M12-T3 Publish check reads each export apart.** An export without its last newline joined the next file's header to its last row, and the check stopped on its own test files.

- [x] **M12-T4 Crypto-assets** (user's review, 2026-12-03: Bitcoin was not recognised; the user chose a type of its own). Type `crypto` (migration 0011, D33); onvista pair in euro found by symbol (`resolve-many` takes symbols) and by name; a symbol that is not an ISIN is the ticker, and a crypto-asset is matched by it; no countries; latent tax 33%; "Cripto" in the UI. Checked in the Docker image with the real file: all 209 movements imported, Bitcoin priced.

**Exit criteria:** the real file imports in the running app without issues; the user approves.

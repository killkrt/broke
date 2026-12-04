# broke — Status

Updated: 2026-12-04

## Now

- **Release:** `2026.12.04-45ff20d` (M15), also `latest` on Docker Hub; tags `m0`–`m15` point into the old history (gitea only).
- **Milestone:** M17 — More charts and statistics, branch `m17-charts`, developed in the worktree `.claude/worktrees/m17-charts` because M16 (theme switch, branch `m16-theme-toggle`) was open in the main folder at the same time, waiting for the user's review. M15 approved by the user on 2026-12-04.
- **Next action:** M17-T4 (receipts by month and maturities per year). When M16 is merged into `main`, merge `main` into `m17-charts` (plan.md and status.md will conflict: keep both milestones).
- **Repositories (D37):** one history on `gitea` and `github`, every push checked by the pre-push hook (`.githooks/pre-push`). `main` restarted on 2026-12-04 on top of the public GitHub history; the old history is only on gitea, branch `archive/pre-public`.

Task-level state is in [plan.md](plan.md).

## Waiting on the user

| What | Needed for | State |
| --- | --- | --- |
| A Directa note of a sale, and of a bond | reading those notes surely (bonds are refused now) | optional |

## Open questions

None.

## Assumptions to confirm at the next review

- M17: the risk-free rate is the ECB's €STR (proposed with the question of 2026-12-04; before its first value, the first one).
- M17: where each new chart goes: net worth over time in Liquidità; the map as a switch on the positions card; receipts by month and maturities per year in Calendario; risk, rolling return and correlation in Statistiche.
- M17: the expected yield is what is expected in the next 12 months over the invested capital (and over the value), not what was received in the last 12.
- M17: the correlation uses the prices of what is held today over the whole horizon, leaves out securities priced by hand and stops at the 15 largest.
- M5-T18: the order number on the PDF is the CSV's "Riferimento ordine" (same format; no CSV yet covers 1 December). If not, the next CSV would propose those orders again.

## Milestone history

| Milestone | Review note | Outcome | Date |
| --- | --- | --- | --- |
| M0 — Foundations | [reviews/M0.md](reviews/M0.md) | approved | 2026-11-29 |
| M1 — First end-to-end slice | [reviews/M1.md](reviews/M1.md) | approved | 2026-11-29 |
| M2 — Movements and calculations | [reviews/M2.md](reviews/M2.md) | approved | 2026-11-29 |
| M3 — Returns and charts | [reviews/M3.md](reviews/M3.md) | approved | 2026-11-30 |
| M4 — Analysis | [reviews/M4.md](reviews/M4.md) | approved | 2026-11-30 |
| M5 — Import, export and going live | [reviews/M5.md](reviews/M5.md) | approved; installed on Unraid | 2026-12-01 |
| M6 — Installed app on iPhone and iPad (PWA) | [reviews/M6.md](reviews/M6.md) | approved | 2026-12-02 |
| M7 — Movement filters | [reviews/M7.md](reviews/M7.md) | approved | 2026-12-02 |
| M8 — Fixes from use | [reviews/M8.md](reviews/M8.md) | approved | 2026-12-02 |
| M9 — Portfolio order | [reviews/M9.md](reviews/M9.md) | approved | 2026-12-03 |
| M10 — Statistics | [reviews/M10.md](reviews/M10.md) | approved | 2026-12-03 |
| M11 — Cash accounts and goals | [reviews/M11.md](reviews/M11.md) | approved | 2026-12-03 |
| M12 — Trade Republic import | [reviews/M12.md](reviews/M12.md) | approved | 2026-12-03 |
| M13 — English interface | [reviews/M13.md](reviews/M13.md) | approved | 2026-12-03 |
| M14 — Theme choice | [reviews/M14.md](reviews/M14.md) | approved | 2026-12-03 |
| M15 — Savings plan (PAC) | [reviews/M15.md](reviews/M15.md) | approved | 2026-12-04 |

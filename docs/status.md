# broke — Status

Updated: 2026-12-11

## Now

- **Release:** `2026.12.11-22d8a50` (M20), also `latest` on Docker Hub, built from `main` at the merge of M20 (tag `m20`; only this file changed after it). Tags `m0`–`m15` point into the old history (gitea only), `m16` onwards into the public one.
- **Milestone:** M21 (headline: gain of the horizon under the value, TWR beside it) ready for review on 2026-12-11, on branch `m21-headline-gain`; review note [reviews/M21.md](reviews/M21.md). Test image `2026.12.11-4d8cc0f` on Docker Hub (`latest` is still M20). M20 is merged into `main` and tagged `m20`; not pushed to gitea and GitHub yet (not asked).
- **Next action:** the user's review of M21; on approval merge into `main`, tag `m21`, move the milestone to the archive.
- **Benchmark e2e owed:** on 2026-12-04 onvista answered 429 (rate limit) to this address all day, so `npm run e2e` now asks onvista first and, on a 429, skips only M4's benchmark step, saying so at the start and at the end. Everything else passed on 2026-12-04 and again on 2026-12-07 (M18); rerun when onvista answers again to cover the benchmark: on 2026-12-08 it answered direct requests (search and breakdowns) again, but every e2e run of M19 on 2026-12-08 still got a 429: still owed. On 2026-12-08 the ECB's €STR service also answered 503 for a while, so M17's step "the €STR has been downloaded" failed until it came back (the server retries after an hour); rerun later it passed. In M17 the skipped step also leaves beta, the correlation with the benchmark and the benchmark's rolling line checked by the engine and API tests only, not in the browser. On 2026-12-11 (M20, review scenario and M17 only) onvista answered 429 again: still owed. Same on 2026-12-11 for M21 (review scenario and M13).
- **Docker on a PC (2026-12-04, outside milestones):** [deploy/compose/compose.yaml](../deploy/compose/compose.yaml) runs the public `killkrt/broke:latest` image on any computer with Docker (port 8080, named volume `broke-data`); guide in [install.md](install.md) section 9. The file downloads from GitHub's raw URL, since the repository is public. Image not yet started through this file.
- **Repositories (D37):** one history on `gitea` and `github`, every push checked by the pre-push hook (`.githooks/pre-push`). `main` restarted on 2026-12-04 on top of the public GitHub history; the old history is only on gitea, branch `archive/pre-public`.

Task-level state is in [plan.md](plan.md).

## Waiting on the user

| What | Needed for | State |
| --- | --- | --- |
| Review of M21 ([reviews/M21.md](reviews/M21.md)) | closing M21 | waiting |
| A Directa note of a sale, and of a bond | reading those notes surely (bonds are refused now) | optional |

## Open questions

None.

## Assumptions to confirm at the next review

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
| M16 — Theme switch in the top bar | [reviews/M16.md](reviews/M16.md) | approved | 2026-12-04 |
| M17 — More charts and statistics | [reviews/M17.md](reviews/M17.md) | approved | 2026-12-04 |
| M18 — List horizon, total gain and more charts | [reviews/M18.md](reviews/M18.md) | approved | 2026-12-07 |
| M19 — Bonds bought at issue, composition and asset classes | [reviews/M19.md](reviews/M19.md) | approved | 2026-12-08 |
| M20 — Gain chart from the start of the range | [reviews/M20.md](reviews/M20.md) | approved | 2026-12-11 |

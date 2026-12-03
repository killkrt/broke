# broke — Status

Updated: 2026-12-04

## Now

- **Release:** `2026.12.04-45ff20d` (M15 with T10 and the allocation card fixes from the review: one bar per class with the target as a tick, long names wrap), also `latest` on Docker Hub; main (with these fixes) and tags up to `m14` on the private repository (gitea). Public GitHub copy last published on 2026-12-04 (M15 before these fixes).
- **Milestone:** M15 — Savings plan (PAC), open on branch `m15-pac` (user's request of 2026-12-03). All tasks T1–T10 done (T10: Example S with invented data, so the public copy holds none of the user's purchases): review scenario (`e2e/m15-scenario.ts`, Example S in the app), upgrade from the M14 image with data unchanged, plans in backup and restore, code review of the diff (one low finding, fixed).
- **Next action:** wait for the user's review of M15 ([reviews/M15.md](reviews/M15.md)).
- **Public repository (D30):** the public copy is one commit of this tree per publication; last published on 2026-12-04 (M15, savings plan, for the review), as the user asked.

Task-level state is in [plan.md](plan.md).

## Waiting on the user

| What | Needed for | State |
| --- | --- | --- |
| A Directa note of a sale, and of a bond | reading those notes surely (bonds are refused now) | optional |

## Open questions

None.

## Assumptions to confirm at the next review

- M15-T1 (concept, "Savings plan (PAC)"): the monthly budget is optional and only compared with what the plan asks; a bond held directly cannot be in a plan; a row of the purchases of the month opens the movement form with the link to the plan already on, although linking is otherwise by hand only; the note about buys not linked covers the current month only; a month's sells are not netted from what was bought (the sheet nets them); a reached plan proposes nothing (the sheet would go on rebalancing).
- M15-T2 (plan): a closed plan is read-only, shows its state on the closing date, can be deleted but not reopened; a movement can stay linked to a closed plan and also be linked to the new one; a security is flagged when the plan counts more units than the portfolio holds; a change that would make the plan's units negative is refused; the linked / not linked filter refers to the active plan of the movement's portfolio; the target date cannot be set in the past, a late plan can be saved with its date unchanged; the plan has no sidebar entry, it is reached from a card in the portfolio's side column (after the chart on iPhone), Totale has none; estimated capital and budget projection drawn as estimates, no horizon picker on the deposited-and-value chart; the CSV export has a plan-link column, the import ignores it.
- M15-T2 (retired security): a retired security comes back when it gets a share again (its class too, with a weight); a class with a retired security stays retired at 0%, otherwise it is removed; a security with no links is removed with its month-record rows; a retired security whose links are all removed stays retired until removed again.
- M15-T5: removing a security or class changes the form at once (retired ones dimmed in place); the confirmation listing what is retired and removed comes at "Salva" (the dry run needs sums at 100%), not at the click. New securities start with "In frazioni" off.
- M15-T6: the "PAC" chip and the linked / not linked filter count only the active plan; the not-linked link from the plan also sets Tipo = Acquisto; a multi-portfolio selection links each movement to its own portfolio's active plan; the CSV column reads "PAC dal dd/mm/yyyy".
- M15-T7: a late plan with purchases due shows both "Data superata" and "Da comprare questo mese" on the card; a closed plan shows the headline and the allocation only; the card's "N acquisti non collegati" opens the plan page (where the link to Movimenti is); the portfolio's name under the plan title; the Portafogli tab on iPhone now highlighted on every portfolio page too; a fractional security shows "in frazioni" as its quantity to buy; a "Piani chiusi" card at the bottom of the plan page when there are some.
- M15-T8: in the month-by-month table (and the iPhone rows) the months before the plan without a linked buy are left out; the chart keeps them, as time. Without a projection (reached, late, closed) the deposited-and-value chart stops at today instead of running to the target date. The projection's tooltip shows the deposits expected on that date (and with the budget alone), interpolated on the straight line.
- M15-T3: a class's weight is the exact sum of its securities' weights, rounded only for display; the sheet sums its rounded rows, so the two can differ by 0.01 points.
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

# broke — Concept

Concept defined on 29 November 2026; updated with the user's decisions during M0. Cash accounts and goals, the English interface and savings plans (PAC) added on 3 December 2026. More charts and statistics added on 4 December 2026.

## What it is

A personal finance app for tracking investment portfolios, and the cash kept beside them. It must be simple to use and have a modern, pleasant look (graphic reference in `docs/design/reference/`, style based on getquin).

It has three parts:

- a **dockerised backend** acting as the server;
- a **web app**;
- the same web app **installed on the Home Screen** of iPhone and iPad (PWA), instead of a native app (decided 1 December 2026).

## Scope

| Topic | Decision |
| --- | --- |
| Users | A few accounts (family and friends) on the same server. |
| Sharing | Portfolios are private. The data model has an owner, so sharing can be added later. Securities found through a price source are shared reference data: only the administrator can correct them (decided 29 November 2026). |
| Asset types | Stocks, ETFs, ETCs/ETNs, bonds, crypto-assets (Bitcoin bought on Trade Republic; added on 3 December 2026). |
| Structure | The portfolio is the only container of investments. Each transaction has an optional broker label, used for filters and import. |
| Cash | Cash accounts, kept apart from the portfolios, with goals that lock part of the cash (asked by the user on 3 December 2026, see "Cash accounts and goals"). |
| Savings plan (PAC) | A plan on a portfolio: an amount to deposit by a date, with a target allocation by asset class and security. It says what to buy each month and tracks what was bought (asked by the user on 3 December 2026, see "Savings plan (PAC)"). |
| Language | Italian or English, chosen by each account in the settings and kept on the server; until it chooses, the app follows the device's language (English added on 3 December 2026). Numbers, amounts and dates follow the language: 1.234,56 € in Italian, €1,234.56 in English, typing included. |

Out of scope: mutual funds, cryptocurrencies, deposit accounts (their interest and time locks), cash moved by the portfolios' transactions, income and expense tracking, price alerts, placing orders or recording a savings plan's purchases automatically (the plan only proposes; the user buys at the broker and records the movement).

## Features per platform

Both columns are the same web app; on iPhone and iPad it is installed on the Home Screen.

| Feature | Web (browser) | iPhone / iPad (installed) |
| --- | --- | --- |
| Enter a transaction | Yes | Yes |
| Edit or delete a transaction | Yes | Yes |
| Assign a transaction to a portfolio | Yes | Yes |
| Move a transaction between portfolios | Yes | Yes |
| Choose the order of the portfolios | Yes | Yes |
| See value, invested capital and charts | Yes | Yes |
| Statistics and infographics | Yes | Yes |
| Create a cash account, correct its balance, transfer between accounts | Yes | Yes |
| Create a goal and lock cash for it | Yes | Yes |
| See cash, goals and net worth | Yes | Yes |
| Create, edit and close a savings plan (PAC) on a portfolio | Yes | Yes |
| Link movements to the savings plan | Yes | Yes |
| See what to buy this month, the plan's progress and its charts | Yes | Yes |
| Price refresh every minute while the app is open | Yes | Yes |
| Import from CSV and from Directa notes (PDF) | Yes | Yes (same pages, designed for a computer; kept visible with backup and users, decided 1 December 2026) |
| Offline viewing of the latest data | No | Yes |
| Home Screen widget | No | No (dropped 1 December 2026: it needs a native app) |

## Movements

Every movement belongs to a portfolio. The types are:

- **Buy and sell**: unit price, quantity, fees, date, currency and FX rate.
- **Dividends and coupons**: receipts from stocks, distributing ETFs and bonds.
- **Splits and reverse splits**: keep quantity and average price correct over time.
- **Taxes paid**: capital gains tax, withholding on coupons and dividends, stamp duty ("bollo").

The portfolios do not track cash, and their movements never touch a cash account (see "Cash accounts and goals"). As a consequence, sales and receipts leave the portfolio: in the return calculation a sale counts as a withdrawal, coupons and dividends as return received.

### Bonds

Bonds have their own fields:

- the quantity is the nominal value;
- the price is expressed as a percentage of nominal;
- accrued interest paid or received is recorded in the transaction;
- the maturity date generates the redemption at 100;
- coupons are recorded as movements;
- coupon rate and frequency are entered with the bond, so the calendar can compute its future coupons (decided 29 November 2026; coupons are still recorded by the user when received).

Left out: automatic recording of coupons, yield to maturity, duration, and inflation-linked bonds.

## Calculations

| Topic | Decision |
| --- | --- |
| Currencies | Multi-currency. Each transaction has its own currency and FX rate; all totals are in euro. |
| Cost basis | Weighted average cost, calculated per portfolio. It is the method Italian brokers use under the "regime amministrato". |
| Invested capital | Headline number: cost of the open positions, fees included. Secondary figure in the detail: net deposits (buys minus sells). |
| Taxation | A register of taxes actually paid, plus an estimate of the latent tax on unrealised gains (26%, 12.5% on government bonds; ETCs/ETNs at 26% like stocks; crypto-assets at 33%, the Italian rate from 2026). Each position with a gain is taxed on its own: losses are not offset and the broker's carried losses are ignored. It is an estimate: it does not replace the broker's own computation. |

### Return measures

The app shows these measures:

1. **TWR % over time**: percentage return that neutralises deposits and withdrawals. It is the main curve and the one comparable with a benchmark.
2. **Gain/loss**: current value minus invested capital, in euro and in percent.
3. **Change per period**: bars with the change of each day, week or month, net of deposits.
4. **Personal annual return (XIRR)**: annualised return that takes into account when the deposits happened.

Added on 2026-12-07 (asked by the user: "indicators that tell me how my investment is really going"):

5. **Total gain**: value − net deposits + income received, in euro, with its percent on net deposits (the "simple return" of brokers and of Getquin); a headline figure next to the gain/loss, which stays.
6. **More charts** beside value, TWR and changes: value and net deposits; gain, on cost (as the headline gain/loss) or total, in euro or percent (the total in percent is the simple return); drawdown. Realised gains also as a percent of the cost of what was sold.

Changed on 2026-12-11 (asked by the user): the gain chart starts from 0 at the start of the chosen range and shows the gain of that range, as if what was held at its start had been bought that day at its value; over the whole history it is unchanged. The headline figures stay those since the first movement.

Changed on 2026-12-11 (asked by the user: the TWR next to the change in euro under the value misleads): under the current value, the gain of the chosen range in euro with its own percent (the simple return of the range; over the whole history, the total gain on net deposits). The TWR of the range is a headline figure beside the invested capital; the total gain since the first movement sits with the figures below, next to the gain/loss.

The chart horizons are: day, week, month, year to date, year, max, custom.

## Cash accounts and goals

Asked by the user on 3 December 2026, with the choices below. It is meant to stay simple: it tracks how much cash there is and what it is set aside for, not income and expenses.

| Topic | Decision |
| --- | --- |
| Cash account | A name and a balance, in euro only. Private to its owner, like a portfolio. |
| Relation to portfolios | None. Buys, sells, receipts and taxes do not move any cash account; the Total and every return measure stay on investments only. |
| Balance correction | The user enters the new balance, with a date and an optional note. The app records the difference. |
| Transfer | An amount moved from one account to another on a date, with an optional note. |
| History | Corrections and transfers are kept, so each account has its list of movements and the cash can be charted over time. A wrong entry can be edited or deleted. |
| Goal | A name and an optional target amount. Cash is locked for it from one or more accounts; a goal shows how much is locked and, with a target, how far it is. |
| Locked and available | Each account shows balance, locked and available (balance minus locked). A lock cannot be larger than what is available when it is set. |
| Balance below the locks | A correction or a transfer is never refused, because it records what happened at the bank. If it leaves an account with less than what is locked, the account and its goals are flagged until the user changes the locks (confirmed by the user on 3 December 2026). |
| Net worth | One figure: value of all portfolios plus the balance of all cash accounts, with the two parts shown. |

## Savings plan (PAC)

Asked by the user on 3 December 2026, with the choices below. Its model is the user's Google Sheet "PAC - Piano di accumulo", which the app is meant to replace: same inputs, same numbers, same purchases proposed for the month. The exact formulas, rebuilt from the sheet, and a worked example with the sheet's own figures are in [domain.md](domain.md), "Savings plan (PAC)".

The plan answers one question: what do I buy this month to reach an amount of deposits by a date, with the allocation I chose? It only proposes. The user buys at the broker, records the movement as always, and links it to the plan.

### Rules

| Topic | Decision |
| --- | --- |
| Plan | Belongs to one portfolio, and is private like it. A portfolio has at most one active plan (chosen by the user). The user can close it: a closed plan stays readable, and a new one can then be started on that portfolio. |
| Target | An amount to accumulate and a target date. The amount is the sum of the deposits at that date, not the market value (as in the sheet). |
| Monthly budget | Optional: what the user means to deposit each month. It changes no proposal; it is only compared with what the plan asks (margin of the month, where the budget alone would arrive). |
| Asset classes | The plan's own list, each with a name and a target percentage; the percentages add up to 100%. A new plan starts with Azioni, Commodities and Bond; the user can add, rename, remove and reorder classes. They are labels of the plan, not the app's asset types: an equity ETF and a bond ETF are both ETFs, in two different classes. |
| Securities | Each class lists its securities, each with a percentage of the class; they add up to 100% in every class. The target weight of a security is the class percentage times its percentage in the class. A security is in a plan only once. It is picked with the usual search and need not be held yet. Stocks, ETFs, ETCs/ETNs and crypto-assets; not a bond held directly, whose nominal and minimum lots do not fit a monthly purchase in units (a bond ETF is an ETF). |
| Whole units or fractions | Purchases are proposed in whole units, as in the sheet. A security can be marked "bought in fractions" (Trade Republic, Bitcoin): its proposal is then an amount in euro (chosen by the user). |
| Linked movements | A buy or a sell of one of the plan's securities, in the plan's portfolio, can be linked to the plan. Linking is by hand only (chosen by the user): in the movement form, or on several movements selected in the list. Nothing is linked automatically, neither on entry nor on import. The list of movements can be filtered by linked or not linked. |
| What the plan counts | Only the linked movements: units held, deposited (buys with their fees, minus sells), value, gain (value minus deposited). So the plan's figures can differ from the portfolio's. Splits are followed; dividends, coupons and taxes are not counted. |
| This month | For each security, the units (or the amount) to buy this month and their cost: what is missing to its target quantity, spread over the months left to the target date, minus what was already bought and linked in the month. Once the purchase is recorded and linked, the proposal drops to zero. A security above its weight gets nothing; the plan never proposes a sale. |
| Month by month | Every month keeps, for each security, what the plan asked (units and amount) and what was actually bought (the linked buys of that month). What a past month asked does not change when prices or the plan change later; what was bought always follows the movements. Months before the plan was created show only what was bought. |
| Changes | Amount, date, budget, classes, securities and percentages can be changed at any time: the current month is computed again, past months keep their record. Removing a security that has linked movements retires it (chosen by the user on 2026-12-03): it stays in the plan at 0%, nothing is proposed for it, its links and its month record are kept, so deposits, value, gain and past months stay right, and it is shown dimmed. It can be brought back by giving it a percentage again. A security with no linked movements is simply removed. A class is removed the same way: its securities with links are retired and it stays, dimmed at 0%, as long as one of them does. Deleting a plan removes the plan, its record and the links; never a movement. |
| End | When the deposits reach the amount, the plan is shown as reached and proposes nothing more. When the date passes first, the plan is flagged until the user moves the date or closes it. |

### The plan's page

Reached from its portfolio, which also shows a small card with the progress and what is left to buy this month. Like the rest, it is kept for offline viewing.

- **Figures**, as on the sheet's dashboard: value, deposited (with the target), gain, progress towards the target; to buy this month, required deposit per month, months left (with the date), estimated capital at the target date. With a budget: the margin of the month and where the budget alone arrives.
- **Purchases of the month**: one row per security with units to buy, cost, and what was already bought; the total of the month. A row opens the movement form already filled for that purchase, link to the plan included: it is the one case where the link is proposed, because the user starts from the plan.
- **Allocation, target and current**: paired bars per class with the difference in points; each class opens on its securities, each with its bar and how far it is from its target quantity.
- **Deposited and value over time**: two lines from the first linked movement to today, continued by a dashed line from today's deposits to the target amount at the target date (and a second one for the budget alone, when set).
- **Gain over time**: one bar per month.
- **Month by month**: bars of asked against bought for each month, split by class; under them a table of months by security, with the months fully bought marked.
- **Purchases not linked**: when the portfolio has buys of the plan's securities dated this month and not linked, a note says how many, with the way to link them. It is the counterweight to linking by hand.

### Later

The sheet's "Glide" (a suggested path of the class percentages year by year, as an indication only) is left to a later milestone, as the user chose on 3 December 2026.

## Views

- **Portfolio**: current value, invested capital, value chart, return charts; the positions as a list or as a map (each security a tile as large as its weight, coloured by its return over a chosen horizon; added on 2026-12-04).
- **Position**: one security: value, cost, movements, and the chart of its price with the purchases and sales marked on it and the average cost (added on 2026-12-04). Its composition, when the source publishes it: asset classes, areas and countries, sectors (asked on 2026-12-08).
- **Total**: the same view on the sum of all the user's portfolios.
- **Allocation**: breakdown by asset type, currency and single security; by geographic area only if the data is available. By asset class too (equities, bonds, commodities, crypto-assets, cash), looking inside the ETFs: two ETFs are no longer the same thing when one holds shares and the other bonds. The class of a security is worked out by the app and each user can correct it (asked on 2026-12-08). Free labels chosen by the user are not part of it.
- **Benchmark comparison**: a reference index or ETF overlaid on the TWR chart; each portfolio and the Total have their own, changeable at any time (decided 30 November 2026).
- **Statistics** (asked by the user on 2026-12-03): for a portfolio or the Total, over a chosen horizon: returns by month and year (always the whole history) with the benchmark year by year; drawdown; volatility, best and worst day and month, positive months, distribution of daily returns; where the gain comes from (prices, fees, income, taxes; realised and latent); the best and worst securities, with their annualised return; deposits over time; fees and concentration; a few counts. Horizons month, year to date, year, max (default) and custom (confirmed by the user on 2026-12-03). Added on 2026-12-04 (chosen by the user among the proposals): risk measures (Sharpe and Sortino ratios against the €STR as the risk-free rate; beta and correlation with the benchmark), the rolling twelve-month return, and the correlation between the securities held with the share of the risk each one carries.
- **Cash**: the cash accounts with balance, locked and available; the goals with their progress; total cash over time; net worth. Net worth over time, investments and cash stacked (added on 2026-12-04).
- **Savings plan (PAC)**: for a portfolio with a plan: progress towards the target, the purchases of the month, target and current allocation, deposits and value over time, the record month by month (see "Savings plan (PAC)").
- **Calendar of receipts and maturities**: upcoming coupons (computed from each bond's rate and frequency), expected dividends (projected from those received in the last 12 months, shown as an estimate), bond maturities and total received per year. Added on 2026-12-04: receipts month by month, the last twelve received and the next twelve expected, the expected yield on cost and on value, and the maturities per year as bars.

## Prices

Prices come from interchangeable providers behind a common interface. For assets no provider covers, a manually entered price is used.

First sources (decided 29 November 2026, see decisions.md D13): Borsa Italiana for everything listed in Milan, BTPs and MOT bonds included; onvista for search and German venues; the ECB for exchange rates and, from 4 December 2026, for the €STR (the risk-free rate of the statistics). All are free and need no key.

Known limits:

- Prices are delayed by about 15 minutes. The app refreshes every minute, but on delayed data.
- The free price history goes back about 10 years.
- Both price sources are unofficial: they may change without notice, and their terms allow personal use only. The user accepts this for a private server.
- Bonds listed only on EuroTLX, and any security no provider covers, need a manual price.
- A government bond bought at issue (BTP Valore, BTP Italia) keeps a placement ISIN that no source knows: the app looks for the trading ISIN next to it and keeps both (asked on 2026-12-08). Where that fails the security is searched by its trading ISIN.
- The correlation between securities uses provider prices only: a security priced by hand is left out of it.

## CSV import

Designed for the web app on a computer. It works as a guided procedure:

1. upload the file;
2. match the file's columns to the app's fields;
3. check the preview, with duplicate detection;
4. confirm the import.

A file goes into one portfolio; in the preview single securities can be sent to another one (decided 30 November 2026). The mapping is saved as a preset per broker. Presets provided ready-made: Directa, and Trade Republic (only the rows of a security; asked by the user on 3 December 2026).

Directa's order notes ("Nota Informativa", PDF) can be uploaded instead of a CSV, several at a time; the rest of the procedure is the same (asked by the user on 1 December 2026).

Imported movements are never linked to a savings plan: the user links them afterwards, by hand.

## Export and backup

- Export of all transactions to CSV.
- Full backup of the server, and restore: automatic every night on the server, plus download and restore by the administrator from the web app (decided 30 November 2026).

## Infrastructure

| Topic | Decision |
| --- | --- |
| Hosting | Server at home (NAS or mini PC), reached from outside through a private VPN: Tailscale, which also provides HTTPS (decided 30 November 2026). Nothing is exposed on the internet. |
| Offline on iPhone and iPad | The installed app shows the last downloaded data with the time of the last update. Entering or editing needs a connection. The data is the one of the last time the app was open, is kept only in the installed app (not in a browser tab) and is erased at sign-out. |
| Installation on iPhone and iPad | Safari, *Add to Home Screen*. No App Store, Xcode or Apple Developer Program. It needs HTTPS with a certificate the device trusts. |

## Roadmap

1. Backend and web app together, by feature group, up to the complete web app including CSV import.
2. The web app as an installed app on iPhone and iPad: Home Screen, offline, fit to the screen.

A native app stays possible later on the same API, but is not planned: an app signed with a free Apple account stops opening after 7 days, and the paid one (99 $ a year) is not worth it for this app.

Milestones and tasks are detailed in [plan.md](plan.md).

## Consequences to keep in mind

- The cost basis can differ from the broker's if the same security is split across two portfolios.
- The balance of a cash account is the one the user last entered: it does not follow purchases, sales or receipts, so it must be corrected by hand.
- A savings plan counts only the movements linked to it by hand: a purchase that is not linked leaves the plan behind, and the plan keeps proposing it.
- A savings plan's target is an amount of deposits, not a market value: reaching it says nothing about what the portfolio is worth.
- No widget. iOS may erase what the installed app keeps on the device (for example when space is short): the data is on the server, so it only costs a connection, and perhaps a new sign-in.
- The other users must install the VPN on their devices, and the server must stay on.

## Confirmed assumptions

Confirmed by the user on 29 November 2026:

- Assets are searched by ISIN, ticker or name; if not found they are entered by hand.
- The price history is downloaded from the provider when an asset is first added.
- Moving between portfolios also works on several transactions selected together.

## Open points

None.


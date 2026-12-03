# broke — Concept

Concept defined on 29 November 2026; updated with the user's decisions during M0. Cash accounts and goals, and the English interface, added on 3 December 2026.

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
| Language | Italian or English, chosen by each account in the settings and kept on the server; until it chooses, the app follows the device's language (English added on 3 December 2026). Numbers, amounts and dates follow the language: 1.234,56 € in Italian, €1,234.56 in English, typing included. |

Out of scope: mutual funds, cryptocurrencies, deposit accounts (their interest and time locks), cash moved by the portfolios' transactions, income and expense tracking, price alerts, recurring purchases (savings plans, "PAC").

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

The app shows four measures:

1. **TWR % over time**: percentage return that neutralises deposits and withdrawals. It is the main curve and the one comparable with a benchmark.
2. **Gain/loss**: current value minus invested capital, in euro and in percent.
3. **Change per period**: bars with the change of each day, week or month, net of deposits.
4. **Personal annual return (XIRR)**: annualised return that takes into account when the deposits happened.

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

## Views

- **Portfolio**: current value, invested capital, value chart, return charts.
- **Total**: the same view on the sum of all the user's portfolios.
- **Allocation**: breakdown by asset type, currency and single security; by geographic area only if the data is available.
- **Benchmark comparison**: a reference index or ETF overlaid on the TWR chart; each portfolio and the Total have their own, changeable at any time (decided 30 November 2026).
- **Statistics** (asked by the user on 2026-12-03): for a portfolio or the Total, over a chosen horizon: returns by month and year (always the whole history) with the benchmark year by year; drawdown; volatility, best and worst day and month, positive months, distribution of daily returns; where the gain comes from (prices, fees, income, taxes; realised and latent); the best and worst securities, with their annualised return; deposits over time; fees and concentration; a few counts. Horizons month, year to date, year, max (default) and custom (confirmed by the user on 2026-12-03).
- **Cash**: the cash accounts with balance, locked and available; the goals with their progress; total cash over time; net worth.
- **Calendar of receipts and maturities**: upcoming coupons (computed from each bond's rate and frequency), expected dividends (projected from those received in the last 12 months, shown as an estimate), bond maturities and total received per year.

## Prices

Prices come from interchangeable providers behind a common interface. For assets no provider covers, a manually entered price is used.

First sources (decided 29 November 2026, see decisions.md D13): Borsa Italiana for everything listed in Milan, BTPs and MOT bonds included; onvista for search and German venues; the ECB for exchange rates. All are free and need no key.

Known limits:

- Prices are delayed by about 15 minutes. The app refreshes every minute, but on delayed data.
- The free price history goes back about 10 years.
- Both price sources are unofficial: they may change without notice, and their terms allow personal use only. The user accepts this for a private server.
- Bonds listed only on EuroTLX, and any security no provider covers, need a manual price.

## CSV import

Designed for the web app on a computer. It works as a guided procedure:

1. upload the file;
2. match the file's columns to the app's fields;
3. check the preview, with duplicate detection;
4. confirm the import.

A file goes into one portfolio; in the preview single securities can be sent to another one (decided 30 November 2026). The mapping is saved as a preset per broker. Presets provided ready-made: Directa, and Trade Republic (only the rows of a security; asked by the user on 3 December 2026).

Directa's order notes ("Nota Informativa", PDF) can be uploaded instead of a CSV, several at a time; the rest of the procedure is the same (asked by the user on 1 December 2026).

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
- No widget. iOS may erase what the installed app keeps on the device (for example when space is short): the data is on the server, so it only costs a connection, and perhaps a new sign-in.
- The other users must install the VPN on their devices, and the server must stay on.

## Confirmed assumptions

Confirmed by the user on 29 November 2026:

- Assets are searched by ISIN, ticker or name; if not found they are entered by hand.
- The price history is downloaded from the provider when an asset is first added.
- Moving between portfolios also works on several transactions selected together.

## Open points

None.


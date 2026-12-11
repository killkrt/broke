# broke — Design

**State: approved by the user at the M0 review (2026-11-29).** Derived from the user's reference on 2026-11-29 (base style: getquin; both themes, following the system). The mockups in [design/mockups/](design/mockups/) illustrate it; open `design/mockups/index.html` in a browser.

## How this document is produced

1. The user puts reference material in [design/reference/](design/reference/): screenshots, names of apps or sites they like, notes on what they like about each.
2. M0-T4 derives the visual language below from it and builds navigable HTML mockups of the key screens in `docs/design/mockups/`, at desktop, iPhone and iPad sizes.
3. The user approves or corrects the mockups. After approval this document is the reference for the web app, in the browser and installed on iPhone and iPad (D27); the mockups stay as illustration.

If the reference is ambiguous or contradicts the concept, ask the user rather than guess.

## Fixed by the concept

- Simple to use; modern and pleasant look.
- Italian or English interface (per account); numbers and dates in the language's format: `1.234,56 €` and Italian dates, or `€1,234.56` and British dates.
- Three form factors: desktop browser, iPhone, iPad. Same visual language, navigation adapted to each.
- The headline of every portfolio screen is current value (with the gain of the chart's horizon under it), invested capital and the TWR of the horizon (M21), then the charts.
- Prices are delayed; the time of the last update is always visible.
- The latent tax figure is an estimate and must look like one.

## Screen inventory

Derived from the concept. Mockups cover the ones marked ★.

| Screen | Browser | Installed on iPhone / iPad | Notes |
| --- | --- | --- | --- |
| Login | yes | yes | |
| Portfolio ★ | yes | yes | value, invested capital, value chart, return charts, positions |; with an active savings plan, its card
| Total ★ | yes | yes | same layout on the sum of all portfolios |
| Position detail | yes | yes | one security: movements, cost basis, gain/loss; chart of price, purchases and average cost |
| Transactions list ★ | yes | yes | text search; filters by portfolio, type, broker and year, several values each; multi-select to move; filter linked / not linked to the plan; multi-select to link or unlink |
| Transaction form ★ | yes | yes | variants: buy/sell, dividend/coupon, split, tax, bond; buy/sell of a plan security: the switch "Collegato al piano" |
| Allocation | yes | yes | by class (the default), type, currency, security, geography if available |
| Benchmark | yes | yes | overlay on the TWR chart |
| Calendar | yes | yes | upcoming receipts, maturities (bars per year when there are several), total per year; receipts by month with the expected yield |
| Statistics | yes | yes | portfolio or Total and horizon at the top; cards: key figures, months × years heat map with the benchmark per year, drawdown, distribution of daily returns, where the gain comes from (waterfall), securities (best and worst, sortable by contribution or annualised return), deposits over time, fees and concentration; risk and return, rolling twelve-month return, correlation between securities (M17) |
| Cash ("Liquidità") | yes | yes | headline: cash, with available and locked; chart of cash over time (total or one account); net worth over time; accounts; goals ("Obiettivi"); net worth card |
| Cash account | yes | yes | balance, locked, available; "Correggi saldo" and "Trasferisci"; its movements with the balance after each; the goals it is locked for |
| Cash forms | yes | yes | new account (name, opening balance, date); correction (new balance, date, note; summary with the difference and today's balance); transfer (from, to, amount, date, note); goal (name, target, amount locked per account) |
| Savings plan ("Piano di accumulo") | yes | yes | one portfolio's plan: headline (value, deposited of the target, gain, progress), purchases of the month, this month's figures, allocation target and current, deposited and value over time, gain per month, month by month; reached, late and closed states; closed plans of the portfolio |
| Plan form | yes | yes | target amount, target date, optional monthly budget; classes with their weight and their securities with their share and "In frazioni"; sums checked as the user types; close and delete from the plan page |
| Tax register | yes | yes | per year and kind, withholdings included; "Tasse" in the sidebar, also from "Tasse pagate" (confirmed by the user on 2026-11-29) |
| Import wizard (CSV, Directa PDF) | yes | not hidden | four steps; designed for a computer |
| Settings and export | yes | not hidden | account, theme of this device, export; backup and user administration designed for a computer |

## Visual language

Base: getquin (chosen by the user). Calm, near-monochrome surfaces; colour is reserved for gain, loss, charts and estimates. Large numbers carry the page.

### Colour

Tokens are defined once in [design/mockups/tokens.css](design/mockups/tokens.css), with the same names in the web app (CSS custom properties).

| Token | Dark | Light | Use |
| --- | --- | --- | --- |
| `bg` | `#000000` | `#f3f3f0` | page |
| `surface` | `#131313` | `#ffffff` | cards |
| `surface-2` | `#1f1f1f` | `#ececea` | selected pills, inputs, inner cards |
| `surface-3` | `#2a2a2a` | `#e0e0dd` | tooltips, floating action bar |
| `border` | `#262626` | `#e3e3df` | dividers, outlined controls |
| `text` / `text-2` / `text-3` | `#f5f5f5` / `#a6a6a6` / `#858585` | `#0b0b0b` / `#5b5b5b` / `#6b6b6b` | primary, secondary, tertiary text |
| `gain` | `#6ee38a` | `#17803a` | positive amounts, value line |
| `loss` | `#ff7a70` | `#c8322b` | negative amounts |
| `primary` / `on-primary` | white / black | black / white | the one primary button per view |
| `estimate` | `#e8c46b` | `#9a6b00` | anything that is an estimate |
| `bench` | `#8aa8ff` | `#2e45d6` | benchmark line, focus ring |
| `series-1…6` | blues → teal → grey | same, darker | allocation and other categorical charts |

- The theme follows the system (`prefers-color-scheme`) unless the user picks one in Impostazioni, card "Aspetto": Sistema / Chiaro / Scuro, kept on the device (D35; user's request of 2026-12-03).
- On desktop and iPad the top bar of every page has a sun/moon button, right before "Movimento": one click switches to the other theme (Chiaro or Scuro, saved as the choice of this device); "Sistema" stays in Impostazioni. Not on iPhone (user's request of 2026-12-04, M16).
- Gain and loss never rely on colour alone: every signed amount has a `+` or `−` sign and an arrow (↗ / ↘).
- Text, gain and loss colours pass WCAG AA (4.5:1) on their page and card backgrounds in both themes.

### Typography

- System font: SF Pro on Apple platforms, Segoe UI on Windows, Inter or Roboto as fallback. No downloaded fonts.
- Every amount, price, quantity and percentage uses tabular figures.
- Scale: display 48 (34 on iPhone) for the headline value, with the decimals at half size; title 28; card heading 19; body 15; small 13; caption 12. Weights 400, 500 for numbers, 600 for headings.

### Shape and spacing

- 4 px grid: 4, 8, 12, 16, 24, 32, 48.
- Radius: cards 20, controls 12, pills fully rounded. No shadows on cards; separation comes from the surface colour. Only floating elements (action bar, add button) have a shadow.

### Components

- **Card**: `surface`, radius 20, padding 24 (16 on iPhone), heading row with optional chevron to the full view.
- **Segmented control**: text buttons, the selected one on `surface-2`. Used for horizons, chart type and allocation grouping.
- **Portfolio tabs**: "Totale" plus one tab per portfolio, under the page title, as in getquin.
- **Portfolio order**: chosen in Portafogli by dragging the grip handle at the left of a row (mouse or finger; arrows up and down from the keyboard), saved on drop; it is the order of the tabs, the sidebar, the pickers and the filters. On a phone the row's Rinomina and Elimina show their icon only.
- **Positions table**: two-line cells (amount above, unit value below). Columns: security (logo, name, ticker, quantity chip), cost and average price, value and price, gain/loss in euro and percent. Bonds show nominal and prices as % of nominal. On iPhone the cost column is dropped and gain/loss moves under the value. Above the table (M18) a horizon switch `Sempre · 1G · 1S · 1M · YTD · 1A`, kept on the device apart from the map's: `Sempre` (the default) shows the gain/loss on cost; the others show each security's change in EUR and its return over the horizon, the figures of the map, and the column is named "Variazione · 1M" and so on; a security without them shows "—".
- **Estimate**: dashed border in `estimate`, an "≈" before the amount and a "STIMA" tag. Used for latent tax and expected dividends.
- **Last update**: a small dot and "Aggiornato ven 27 nov, 17:35 · ritardo ~15 min" near the headline, always visible.
- **Explanation**: an (i) button after the name of every headline figure opens a short text (press, not hover, so it works on touch); one open at a time (user's review of M5, 2026-11-30).
- **Forms**: label above, filled input on `surface-2`, unit inside the field on the right, hint below. A live summary at the bottom shows the totals in euro before saving.
- **Multi-select**: checkboxes on rows; when at least one is selected a floating action bar shows the count and "Sposta in…", "Elimina", cancel.
- **Cash account row**: name, balance, and under it a thin bar split into locked (`series-1`) and available (`series-5`) with the two amounts, each with a dot of its colour; the same bar, thicker, under the headline of Liquidità and of an account, with Vincolata before Disponibile (user's review of M11, 2026-12-03). A short account shows "Scoperto di 600,00 €" in `loss` with a warning icon instead of the available amount, and a link to its locks.
- **Goal row**: name, amount locked and, with a target, "di 15.000,00 €" and a progress bar with the percentage ("Raggiunto" at 100%); the accounts it draws from as chips. A flagged goal carries the same warning as its short account.
- **Goal form**: name, optional target, then one field per account with its available amount as the hint; an amount above it is refused in the field, with the largest one allowed.
- **Net worth** ("Patrimonio"): one card with the figure, a two-part bar and the two amounts, "Investimenti" and "Liquidità"; in the Liquidità page and in the side column of Totale, where it links to Liquidità. Not shown while the user has no cash account.
- **Plan card** (portfolio page): heading "Piano di accumulo" with a chevron to the plan; deposited "21.322,40 € di 40.000,00 €" with a progress bar and its percentage, "entro dicembre 2027" under it; then "Da comprare questo mese" with the amount, or "Acquisti del mese fatti" with a check, "Obiettivo raggiunto", or "Data superata" with the warning icon in `loss`. When buys of this month are not linked, one line "2 acquisti non collegati". Without an active plan, the card is one line "Piano di accumulo" with "Crea" (and "Piani chiusi" when there are some). Totale has no plan card: a plan belongs to one portfolio.
- **Plan headline**: like a portfolio's: Valore in display size, then "Versato 21.322,40 € di 40.000,00 €" and the gain in euro and percent, a progress bar of deposited over the target with the percentage, the target date and the months left. A state chip after the title: "Raggiunto" (`gain`), "In ritardo" (`loss`, warning icon), "Chiuso" (`text-2`, with the closing date).
- **Purchases of the month** (card "Acquisti del mese"): one row per security, grouped by class: name and ticker, "Da comprare" (units, or the amount for a fractional security), cost, "Già comprati" (units bought this month), and a chevron; a row with nothing to buy is muted, with a check when the month's purchase is done. Total of the month at the bottom. A row opens the movement form already filled (buy, portfolio, security, today, units, latest price and rate, "Collegato al piano" on). The note on purchases not linked sits at the top of the card: "2 acquisti di questo mese su titoli del piano non sono collegati" with "Collega", which opens Movimenti filtered on them. On iPhone the cost goes under the units and "Già comprati" into the second line.
- **This month's figures** (card "Questo mese"): rows of label and amount: da comprare, versamento richiesto al mese, mesi rimanenti (with the date), capitale stimato alla data obiettivo; with a budget: budget, margine (signed, `gain` or `loss`), "con il solo budget arrivi a". The estimated capital and the budget's arrival are estimates: "≈" and the `estimate` colour, no "STIMA" tag (they are projections, not tax).
- **Plan allocation** (card "Allocazione del piano"): one row per class: name, one bar whose track is the whole portfolio (`surface-2`), filled to the current weight (`series-1`) with a thin tick in `text` at the target (no tick for a retired class), "65,00% → 52,72%" and the difference in points ("−12,28 pt", text colour: over or under weight is not a gain or a loss). A class opens on its securities: name, a progress bar of units held over the target quantity, "1.125 di 2.122 quote · 53,02%", and "mancano 997". A flagged security (no price, or more units than the portfolio holds) carries the warning icon with its reason. Retired securities and classes are listed last, dimmed, with target 0,00% and their current weight; no progress bar. In the purchases of the month a retired security has no row; in month by month its column (or row) stays, dimmed.
- **Plan form**: a page, like the goal form. "Obiettivo": amount, date, optional monthly budget. "Classi": one inner card per class, with the grip handle to reorder (as for portfolios), name, weight with "%", remove; inside, its securities: the security picker (usual search, bonds held directly left out), share of the class with "%", the switch "In frazioni", "Sposta in…" (another class) and remove; "Aggiungi titolo" under them and "Aggiungi classe" at the end. A retired security (or class) stays in its place dimmed, with "Ritirato" and the share field empty; typing a share brings it back; its remove button removes it outright only when it has no linked movements. Under the classes and under each class's securities, the sum as the user types: "100,00%" with a check, or "Mancano 5,00%" / "Oltre di 5,00%" in `loss`. The live summary lists each security's target weight. Save is disabled until every sum is 100%. Removing a security or a class asks for confirmation, saying which securities are retired (they have linked movements: kept at 0%, with their purchases and history) and which are removed.
- **Linking movements**: in the movement form, for a buy or a sell of a security of the portfolio's active plan, a switch "Collegato al piano di accumulo" under the broker; off for a new movement, on when it comes from the purchases of the month; not shown otherwise. When an edit drops the link (another portfolio or security), the summary says so. In Movimenti, a linked row has a small "PAC" chip; the filters get "Piano: collegati / non collegati" (shown when some portfolio has an active plan); the multi-select bar gets "Collega al piano" and "Scollega", and the result says how many were linked and why the others were not.
- **Close and delete a plan**: in the plan page's menu ("⋯" after the title): "Modifica", "Chiudi piano", "Elimina piano". Each confirmation says what happens: closing keeps the plan readable and lets a new one start; deleting removes the plan, its record and its links, never a movement.
- **Without a connection** (installed app): a notice at the top of every page says the server is not reachable, when the data on screen were downloaded and that they are read-only, with "Riprova"; everything that changes data is disabled, dialogs can still be closed, a half-filled form is kept. A new version of the app is announced by the same kind of notice, with "Aggiorna".
- **Empty and error states**: one sentence and one action inside the card that would hold the data (for example "Nessun movimento. Aggiungi il primo acquisto." with the button). Errors keep the last data visible with the time it refers to. Not mocked; built with each screen.

## Charts

- **Value**: line with a soft gradient fill in `gain`; dotted baseline at the horizon's starting value; current point marked; y axis on the right.
- **Return (TWR)**: percentage line from 0% at the horizon start; benchmark as a dashed `bench` line with a legend; picking the benchmark is the button at the top right of the chart (each portfolio and the Total have their own; picking one switches to this chart).
- **Change per period**: bars in `gain` / `loss` around zero; days up to a month, weeks up to about four months, months beyond.
- **Chart kinds** (M18): `Valore · Versato · Guadagno · Rendimento · Variazioni · Drawdown`, on a row of their own that wraps when narrower than the card. On `1G` the kinds made of daily points (Versato, Guadagno, Variazioni, Drawdown) show the last month, saying so.
- **Value and deposited** ("Versato"): the value line with its gain fill, net deposits as a stepped line in `series-1` (as in the plan's chart); legend under the chart with both amounts today; the tooltip adds "versato netto".
- **Gain** ("Guadagno"): two switches above the chart, kept on the device: `Sul carico · Totale` (default Sul carico) and `€ · %` (default €). Sul carico: value − invested capital of what is held (the headline gain/loss, and Getquin's figure), in euro or in percent of that cost; days with nothing held have no percent. Totale: the total gain since the first movement in euro, or the simple return (total gain over net deposits) in percent; days with net deposits at 0 or less have no percent. A dotted zero line; none of them has a benchmark. Since M20 every one of the four starts from 0 at the start of the horizon, as if what was held then had been bought that day at its value (domain.md "Gain over a horizon"): over `Max` the figures are those described here and the last point is the headline; over a shorter horizon they are the gain of the horizon, and the tooltip names the base of the percent (value at the start plus what was bought or deposited since).
- **Drawdown** (portfolio chart): how far the TWR is below its highest point in the horizon, a line from 0 without the gain fill; the same as Statistiche over the same horizon.
- **Percent under a figure** (M18): in gain/loss, total gain and realised gains the signed percentage in the sentence under the amount is in `gain` or `loss`, the rest of the sentence muted.
- **Chart kinds' tooltips** (M18): each kind of chart, and each choice of the gain chart, says what it shows in the browser's tooltip on pointing at it (`title`); nothing on touch.
- **Realised gains figure** (M18): under the amount, "+14,58% sul costo del venduto, al lordo delle tasse"; without sales, "dalle vendite, al lordo delle tasse" as before.
- **Under the value** (M21): arrow, the gain of the chart's horizon in euro and its simple return, "↗ +312,40 € (+1,23%) · ultimo mese", in `gain` / `loss`; "Guadagno nel periodo" with its (i) under it. Never the TWR next to an amount in euro: the two are not each other's ratio. Without a simple return (nothing deposited in the horizon), the amount alone.
- **TWR figure** (headline, M21): "Rendimento TWR" after the invested capital, signed and in `gain` / `loss`, the horizon ("ultimo mese") under it; (i) explains it. It follows the horizon of the chart.
- **Total gain figure** (M18; among the figures under the headline since M21, after the gain/loss): "Guadagno totale", signed and in `gain` / `loss`, "+4,10% sul versato netto, dall'inizio" under it; (i) explains it. Always since the first movement.
- **Allocation**: ring with gaps between segments, total in the middle, a list with amount and percent next to it; grouping by class (first, and the default on a device that never chose one; an (i) next to the switch says that ETFs are split by what they hold and that a security's class is changed from its page; "Non assegnato" last), type, currency, security, area (countries under each area on the page). More than six groups: the sixth colour stands for all the others.
- **Horizons**: `1G`, `1S`, `1M`, `YTD`, `1A`, `Max`, and a calendar button for a custom range. `1G` shows the last session minute by minute against the previous close (dotted line).
- **Heat map** (Statistiche): months × years, each cell tinted `gain` or `loss` with strength proportional to the return (capped at ±5%), the number always written in the cell; the year total in its own column, the benchmark and the difference under it.
- **Waterfall** (Statistiche): horizontal bars from a common zero, gains in `gain`, costs and taxes in `loss`, the net result last in the text colour.
- **Cash over time** (Liquidità): stepped line in `series-1` (the balance changes only on the day of a movement), no fill in `gain`: it is not a return. Horizons `1M`, `YTD`, `1A`, `Max` and custom; total or one account.
- **Deposited and value** (plan): value as a line in `gain` with the soft gradient, deposited as a stepped line in `series-1` (it changes only on the day of a movement), from the first linked movement; from today to the target date the projection of deposits as a dashed line in `estimate` to the target amount, and with a budget a dotted one to where the budget alone arrives. The x axis runs to the target date; no horizons. The tooltip shows date, value and deposited (on the projection, the projected deposits with "≈"). A closed plan stops at its closing date, without projection.
- **Gain per month** (plan): one bar per month in `gain` / `loss` around zero, the gain at the end of the month (value minus deposited), the current month to today.
- **Month by month** (plan): for each month two bars side by side, asked (the class colours at 40% opacity) and bought (solid), each stacked by class in the `series` colours, amounts in euro; a check above the months fully bought. Under the chart the table: on desktop and iPad landscape, months as rows (newest first) and securities as columns, each cell "bought / asked" in units (amounts for a fractional security), the row's total in euro and the check; on iPhone and iPad portrait, one row per month with asked, bought and the check, opening on its securities. Months before the plan show bought only.
- **Net worth over time** ("Patrimonio nel tempo", Liquidità, under the cash chart; M17): two stacked areas, investments below in `chart-line` and cash above in `series-1` (the colours of the net worth card), the top edge being the net worth; no gain fill. Horizons `1M`, `YTD`, `1A`, `Max` and custom. The tooltip shows the net worth, then investments and cash, and the date. Not shown while the user has no cash account, like the net worth card.
- **Price and purchases** (position page, "Prezzo e acquisti", after the headline; M17): the price line in `chart-line` without fill, in euro per unit of today (percent of nominal for a bond); the average cost as a dashed `bench` line while something is held; each purchase a filled dot in `series-1` and each sale or redemption a ring in `text` on the day and at the price of the trade, in today's units. Horizons `1M`, `YTD`, `1A`, `Max` (default) and custom. The tooltip shows price, average cost and date, and on a day with trades each one ("Acquisto 10 a 95,00 €"). A stale price is dashed, as on the value chart. Legend under the chart: Prezzo, Prezzo medio di carico, Acquisti, Vendite. In the Total the position is the security in every portfolio together.
- **Composition** (position page, "Composizione", after "Prezzo e acquisti"; M19): under the title "Dati al <date>" when the source dates its breakdown. First the select "Classe nelle tue allocazioni" (`Automatica` or one of the six classes) with a hint saying where the class comes from (the type, the ETF's published mix, or the user's choice); disabled offline. Then three blocks, each only when it has data: Classe (one stacked bar in `series-1…6` with gaps, then the list with colour, name and percent), Area (the areas as in Allocazione, each with countries opening on its countries, a chevron as marker), Settori (one row per sector with its percent over a thin bar in `series-1` on a `surface-2` track, largest first, "Altro" last). Empty states: ETC/ETN and crypto-assets ("la fonte non pubblica la composizione"), an ETF not yet asked, an ETF the source says nothing about. Sectors only for ETFs.
- **Positions map** ("Mappa", M17): the positions card of Totale and of a portfolio has a switch "Lista / Mappa", kept on the device. The map is a treemap: one tile per security, its area the weight, tinted `gain` or `loss` with strength proportional to the return over the map's own horizon (`1G`, `1S`, `1M`, `YTD`, `1A`, `Max`; full strength at ±2%, ±4%, ±8% and ±25% for the last three), a flat tile on `surface-2`. A tile shows the ticker (or the start of the name) and the signed return when there is room, the ticker alone or nothing when there is not; pointing at a tile, or pressing it, shows name, value, weight, return and contribution in a line under the map (never over the tiles); a click, or a second press on touch, opens the position. Height 320 (260 on iPhone). Each tile is a link named with the security, its weight and its return.
- **Income by month** (Calendario, "Entrate per mese", first card of the page; M17): 24 bars, twelve months received and twelve expected around today's month: dividends in `series-1` and coupons in `series-5` stacked, the expected part in `estimate` at 55% opacity with a dashed outline; a thin vertical line marks today's month. Above the chart three figures: "Incassato negli ultimi 12 mesi", "Atteso nei prossimi 12 mesi" (with "≈") and "Rendimento atteso sul costo" (with "≈", and "sul valore" under it; (i) explains it). The tooltip shows the month, dividends, coupons and expected.
- **Maturities per year** (Calendario, card "Scadenze"; M17): above the list, when at least two bonds mature, one bar per year in `series-1` with the amount; the tooltip shows year, amount and number of bonds.
- **Risk and return** (Statistiche, side column after "Da dove viene il guadagno"; M17): rows of label and value with an (i) each: Sharpe, Sortino, tasso privo di rischio medio (€STR); then "Rispetto al benchmark" with its name: beta, correlazione. "—" with the reason when a value does not exist (under 20 market days, no rate, no benchmark).
- **Rolling return** (Statistiche, main column after the drawdown, "Rendimento mobile a 12 mesi"; M17): a line around a dotted zero, the benchmark's as a dashed `bench` line with the legend; the tooltip shows both and the date. Under a year of history: one sentence saying a year is needed.
- **Correlation** (Statistiche, main column, last card, "Correlazione tra titoli"; M17): a square table of the securities (ticker as header, name in the title), each cell the correlation with two decimals, tinted `bench` for positive and `estimate` for negative with strength proportional to its size (not gain or loss: neither is good or bad in itself); the diagonal empty; the table scrolls sideways with the first column fixed. Above it: "Correlazione media" and the sample ("su 250 giorni di mercato, dal 12 gen 2026"). Under it "Peso e rischio": one row per security with two thin bars, weight in `series-1` and share of the risk in `series-5`, both percentages and its volatility. A note when some securities are left out (priced by hand, or beyond the 15 largest) with the share covered.
- **Income figure**: "Cedole e dividendi" shows the current year with the total since the start beside it (confirmed by the user on 2026-11-29).
- **Hover and touch**: a vertical crosshair snaps to the nearest point; the tooltip shows the value (and the benchmark) and the date. On touch, press and drag.
- **Numbers**: the language's formats everywhere (`1.234,56 €`, `+3,32%`; in English `€1,234.56`, `+3.32%`); axis labels abbreviated (`120k`) only on value axes.
- **Missing prices**: the line carries the last known price forward; a gap longer than five trading days is drawn dashed, and the tooltip says "prezzo non aggiornato dal …". On a portfolio, a day is dashed when positions with a price that old make up more than half of its value.

## Navigation

- **Web (desktop)**: left sidebar with Totale; Portafogli and the list of portfolios; Liquidità; Movimenti; Allocazione; Statistiche; Calendario; Importa; Impostazioni at the bottom. Top bar with page title, search by ISIN/ticker/name, refresh prices, and the primary "Movimento" button. Portfolio switching also through the tabs under the title. A portfolio's savings plan has no sidebar entry: it is reached from the plan card in the portfolio's side column (first side card), and the portfolio stays highlighted in the sidebar while on the plan, its form or a closed plan.
- **iPad**: the same structure, with the sidebar. In portrait the side cards move under the main column and secondary table columns (movement details, portfolio, broker) fold into the row. The plan page has the portfolio's two columns: in the main one purchases of the month, deposited and value, month by month, gain per month; in the side one this month's figures and the allocation of the plan (under the main column in portrait).
- **iPhone**: tab bar with Portafogli (Totale and portfolio tabs), Liquidità, Movimenti, Analisi (allocation, statistics, calendar, taxes), Impostazioni; a floating "+" button for a new movement, not shown in Liquidità, whose actions are on the page. Cards stack in one column: headline, chart, portfolios, positions, allocation, calendar, tax estimate. On a portfolio tab with an active plan, the plan card comes right after the chart; the plan page, its form and closed plans open under the Portafogli tab with the back button. The plan page stacks: headline, purchases of the month, this month's figures, allocation of the plan, deposited and value, gain per month, month by month.
- **Installed app** (iPhone and iPad): a round back button before the title on pages reached from another one; nothing under the notch, the clock or the home indicator; touch targets of at least 44 px; files go through the system share sheet.

## Mockups

[design/mockups/index.html](design/mockups/index.html) shows every screen side by side at desktop (1440×960), iPad landscape (1180×820), iPad portrait (820×1180) and iPhone (390×844), in dark and light. Screens: Totale, Portafoglio, Movimenti (with two rows selected), Nuovo movimento (ETF, BTP, USD variants and every movement type), Widget (dropped by D27). The data is illustrative; its numbers are internally consistent (value, deposits, TWR and change per period follow [domain.md](domain.md)) but not computed by the real engine.

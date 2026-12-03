# broke — Domain and calculations

The exact meaning of every entity and every number the app shows. Product scope is in [concept.md](concept.md); this document is the specification the calculation engine (`packages/domain`) is tested against. When code and this document disagree, this document wins, or it is changed first with the user's agreement if the change affects behaviour.

## Conventions

| Topic | Rule |
| --- | --- |
| Numbers | Exact decimals everywhere (guardrail 1). Intermediate results are not rounded, except divisions, which keep 50 significant digits. |
| Display rounding | Euro amounts to 2 decimals, percentages to 2 decimals, half away from zero (`8.125 → 8.13`). Prices as entered, up to 6 decimals. Quantities up to 8 decimals. |
| Base currency | EUR. Every total is in EUR. |
| FX rate | Units of foreign currency per 1 EUR, as the ECB and Italian brokers quote it (`EUR/USD = 1.10`). `amountEUR = amount / fxRate`. For EUR, `fxRate = 1`. |
| Dates | Calendar dates (`YYYY-MM-DD`), no time of day for movements. Day counts for XIRR are actual days / 365. |
| Price factor | `f = 1` for stocks, ETFs, ETC/ETNs and crypto-assets; `f = 1/100` for bonds, whose price is a percentage of nominal. |
| Gross value of a trade | `quantity × price × f`, in the movement's currency. |

## Entities

| Entity | Fields | Notes |
| --- | --- | --- |
| User | username, display name, password hash, is admin | Accounts created by an administrator. |
| Portfolio | owner, name, position | The only container of investments (cash accounts are at the end of this document). Every query is scoped by owner. Listed everywhere in the order the user chose (position, then id); a new one goes last. |
| Asset | type (`stock`, `etf`, `etc_etn`, `bond`, `crypto`), name, ISINs, ticker, exchange, quote currency, price source (provider + key, or manual), tax class (`standard` 26% or `government` 12.5%) | Assets found through a provider are shared reference data; assets created by hand belong to their creator. An asset can have more than one ISIN: a BTP Valore is subscribed under a provisional ISIN and then trades under another; movements under either belong to the same position. Listed crypto ETPs are `etc_etn`; `crypto` is a crypto-asset held directly (Bitcoin), priced in EUR by onvista and found by its symbol. |
| Bond fields | maturity date, annual coupon rate (%, `0` for zero-coupon), coupon frequency (1, 2, 4 or 12 per year) | Required for every bond. |
| Movement | portfolio, asset (except some taxes), type, date, currency, FX rate, broker label (optional), note (optional), type-specific fields below | Belongs to exactly one portfolio. |
| Price | asset, date, close; latest price with its timestamp | Provider prices are shared; manual prices belong to the user who entered them. |
| FX rate | currency, date, rate | Daily, from the provider. |

### Movement types

| Type | Fields | Effect |
| --- | --- | --- |
| `buy` | quantity > 0, unit price, fees (EUR), accrued interest paid (bonds, movement currency) | Opens or increases a position. |
| `sell` | quantity > 0, unit price, fees (EUR), accrued interest received (bonds) | Decreases a position. Cannot exceed the quantity held in that portfolio on that date. |
| `redemption` | quantity (nominal), price 100 | Bond maturity. Created by the server on the maturity date for the whole nominal held in each portfolio, marked as generated. While unedited it follows later changes to the nominal held on that date and to the maturity date (removed when nothing is held, or when the history already closes the position another way); once edited or moved it is the user's, and an edited, moved or deleted one is not created again. Treated as a `sell` with no fees. |
| `dividend` / `coupon` | gross amount, tax withheld (both in movement currency) | Income. Net income = gross − withheld. Withholding goes to the tax register. |
| `split` | ratio new:old (e.g. `4:1`; a reverse split is `1:10`) | Quantity × new/old; total cost unchanged. Fractional leftovers paid in cash are recorded as a `sell`. Not for bonds; refused when nothing is held on that date. |
| `tax` | kind (`capital_gain`, `withholding`, `stamp_duty`, `other`), amount (EUR; negative for a tax credit), asset optional | Tax register only. |

Withholding on a receipt is recorded once, in the `tax withheld` field of the `dividend` or `coupon`. A `tax` movement of kind `withholding` is only for withholdings not tied to a receipt (on a BOT's discount at purchase, on accrued interest). The CSV import attaches a withholding row to the receipt of the same asset and date when there is one, and creates a `tax` movement otherwise.

Fees are always in EUR because the user's brokers charge them in EUR. Accrued interest is a number the user copies from the broker's contract note; the app does not compute it.

### Processing order

Movements of one asset in one portfolio are applied in date order; on the same date: `split`, `buy`, `sell`/`redemption`, `dividend`/`coupon`, then by creation order. A change that would make a quantity negative at any date (edit, delete, move to another portfolio) is rejected with an explanation.

## Position (per asset, per portfolio)

Weighted average cost, as Italian brokers compute it under the "regime amministrato". State: quantity `q`, total cost `K` (EUR, fees included).

- **Buy** of `n` at price `p`, currency rate `x`, fees `c`: `K ← K + n·p·f / x + c`, `q ← q + n`.
- **Sell** of `n` at price `p`, rate `x`, fees `c`: average cost `a = K / q`; cost released `k = a·n`; proceeds `P = n·p·f / x − c`; realised gain `P − k`; `K ← K − k`; `q ← q − n`.
- **Redemption** of `n`: a sell at `p = 100` with `c = 0`.
- **Split** `new:old`: `q ← q · new/old`, truncated to 8 decimals (the quantity precision; a fraction below it cannot be sold); `K` unchanged. Raises "nothing held" when `q = 0`.
- **Dividend or coupon** with gross `g`, withheld `w`, rate `x`: net income `(g − w) / x`, tax withheld `w / x`. `q` and `K` unchanged; allowed when nothing is held (a dividend paid after the position was sold).
- **Accrued interest** `a` on a bond trade: income `−a / x` on a buy, `+a / x` on a sell; not part of `K` or of the proceeds.
- **Average price** shown to the user: `K / q` (shares), or `K / q × 100` as a percentage for bonds.

Cost is converted at the FX rate of each buy, so gain/loss includes the currency effect, as for Italian tax purposes. The same security held in two portfolios has two independent cost bases (concept, consequences).

**Example A — EUR ETF.**

| Date | Movement | q | K | Average |
| --- | --- | --- | --- | --- |
| 2025-01-10 | buy 10 @ 100.00, fees 5 | 10 | 1 005.00 | 100.50 |
| 2025-03-05 | buy 5 @ 110.00, fees 5 | 15 | 1 560.00 | 104.00 |
| 2025-06-02 | sell 6 @ 120.00, fees 5 → proceeds 715.00, cost released 624.00, realised **+91.00** | 9 | 936.00 | 104.00 |

**Example D — split.** Starting from 15 shares with `K = 1 560.00`, a `3:1` split gives 45 shares, `K = 1 560.00`, average 34.67 (exactly 34.666…).

**Example G — USD stock with dividend, split and capital gains tax.** Asset type `stock`, quote currency USD.

| Date | Movement |
| --- | --- |
| 2025-02-03 | buy 20 @ 50.00 USD, rate 1.04, fees 2.00 |
| 2025-05-15 | dividend gross 10.00 USD, withheld 2.60 USD, rate 1.12 |
| 2025-06-10 | sell 10 @ 30.00 USD, rate 1.14, fees 2.00 (entered before the split, same date) |
| 2025-06-10 | split 2:1 |
| 2025-06-10 | tax `capital_gain` 5.27 EUR (no asset) |
| 2025-09-01 | buy 5 @ 28.00 USD, rate 1.17, fees 1.00 |
| 2025-11-14 | dividend gross 7.00 USD, withheld 1.82 USD, rate 1.16 |

Valued at 32.00 USD, rate 1.16. The split is applied before the sell of the same date (processing order), so the sell is of post-split shares: 20 → 40 → 30 → 35. Result: `K = 843.31` (843.3119…), average 24.09, realised **+20.27** (20.2732…), `V = 965.52`, gain **+122.21** (+14.49%), income received **11.07** (11.0726…), taxes paid **9.16** (`5.27 + 2.60/1.12 + 1.82/1.16`), net deposits 823.04.

**Example H — reverse split with a fractional leftover.** Asset type `etf`, EUR. Buy 25 @ 4.00, fees 1.00 on 2025-01-08; reverse split `1:10` on 2025-04-01 (25 → 2.5); sell 0.5 @ 41.00, fees 0 on 2025-04-03 (the leftover paid in cash). Valued at 42.00 → quantity 2, `K = 80.80`, average 40.40, realised **+0.30**, `V = 84.00`, gain **+3.20**. A split dated 2024-12-31 on the same asset is refused: nothing held.

## Headline numbers

All in EUR, for a portfolio; for the Total view, summed over the user's portfolios (sums of values and costs; returns computed on the summed series, never averaged).

| Number | Formula |
| --- | --- |
| **Value** `V` | Σ over open positions `q · price · f / fxNow`, using the latest price and the latest FX rate. |
| **Invested capital** (headline) | Σ `K` over open positions. |
| **Net deposits** (detail) | Σ buy costs (fees included) − Σ sell proceeds (net of fees). |
| **Gain/loss** | `V − invested capital`; percent = gain / invested capital. Unrealised only, as in the concept. |
| **Realised gain** (position detail) | Σ realised gains of sells. |
| **Income received** | Σ net income (gross − withheld) + Σ accrued received on sells − Σ accrued paid on buys, converted at each movement's rate. |
| **Taxes paid** | Σ `tax` movements + Σ tax withheld on income. |

**Example A, continued.** With a current price of 125.00: `V = 9 × 125 = 1 125.00`; invested capital 936.00; gain **+189.00**, **+20.19%** (20.1923…); net deposits `1 005 + 555 − 715 = 845.00`.

**Example B — USD stock.** Buy 10 @ 150.00 USD, rate 1.10, fees 2.00 EUR → `K = 1 500 / 1.10 + 2 = 1 365.6363…`, shown 1 365.64. Now 200.00 USD, rate 1.25 → `V = 2 000 / 1.25 = 1 600.00`; gain **+234.36** (234.3636…).

## Bonds

- Quantity is the nominal value in the bond's currency; price is a percentage of nominal (`f = 1/100`).
- Position value uses the clean price: `nominal × price / 100 / fxNow`. Accrued interest is not part of value or cost; it is income (negative when paid on a buy, positive when received on a sell), so over a coupon period it nets against the coupon.
- At maturity the server records a `redemption` at 100.

**Coupon schedule.** Coupon dates go backwards from the maturity date in steps of `12 / frequency` months (if maturity is the last day of a month, every coupon date is the last day of its month). Each coupon pays `nominal × rate / frequency`, on the nominal held at the end of the day before the coupon date. Coupons are not recorded automatically; the schedule feeds the calendar.

**Example C — BTP.** Asset: 3.00% coupon, semi-annual, maturity 2030-03-01, tax class `government`.

| Date | Movement | Effect |
| --- | --- | --- |
| 2025-11-10 | buy nominal 10 000 @ 98.50, fees 5.00, accrued paid 58.01 (70 of 181 days of a 150.00 coupon) | `K = 9 850 + 5 = 9 855.00`; income −58.01 |
| 2026-03-01 | coupon gross 150.00 (`10 000 × 3% / 2`), withheld 18.75 (12.5%) | income +131.25; taxes paid 18.75 |
| 2026-09-01 | coupon gross 150.00, withheld 18.75 | income +131.25; taxes paid 18.75 |

On 2026-11-29, price 99.20 → `V = 9 920.00`; gain **+65.00**; income received **+204.49** (`−58.01 + 131.25 + 131.25`); taxes paid **37.50**. Coupon dates after 2026-11-29: 2027-03-01, 2027-09-01, 2028-03-01, 2028-09-01, 2029-03-01, 2029-09-01, 2030-03-01, each 150.00 gross; redemption 2030-03-01 of 10 000 at 100 → realised **+145.00**.

## Valuation series

Needed for every chart and every return over a horizon.

- One point per calendar day `d` from the first movement to today: `V_d` = value at the close of `d`.
- Price on day `d`: the last known price on or before `d`. Known prices are the provider's daily closes, the manual prices, and the latest quote on its Rome date (which replaces that day's close). Before the first known price (confirmed by the user on 2026-11-30), the price of the last trade (buy, sell or redemption) on or before `d`, whichever of the owner's portfolios it is in; a trade in a currency other than the asset's is converted at its own rate and the asset currency's rate of that day.
- FX rate on day `d`: the last ECB rate on or before `d`; before the first one, the rate of the owner's last trade in that currency on or before `d`; before any of these, the first one known.
- The last point (today) is the headline value: same prices, same rates.
- **Prices and splits.** A price observed on day `p` is per unit as units were on `p`. Carried to a later day `d` it is multiplied by `old/new` for each split of the position with `p < split date ≤ d`. Price sources restate the past after a split (adjusted series), so first each provider price dated before a split is brought back to the units of its own day by multiplying by `new/old`, for every later split found to be adjusted. A split is adjusted unless the series jumps at it: with `j` = first price on or after the split date / last price before it and `r = new/old`, it is **not** adjusted when `max(j·r, 1/(j·r)) < max(j, 1/j)`. With no price on one of the two sides it is not adjusted. The splits considered are the position's own, plus those recorded in the owner's other portfolios while this one held nothing. A split after the whole position was sold may be recorded nowhere: for a holding that has been closed, when its trades are all at about the same ratio (within 1.3×) to the closes of their days and that ratio is at least 1.5× (or at most 1/1.5), the closes of that holding are multiplied by the median ratio. Manual prices and trade prices are never adjusted: they are what the user saw on that day.
- Flows on day `d`, in EUR at each movement's own rate:
  - `B_d` deposits: buy costs, fees included;
  - `S_d` withdrawals: sell and redemption proceeds, net of fees;
  - `I_d` income: net income + accrued received − accrued paid.
- The portfolios do not track cash (concept): a sale and income leave the portfolio. Income is return, then leaves as a withdrawal.
- Taxes other than withholding (capital gains tax, stamp duty) do not enter returns: returns are before those taxes. Confirmed by the user on 2026-11-29.

## Return measures

### 1. TWR (time-weighted return)

Daily return, deposits at the start of the day, withdrawals and income at the end:

`r_d = (V_d + S_d + I_d − B_d − V_{d−1}) / (V_{d−1} + B_d)`, and `r_d = 0` when the denominator is 0.

Income received on a day when the denominator is 0 (a dividend paid after the whole position was sold) is credited to the last earlier day with a non-zero denominator `k`: `r_k ← r_k + I_d / (V_{k−1} + B_k)`. Without this rule that income would vanish from the TWR while still counting in the change per period.

Over a horizon `(s, e]`: `TWR = Π (1 + r_d) − 1` for `d` in `(s, e]`. The TWR curve plots this product from the start of the horizon.

**Example E.** No fees, EUR.

| Day | Movement | Close | `V_d` | `r_d` |
| --- | --- | --- | --- | --- |
| 0 | buy 10 @ 100 (`B = 1 000`) | 100 | 1 000 | 0 |
| 1 | — | 110 | 1 100 | +10.00% |
| 2 | buy 10 @ 110 (`B = 1 100`) | 99 | 1 980 | −10.00% (`−220 / 2 200`) |
| 3 | sell 5 @ 105 (`S = 525`) | 105 | 1 575 | +6.06% (`120 / 1 980`) |

`TWR = 1.10 × 0.90 × (2 100 / 1 980) − 1 = ` **+5.00%** (exactly 0.05).

### 2. Gain/loss

Defined above (headline numbers).

### 3. Change per period

`change_d = V_d − V_{d−1} − B_d + S_d + I_d`, in EUR. A week or month bar is the sum of its days. For Example E: day 0 **0**, day 1 **+100**, day 2 **−220**, day 3 **+120**; total 0, consistent with final value 1 575 = net deposits 1 575.

### 4. XIRR (personal annual return)

Flows from the investor's point of view: buys `−B`, sells and income `+S`, `+I`, on their dates; for a horizon starting after the first movement, an initial flow `−V_s` on the start date; a final flow `+V_e` on the end date. XIRR is the `r` that solves `Σ CF_i / (1 + r)^(days_i / 365) = 0`, with `days_i` counted from the first flow. Solved numerically (Newton with bisection fallback) to a tolerance of 1e-10.

Shown only for horizons of at least 365 days; for shorter horizons the annualised figure is misleading and the app shows "—". Confirmed by the user on 2026-11-29.

**Example F.** `−1 000` on 2024-01-01, `−1 000` on 2024-07-01 (day 182), `+2 200` on 2025-01-01 (day 366) → XIRR **+13.41%** (0.134111…).

Two or more flows with no sign change (everything lost, or nothing invested) have no XIRR: "—". The length of the horizon is counted from its first non-zero flow (`s` when `V_s` is not 0).

**Example K.** `−5 000` on 2024-03-15 (value at the start), `−1 000` on 2024-09-02, `+300` on 2025-01-20, `+700` on 2025-06-30, `+5 600` on 2025-11-28. And a loss: `−1 000` on 2024-01-01, `+600` on 2025-06-01.

### Examples over a series

**Example I — adjusted prices, USD, bond, income after closing.** Series from 2025-06-02 to 2025-06-14.

- Stock X, USD. Provider closes (restated after the split): 06-03 25.00, 06-04 26.00, 06-05 25.50, 06-06 27.00, 06-09 26.50, 06-10 28.00. ECB rates: 06-02 1.10, 06-03 1.12, 06-05 1.08, 06-10 1.05. Movements: 06-02 buy 10 @ 100.00, rate 1.11, fees 3.00; 06-06 split 4:1; 06-09 dividend gross 12.00, withheld 3.00, rate 1.07; 06-10 sell 20 @ 28.00, rate 1.05, fees 3.00; 06-11 sell 20 @ 27.50, rate 1.05, fees 3.00.
- Bond Y, EUR. Closes: 06-04 99.20, 06-06 99.50. Movements: 06-04 buy nominal 5 000 @ 99.00, fees 2.00, accrued 15.00; 06-11 sell 5 000 @ 100.00, fees 2.00, accrued 20.00; 06-13 coupon gross 50.00, withheld 6.25.

**Example J — manual prices and a split.** ETF Z, EUR, series from 2025-06-02 to 2025-06-11. Movements: 06-02 buy 10 @ 50.00, fees 0; 06-03 buy 5 @ 51.00, fees 1.00; 06-06 split 2:1. Manual prices: 06-04 52.00, 06-10 27.00.

### Horizons

A horizon is the interval `(s, e]`: `s` is the day whose closing value is the starting point. With `e` = today: week `s = e − 7` days; month and year the same day one month or year earlier (the last day of the month when it does not exist); year to date `s` = 31 December of the previous year; max `s` = the day before the first movement. A horizon that would start before that starts there. Custom: the user picks `s` and `e` (confirmed by the user on 2026-11-30).

Change-per-period bars: days up to 31 days, calendar weeks (Monday to Sunday) up to 124, calendar months beyond; the first and last are cut to the horizon.

Day, week, month, year to date, year, max, custom. For a horizon ending today the end point uses the latest prices. "Day" compares with the previous close: `V_now − V_prevClose − B_today + S_today + I_today`; its chart uses the provider's intraday series (one-minute bars of the last session, about 15 minutes delayed); assets without intraday data show only the change, without a chart. In detail: the session is the most recent Rome date of a quote among the open positions (on a Sunday, Friday's session; confirmed by the user on 2026-11-30), or today when none has one, and the horizon is `(session − 1, today]`. The chart shows the current quantities at each minute: a position without bars stays at its previous close until the time of its quote. The dotted line is `V_now − change`, left out when negative. The return chart plots `(V − (V_now − change)) / (V_s + B)`, so it ends at the return of the day. FX is today's for the whole session.

## Analysis views

For one portfolio, or the Total (sums over the owner's portfolios). Values use the same prices and rates as the headline.

### Allocation

Share of `V` (`value / V`) by asset type, by quote currency, by security and by area; groups ordered by value, largest first. Closed positions and positions worth 0 are left out. The currency is the one the security is quoted in, not that of what an ETF holds.

**Area.** Each security has country weights: the published breakdown of an ETF; the company's country for a stock; the issuer's for a bond (if the source has none: the first two letters of a stock's or bond's ISIN when they are a country, so not `XS`, `EU`). A breakdown is in percent of the fund: the value of a country is `value × percent / 100`; what is missing to 100 (cash, "other", unrecognised names) is **other**. Negative percentages are ignored; if the others add up to more than 100 they are first divided by their sum. A security with no country data, every ETC/ETN and every crypto-asset, is **unassigned**. Countries are grouped in areas: North America (US, CA), Latin America, Europe (Russia and Turkey included), Asia-Pacific (Australia and New Zealand included), Middle East and Africa; unknown countries are in **other**.

**Example L — allocation.** Portfolio with ETF A (EUR, value 6 000; US 70%, JP 10%, GB 15%, rest unlisted), stock B (USD, value 3 000; US), bond C (EUR, value 1 000; IT), ETC D (EUR, value 2 000). `V = 12 000`. By type: etf 6 000 (50%), stock 3 000 (25%), etc_etn 2 000 (16.67%), bond 1 000 (8.33%). By currency: EUR 9 000 (75%), USD 3 000 (25%). By area: North America 7 200 (60%: US 7 200), unassigned 2 000, Europe 1 900 (GB 900, IT 1 000), Asia-Pacific 600, other 300.

### Benchmark

One security or index for each portfolio and one for the Total, changeable at any time (decided by the user on 2026-11-30), compared with its TWR. Its return on day `d` of the horizon `(s, e]` is `(P_d / x_d) / (P_s / x_s) − 1`, with `P` the last known price (close, or the latest quote on its Rome date, which replaces that day's close) and `x` the last ECB rate on or before the day (1 for EUR; before the first rate, the first one). The series is used as the source publishes it: no split correction (sources restate), no dividends added (a price index or a distributing ETF is compared without them). When no price is known on `s`, the line starts from 0 at the first price known within the horizon, and that date is shown; days before it have no value. No price at all, or no rate of its currency: no benchmark. On the day horizon there is none when no price is dated after `s`; minute by minute when the benchmark has bars of the same session: `(p / x_now) / (P_s / x_s) − 1`, 0 before its first bar.

**Example M — benchmark.** USD index, closes 100.00 (2025-01-02), 102.00 (2025-01-03), 101.00 (2025-01-07); rates 1.00 (01-02), 1.02 (01-03), 1.01 (01-06). Horizon `s = 2025-01-02`, `e = 2025-01-07`: 01-03 `102/1.02 / 100 − 1 = 0`; 01-04 and 01-05 0; 01-06 `102/1.01/100 − 1 = +0.990099…%`; 01-07 `101/1.01/100 − 1 = 0`. With `s = 2025-01-01` the line starts at 2025-01-02 (since 2025-01-02, value 0) and has the same values after it.

### Calendar

Per position (one asset in one portfolio), from today's quantity; in the Total, events of the same asset, kind and date are added up. Euro amounts use today's rate of the event's currency: the last ECB rate, else that of the owner's last movement in it.

- **Coupons**: dates of the coupon schedule from today to one year from today (29 February → 28 February), included; gross = nominal held now × rate / frequency; net of 12.5% (`government`) or 26%. A zero-coupon bond has none. A date on which a coupon is already recorded for that position is left out.
- **Redemptions**: the nominal held, on the maturity date, whatever the date (today or later). No tax is taken off.
- **Expected dividends** (estimate): every dividend recorded on a position still held, at date `d` such that `d ≤ today < d + 1 year`, is projected to `d + 1 year` (29 February → 28 February). Gross = recorded gross × (quantity held now ÷ quantity held at the end of the day before `d`, brought to today's units by the ratios of the splits dated from `d` on), net of the same withholding percentage, in the currency of the recorded dividend. Left out when nothing was held at the end of the day before `d`.
- **Income received per calendar year**, from the year of the first movement: dividends (net), coupons (net), accrued interest (received − paid), total. The totals add up to "Income received".

**Example N — calendar.** Today 2026-11-30. Stock: buy 100 on 2025-06-02; dividend 2026-05-20 gross 50.00 EUR, withheld 13.00; dividend 2025-11-20 gross 40.00, withheld 10.40; split 2:1 on 2026-07-01; buy 50 on 2026-09-01 (250 held). Expected: 2027-05-20, quantity before 100 → 200 in today's units, gross `50 × 250/200 = 62.50`, withheld 16.25, net **46.25**. The one of 2025-11-20 is more than a year old and is not projected. BTP of Example C: coupons 2027-03-01 and 2027-09-01, gross 150.00, net 131.25 each; redemption 2030-03-01, 10 000.00. Income per year: 2025 dividends 29.60, accrued −58.01, total −28.41; 2026 dividends 37.00, coupons 262.50, total 299.50.

## Statistics

The Statistiche page, for one portfolio or the Total, over a horizon `(s, e]` as in "Horizons" (month, year to date, year, max, custom; max by default). Everything comes from the valuation series, its daily returns `r_d` and the movements; nothing new is stored. Asked by the user on 2026-12-03.

### Returns by month and year

Always over the whole series, whatever the horizon. The return of a calendar month is `Π (1 + r_d) − 1` over the days of the series in that month (the first and last months are cut to the series); the return of a year is the product over its days, so it is also `Π (1 + month) − 1`. Months with no day in the series have none.

**Against the benchmark, per year.** With `b_d` the benchmark line of the max horizon (domain "Benchmark", from 0 at its start): year `Y` = `(1 + b_end(Y)) / (1 + b_end(Y−1)) − 1`, where `b_end(Y)` is the value at the last day of `Y` in the series and `b_end` of the year before the first is 0. A year whose last value is missing has none; a year in which the line starts (its `since`) counts from there. The difference shown is portfolio minus benchmark. Example: `b` 0.02 at 2025-12-31 and 0.05 at 2026-02-06 → 2026 `1.05 / 1.02 − 1 = +2.941176…%`.

### Drawdown

Over the horizon, on the TWR, not on the value (a sale lowers the value without any loss). Wealth index `W_s = 1`, `W_d = W_{d−1} · (1 + r_d)`; peak `P_d = max(W_k, k ∈ [s, d])`; drawdown `DD_d = W_d / P_d − 1`, 0 or negative.

- **Maximum drawdown**: the minimum `DD_d`. With it: the **peak** (the first day on which `W` reached the `P` of the trough, or `s` when that is 1 and never exceeded before), the **trough** (the first day reaching the minimum) and the **recovery** (the first day after the trough with `W_d ≥` that peak; none if not yet recovered). No drawdown at all (minimum 0): none.
- **Current drawdown**: `DD_e`.
- The chart draws `DD_d` for every day of the horizon, `s` included at 0.

### Volatility and records

**Market days.** Prices move only on weekdays, so returns are first gathered into market days: each Monday to Friday of the horizon, with the Saturday and Sunday before it compounded in (`Π (1 + r_d) − 1`); weekend days at the end of the horizon join the last weekday before them, and a horizon with no weekday is one market day. A market day counts only if, on at least one of its days, something was invested (`V_{d−1} + B_d ≠ 0`).

- **Volatility** (annualised): sample standard deviation of the market-day returns (divided by `n − 1`) × √252. None below 20 market days.
- **Best and worst day**: the highest and lowest market-day return, with the date of its weekday (the earliest on a tie).
- **Best and worst month**: the highest and lowest return of the calendar months of the horizon, the first and last cut to it, counting only months with at least one market day counted (the earliest on a tie).
- **Positive months**: how many of those months have a return above 0, out of how many.
- **Distribution**: market-day returns counted in 14 bins: below −3%; then `[−3% + 0.5% k, −2.5% + 0.5% k)` for `k = 0 … 11`; then 3% and above.

### Where the gain comes from

Over the horizon, for each position (one asset in one portfolio), with `V` from its own series (0 before its first movement), `K` and realised gain from its movements dated up to the day (Position), `F` the fees of its trades in `(s, e]`, `I` its income in `(s, e]` (net income and accrued, as in `I_d`), `W` the tax withheld on its income in `(s, e]` (withheld / rate):

- realised `R = realised(e) − realised(s)`;
- latent `ΔU = (V_e − K_e) − (V_s − K_s)`.

Summed over the positions, the page shows:

| Bar | Amount |
| --- | --- |
| Prices and currencies, before fees | `ΔU + R + F` |
| Fees | `−F` |
| Coupons and dividends, gross | `I + W` |
| Taxes | `−(W + T)`, with `T` the tax movements dated in `(s, e]` (a credit is negative, so it adds) |
| **Net gain** | `ΔU + R + I − T` |

Under them: realised `R` and latent `ΔU`, both net of fees. The net gain is the change of the horizon minus `T` (the values of the positions add up to `V`, so `Σ (ΔU + R + I)` is the change).

**Fees and costs**: `F`, and `F` as a share of the deposits of the horizon (`Σ B_d`); no share when there are no deposits.

### Securities

One row per security (in the Total, its positions in every portfolio together, as one series), for every security whose series has, in `(s, e]`, a non-zero value or a flow:

- **contribution**: its change over the horizon (EUR);
- **TWR** over the horizon from its own daily returns;
- **annualised return**: its XIRR over the horizon (Return measures, 4), so only when that is at least 365 days long, counted from its first flow in the horizon; for shorter holdings the app shows the TWR alone and says it is under a year;
- **days held**: how many days of `(s, e]` its value is not 0;
- its value at `e`.

The best and worst are the rows with the highest and lowest contribution.

### Concentration

At `e`, on the securities with a value above 0 (in the Total, the same security in several portfolios is one): weights `w_i = V_i / Σ V`; the share of the largest 1, 5 and 10; the number of securities; the **effective number** `1 / Σ w_i²` (as many equal securities would be as concentrated).

### Deposits over time

- For each day of `[s, e]` in the series: `V_d` and the cumulative net deposits `N_d = Σ_{k ≤ d} (B_k − S_k)` since the first movement (not since `s`).
- Bars per calendar month when the horizon is at most 1 096 days long, per calendar year beyond, the first and last cut to the horizon: deposits `Σ B`, withdrawals `Σ S`, income `Σ I`, net deposits `Σ B − Σ S`.

### Counts

Movements dated in `(s, e]`: buys, sells (redemptions included), dividends and coupons. Securities held at `e` (as in Concentration). Date of the first movement.

**Example Q — statistics.** One portfolio, EUR, today 2026-02-06.

- ETF A. Buy 10 @ 100.00, fees 2.00 on 2025-12-22; buy 5 @ 96.00, fees 1.00 on 2026-01-07; sell 6 @ 104.00, fees 1.50 on 2026-01-28. Closes: 2025-12-22 100.00, 12-23 101.00, 12-29 98.00, 12-31 99.50; 2026-01-05 95.00, 01-07 96.00, 01-12 97.50, 01-19 101.00, 01-26 103.00, 01-28 104.00, 02-02 102.00, 02-05 105.00.
- Stock B. Buy 20 @ 50.00, fees 2.00 on 2026-01-02; dividend gross 10.00, withheld 2.60 on 2026-01-21. Closes: 2026-01-02 50.00, 01-09 47.00, 01-16 45.50, 01-23 48.00, 01-30 49.00, 02-04 51.00.
- Taxes: capital gain 5.00 on 2026-01-29; stamp duty 3.00 on 2026-01-31.
- Horizons: max (`s` = 2025-12-21) and custom `(2026-01-09, 2026-02-06]`, which has exactly 20 market days.

Every statistic above for both horizons; expected values in `packages/domain/test/fixtures/statistics.json`, computed independently from this section.

## Latent tax estimate

Per position (one asset in one portfolio) with an unrealised gain: `gain × rate`, with rate 33% for a crypto-asset (Italian rate from 2026, whatever its tax class), else 12.5% for tax class `government` and 26% otherwise, ETC/ETNs included. Positions at a loss count 0; losses are not offset against gains and past losses carried by the broker are ignored. The result is shown as an estimate and does not replace the broker's computation.

**Example C, continued.** Gain 65.00 at 12.5% → **8.13** (8.125).

**Example P — two portfolios.** ETF (26%) in portfolio 1 with gain +100.00 and in portfolio 2 with gain −40.00: latent tax **26.00** (not 15.60); with Example C's BTP in portfolio 2, the Total is **34.13** (34.125).

## CSV import

The file's rows become movements through a **mapping**: which column holds which field, and which kind each operation label is. A preset is a saved mapping; Directa's is built in.

### Kinds of row

| Kind | Becomes |
| --- | --- |
| `buy`, `sell`, `redemption` | A trade. Rows of the same order, type, date and security are one trade (partial fills): quantities and amounts are added. |
| `fee` | Added to the fees of the trade of the same order. |
| `accrued` | Added to the accrued interest of the trade of the same order (absolute value). |
| `income` | A `coupon` when the security is a bond, a `dividend` otherwise. |
| `income_tax` | Added to the tax withheld of the receipt of the same security and date; a `tax` of kind `withholding` when there is none. |
| `withholding` | A `tax` of kind `withholding` on the security (BOT discount, accrued interest). |
| `gain_tax`, `stamp_duty`, `other_tax` | A `tax` of kind `capital_gain`, `stamp_duty`, `other`, on the security when the row has one. |
| `ignore` | Nothing (cash transfers). |

A `fee` or `accrued` row goes to the trade of its order on the same day, else the last one before. Without its trade it is an error, shown and left out; an order with any row that cannot be read is left out whole. A label the mapping does not know is an error until the user gives it a kind.

### Fields

- **Date**: the operation date, not the value date.
- **Amount**: in EUR when the file has a EUR amount. When the row's currency is not EUR and the file also gives the amount in that currency, the movement is in that currency and the FX rate is `amount in currency / amount in EUR`, kept to 10 decimals; without it, the file's rate column; without that, the ECB rate of the date. A price in a foreign currency makes the trade one in that currency, whatever the amount column says.
- **Price**: the price column if there is one; otherwise `amount / quantity` (× 100 for a bond), kept to 10 decimals, so `quantity × price` returns the amount to the cent.
- **Redemption**: the quantity is the amount received (price 100) when the file gives none.
- **Taxes**: in a signed file the amount is the opposite of the row's (money out is a tax paid, money in is a credit); in an unsigned file it is taken as paid.
- **Tax on a trade row**: a tax column on a `buy`, `sell` or `redemption` row becomes a `tax` movement of its own, on the security and date of the trade, in EUR: kind `withholding` when the trade has accrued interest (the tax on it, a credit when bought), else `capital_gain` on a sale, else `other` on a purchase (a transaction tax, such as the French one).
- **Unit prices** (a mapping option): the price column is per unit of quantity, bonds included (1.0308 for 103.08%). The trade's value is `quantity × price` to the cent; what the amount has beyond it is accrued interest (nothing under a cent; an amount below the value is an error). The price of a bond is then `price × 100`.
- **Rows left out** (a mapping option): rows with a given column empty are not read, and are counted with the rows ignored, by label.
- Fees are in EUR.

### Duplicates

Each imported movement keeps an **import key** built from the row: the order reference when there is one, otherwise date, kind, security and amounts, plus an ordinal for identical rows of the file. A movement is

- **already imported** when one of the user's movements has the same key: never imported again, and flagged when its quantity, price, fees or amounts are no longer those of the file. For a key without an order reference the broker and the portfolio must be the same too: otherwise it is probably already present (the same dividend can come from two accounts);
- **probably already present** when a movement imported from no row of this file (and not from another order) has the same security and type and, for a trade, the same quantity, a price within 0.5% and a date within 5 days (a redemption: a date within 15 days); for income and taxes, the same net amount to the cent and a date within 20 days. Left out unless the user includes it. Each existing movement excuses one row only.

The import is all or none: if the movements chosen would break a quantity rule, nothing is written and the preview says which security and from which date.

### Trade Republic

Built-in preset for Trade Republic's transaction export (one quoted row per transaction, ISO dates, decimal point, signed amounts; asked by the user on 2026-12-03). Only rows with `asset_class` filled are read: card payments, transfers, interest and the taxes on cash are left out. `BUY` and `SELL` are trades, `DIVIDEND` income; `BENEFITS_SAVEBACK` is ignored (the cash bonus; the purchase it pays for has its own row). Each row is its own order, by `transaction_id`, so a later export covering the same days repeats nothing. ISIN from `symbol`; a symbol that is not an ISIN (`BTC`) is the ticker, and the crypto-asset of that symbol in EUR is looked up and matched by it. Prices are unit prices (above), so a bond's amount gives its accrued interest; `fee` are the fees, `tax` the tax of the trade.

### Directa order notes

Each note (PDF) becomes the rows its order has in Directa's CSV: `Acquisto` or `Vendita` with the quantity executed and the "Controvalore", `Commissioni`, and `Rit. etf` for the "Ritenuta" of a sale. From there it is a CSV import: same keys, so an order is recognised whichever of the two it came from first. The same order given twice counts once.

A note is left out, with the reason, when: it has a line of amounts that is not known; the fills do not add up to the quantity executed; the total is not `value + fees` (purchase) or `value − fees − tax` (sale) to the cent; it is not in EUR; its fills are on different days; a purchase has a tax; `price × quantity` is not the value (bonds).

### Securities

A security of the file is matched by ISIN to one the user can use, or to the one the user chose for that ISIN in an earlier import (a BTP Valore bought under its provisional ISIN). Otherwise it is looked up in the price sources and created, or the user picks one, or leaves its rows out.

## Cash accounts and goals

Apart from everything above (concept, 2026-12-03): no movement of a portfolio changes a cash account, and no number above includes cash. Only net worth, below, puts the two together. Everything here is in EUR.

### Entities

| Entity | Fields | Notes |
| --- | --- | --- |
| Cash account | owner, name | Scoped by owner like a portfolio. Listed in creation order. |
| Cash movement | type (`correction`, `transfer`), date, amount, note (optional); the account, or the two accounts of a transfer | The date is never in the future (Rome date). |
| Goal | owner, name, target amount (optional, > 0) | Listed in creation order. |
| Lock | goal, account, amount > 0 | At most one per goal and account, both of the same owner. It is the current state only: no date, no history. |

### Cash movements

| Type | The user enters | Stored | Effect |
| --- | --- | --- | --- |
| `correction` | account, date, new balance `X`, note | the difference `Δ = X − balance_a(date)`, where the balance is the one at the end of that date without this correction; signed | `+Δ` on the account |
| `transfer` | from, to (two different accounts), date, amount > 0, note | the amount | `−amount` on the first, `+amount` on the second |

- Movements only add up, so their order within a day does not matter.
- An account created with an opening balance and its date gets that as its first correction (from 0). A correction with `Δ = 0` is not recorded.
- A correction dated in the past moves every later balance of that account by `Δ`, today's included. The form shows today's balance before saving.
- Editing a correction changes date, note or new balance; `Δ` is computed again against the balance at that date without it. The other movements keep their stored amounts.
- A balance may be negative (an overdraft).
- No correction or transfer is refused because of the locks (concept, confirmed by the user on 2026-12-03).

### Balances

- `balance_a(d)` = sum of the effects on account `a` of the movements dated on or before `d`. The balance of the account is `balance_a(today)`.
- `locked_a` = sum of the locks on `a`; `available_a = balance_a − locked_a`.
- An account is **short** when `available_a < 0` and it has locks, by `min(locked_a, −available_a)`: the part of the locks its balance does not cover. A negative balance with no locks is an overdraft, not a shortfall (no lock to change; confirmed by the user on 2026-12-03).
- Totals: cash `C = Σ balance_a`; locked `L = Σ locked_a`; available `C − L`.
- **Net worth** `= V + C`, with `V` the headline value of the Total.
- **Cash series**: `C_d = Σ balance_a(d)` for each calendar day from the first cash movement to today, and `balance_a(d)` for one account. Horizons `1m`, `ytd`, `1y`, `max` (default) and custom, as in Statistics; the first point is the balance at the start of the horizon.

### Goals and locks

- `locked_g` = sum of the locks of goal `g`. With a target, progress `= locked_g / target`, shown up to 100%; the goal is reached at 100% or more.
- Setting the lock of goal `g` on account `a` to `x ≥ 0` is accepted when `x` is not above the current lock (lowering is always allowed), or when `x ≤ balance_a − (locked_a − current lock)`. `x = 0` removes the lock.
- A goal is flagged when one of its locks is on a short account. The shortfall is the account's; it is not split among the goals.
- Deleting a goal removes its locks. Deleting an account removes its corrections and its locks; each transfer with another account becomes a correction on that account with the same date, note and effect, so no other balance changes. The confirmation states what goes.

**Example R — cash accounts and goals.** Today 2026-02-12. Accounts A ("Conto") and B ("Deposito"); the portfolios are worth `V = 48 300.00`.

1. A created with 5 000.00 on 2026-01-05; B with 12 000.00 on 2026-01-10. Transfer A → B of 1 500.00 on 2026-01-20: A **3 500.00**, B **13 500.00**.
2. Correction on A on 2026-02-03, new balance 3 820.50: `Δ` = **+320.50**.
3. Goal "Auto", target 15 000.00: locks 10 000.00 on B and 2 000.00 on A, progress **80.00%**. Goal "Vacanze", no target: lock 1 000.00 on A. A: locked 3 000.00, available **820.50**. B: available **3 500.00**. `C` = **17 320.50**, `L` = 13 000.00, available **4 320.50**.
4. Raising "Vacanze" on A to 2 000.00 is refused: at most 3 820.50 − 2 000.00 = **1 820.50**.
5. Correction on A on 2026-02-10, new balance 2 400.00: `Δ` = **−1 420.50**, accepted. A: available **−600.00**, short by 600.00; both goals flagged.
6. "Vacanze" on A lowered to 500.00: accepted, A still short by **100.00**. "Auto" on A lowered to 1 900.00: A available **0.00**, no longer short; "Auto" locked 11 900.00, progress **79.33%**.
7. Correction on B dated 2026-01-15, new balance 12 250.00: `Δ` = **+250.00** (the balance that day was 12 000.00); B today **13 750.00**, available 3 750.00.
8. `C` = **16 150.00**, `L` = 12 400.00, available **3 750.00**; net worth **64 450.00**. Series `C_d`: 2026-01-05 5 000.00; 01-10 17 000.00; 01-15 17 250.00; 01-20 17 250.00; 02-03 17 570.50; 02-10 and today 16 150.00.
9. A deleted: the transfer becomes a correction of +1 500.00 on B on 2026-01-20, B stays **13 750.00**; "Auto" locked 10 000.00 (**66.67%**), "Vacanze" has nothing locked; `C` = 13 750.00 and the series starts on 2026-01-10 (12 000.00; 01-15 12 250.00; 01-20 13 750.00).

Expected values in `packages/domain/test/fixtures/cash.json`, taken from this example.

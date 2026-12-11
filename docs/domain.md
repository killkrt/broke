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
| Asset | type (`stock`, `etf`, `etc_etn`, `bond`, `crypto`), name, ISINs, ticker, exchange, quote currency, price source (provider + key, or manual), tax class (`standard` 26% or `government` 12.5%) | Assets found through a provider are shared reference data; assets created by hand belong to their creator. An asset can have more than one ISIN: a BTP Valore is subscribed under a provisional (placement) ISIN and then trades under another; movements under either belong to the same position. Searching the placement ISIN finds the trading listing and keeps both ISINs (D39); a shared asset found again that way gains the placement ISIN. Listed crypto ETPs are `etc_etn`; `crypto` is a crypto-asset held directly (Bitcoin), priced in EUR by onvista and found by its symbol. |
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
| **Realised gain** (position detail) | Σ realised gains of sells. Its percent (M18, asked by the user on 2026-12-07): realised gain ÷ Σ cost released `k` of the sells and redemptions; none when that cost is 0 (nothing sold, or only units that cost nothing). Example A: `91 / 624` = **+14.58%** (14.5833…). |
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

### 5. Total gain and simple return (M18)

What the investment has earned in all, asked by the user on 2026-12-07 ("how is it really going"). For each day `d` of the series, counted from the first movement (the headline figures, and the chart over `Max`; over a shorter horizon the chart uses "Gain over a horizon" below):

- **Net deposits** `N_d = Σ_{k ≤ d} (B_k − S_k)`;
- **Income to date** `C_d = Σ_{k ≤ d} I_k`;
- **Total gain** `G_d = V_d − N_d + C_d`: prices, realised gains, income net of withholding, fees; before capital gains tax and stamp duty, like every return (confirmed by the user on 2026-12-07). It equals the sum of the daily changes up to `d` (Change per period);
- **Simple return** `G_d / N_d`, the gain on the net deposits (the "simple return" of brokers and trackers); none when `N_d ≤ 0`.

- **Gain/loss on cost** (asked by the user on 2026-12-07, the figure of Getquin): `V_d − K_d`, with `K_d` the invested capital (Σ `K` of the positions after the movements dated up to `d`); percent `(V_d − K_d) / K_d`, none when `K_d` is 0. Today it is the headline gain/loss.

Headline: **total gain** `V − net deposits + income received`, the same as `G` today, and its percent on the net deposits (none when they are 0 or less).

**Gain over a horizon** (M20, asked by the user on 2026-12-11: the gain chart starts from 0 at the start of the range; chosen by the user: "as if bought at the start of the period"). Over a horizon `(s, e]`, for each day `d` from `s` to `e`, as if everything held at the close of `s` had been bought that day at its value:

- **Total gain of the horizon** `G_d − G_s`, the sum of the daily changes of `(s, d]`. Its **base** is `V_s + N_d − N_s`: the starting value plus the net deposits of the horizon. **Simple return of the horizon** = gain ÷ base, none when the base is 0 or less.
- **Under the headline value** (M21, asked by the user on 2026-12-11: the TWR next to an amount in euro misleads): the total gain of the horizon at `e` in euro, which is the change of the horizon, and its simple return; without a simple return, the amount alone. Over `Max` they are the headline total gain and its percent on net deposits. The TWR of the horizon is a headline figure of its own.
- **Rebased cost** `K′_d`, the sum over the positions of: at `s`, the position's value at the close of `s` (0 when nothing is held); after `s`, in processing order, a buy adds its cost, fees included, and a sell or redemption of `n` out of the `q` held leaves `K′ × (q − n) / q` (0 when it closes the position); splits and income leave it as it is. **Gain/loss on cost of the horizon** `V_d − K′_d`, percent `(V_d − K′_d) / K′_d`, none when `K′_d` is 0.
- When `s` is before the first movement (`Max`), `V_s = N_s = G_s = 0` and `K′ = K`: the figures are those from the first movement, and the last point is the headline. Over any other horizon the first point is 0 and the last one is not the headline.
- The total gain of the horizon counts the income and the sales of the horizon; the gain on cost only what is still held, as from the first movement.

**Drawdown of the chart**: over a horizon `(s, e]`, `W_d / max(W_k, s ≤ k ≤ d) − 1` with `W` the TWR growth from `s` (`W_s = 1`): the drawdown of Statistics, one value per point.

**Example E, continued.** Day 4: dividend net 30.00, close 105, `V = 1 575`.

| Day | `N_d` | `C_d` | `G_d` | Simple | TWR growth | Drawdown (max) |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | 1 000 | 0 | 0 | 0 | 1 | 0 |
| 1 | 1 000 | 0 | +100 | +10.00% | 1.10 | 0 |
| 2 | 2 100 | 0 | −120 | −5.7142…% (`−120 / 2 100`) | 0.99 | −10.00% |
| 3 | 1 575 | 0 | 0 | 0 | 1.05 | −4.5454…% (`1.05 / 1.10 − 1`) |
| 4 | 1 575 | 30 | +30 | +1.9047…% (`30 / 1 575`) | 1.07 (`r_4 = 30 / 1 575`) | −2.7272…% (`1.07 / 1.10 − 1`) |

Invested capital `K_d`: 1 000, 1 000, 2 100, then the sell of 5 at the average 105 leaves `15 × 105 = 1 575`, and 1 575 on day 4. Gain/loss on cost: 0, **+100** (+10.00%), **−120** (−5.7142…%), **0**, **0**: on day 4 the dividend is in the total gain (+30) but not on cost.

Headline on day 4: total gain **+30.00**, **+1.9047…%**. Under the value over `(1, 4]`: **−70.00**, **−4.1791…%**; the TWR of the same horizon is `1.07 / 1.10 − 1` = **−2.7272…%**. Over `(1, 4]`: the drawdown is 0 on day 1, then −10.00%, −4.5454…%, −2.7272…% (the peak is day 1); `N` and `C` are the same as over the max horizon. Gain over the horizon (`V_1 = 1 100`, `N_1 = 1 000`, `G_1 = +100`; `K′_1 = 1 100`, the 10 units at 110):

| Day | Total gain | Base | Simple | `K′_d` | On cost | Percent |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 0 | 1 100 | 0 | 1 100 | 0 | 0 |
| 2 | −220 | 2 200 (`1 100 + 2 100 − 1 000`) | −10.00% | 2 200 (`1 100 + 1 100`) | −220 | −10.00% |
| 3 | −100 | 1 675 (`1 100 + 1 575 − 1 000`) | −5.9701…% (`−100 / 1 675`) | 1 650 (`2 200 × 15 / 20`) | −75 | −4.5454…% (`−75 / 1 650`) |
| 4 | −70 | 1 675 | −4.1791…% (`−70 / 1 675`) | 1 650 | −75 | −4.5454…% |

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

Share of `V` (`value / V`) by asset class, by asset type, by quote currency, by security and by area; groups ordered by value, largest first. Closed positions and positions worth 0 are left out. The currency is the one the security is quoted in, not that of what an ETF holds.

**Area.** Each security has country weights: the published breakdown of an ETF; the company's country for a stock; the issuer's for a bond (if the source has none: the first two letters of a stock's or bond's ISIN when they are a country, so not `XS`, `EU`). A breakdown is in percent of the fund: the value of a country is `value × percent / 100`; what is missing to 100 (cash, "other", unrecognised names) is **other**. Negative percentages are ignored; if the others add up to more than 100 they are first divided by their sum. A security with no country data, every ETC/ETN and every crypto-asset, is **unassigned**. Countries are grouped in areas: North America (US, CA), Latin America, Europe (Russia and Turkey included), Asia-Pacific (Australia and New Zealand included), Middle East and Africa; unknown countries are in **other**.

**Class (M19).** Classes: equity, bond, commodity, crypto, cash, other. Each security has class weights in percent of its value:

1. the user's choice, if they made one for that security: 100% of the chosen class (any of the six). The choice belongs to the user, also on a shared security;
2. otherwise by type: `stock` → equity 100%, `bond` → bond 100%, `crypto` → crypto 100%, `etc_etn` → commodity 100% (a crypto ETP included, until the user chooses);
3. an `etf` takes the mix its source publishes (equity, bond, cash, commodity, other). Same rules as for the countries: negative percentages are ignored (they add nothing, not even to other); if the others add up to more than 100 they are first divided by their sum; what is missing to 100 is **other**;
4. an `etf` without a published mix, and without a choice, is **unassigned**.

The value of a class is the sum over the securities of `value × percent / 100` (with the sum as divisor instead of 100 when it is above 100).

**Example L — allocation.** Portfolio with ETF A (EUR, value 6 000; US 70%, JP 10%, GB 15%, rest unlisted), stock B (USD, value 3 000; US), bond C (EUR, value 1 000; IT), ETC D (EUR, value 2 000). `V = 12 000`. By type: etf 6 000 (50%), stock 3 000 (25%), etc_etn 2 000 (16.67%), bond 1 000 (8.33%). By currency: EUR 9 000 (75%), USD 3 000 (25%). By area: North America 7 200 (60%: US 7 200), unassigned 2 000, Europe 1 900 (GB 900, IT 1 000), Asia-Pacific 600, other 300.

**Example L3 — allocation by class.** The securities of Example L (ETF A with no published mix, stock B, bond C, ETC D) plus: ETF E (value 4 000; mix bond 99.88%, cash 0.12%); ETF F (value 2 000; mix equity 58.42%, bond 41.58%); ETF G (value 1 000; mix equity 97%, cash 1%, the rest unlisted) for which the user chose the class bond; ETF H (value 500; mix equity 90%, cash 20%, other −3%). Expected: the value and share of each class (equity, bond, commodity, cash, other, unassigned), `V`, and the classes of F and H alone. `V = 19 500`. By class: bond 6 826.8 (35.01%: C 1 000, E 3 995.2, F 831.6, G 1 000), unassigned 6 000 (A), equity 4 577.49 (B 3 000, F 1 168.4, H 409.09), commodity 2 000 (D), cash 95.71 (E 4.8, H 90.91); no other, since E and F reach 100, H goes over it and G's own mix is not used. H alone: equity 409.0909…, cash 90.9090… (divided by 110).

### Benchmark

One security or index for each portfolio and one for the Total, changeable at any time (decided by the user on 2026-11-30), compared with its TWR. Its return on day `d` of the horizon `(s, e]` is `(P_d / x_d) / (P_s / x_s) − 1`, with `P` the last known price (close, or the latest quote on its Rome date, which replaces that day's close) and `x` the last ECB rate on or before the day (1 for EUR; before the first rate, the first one). The series is used as the source publishes it: no split correction (sources restate), no dividends added (a price index or a distributing ETF is compared without them). When no price is known on `s`, the line starts from 0 at the first price known within the horizon, and that date is shown; days before it have no value. No price at all, or no rate of its currency: no benchmark. On the day horizon there is none when no price is dated after `s`; minute by minute when the benchmark has bars of the same session: `(p / x_now) / (P_s / x_s) − 1`, 0 before its first bar.

**Example M — benchmark.** USD index, closes 100.00 (2025-01-02), 102.00 (2025-01-03), 101.00 (2025-01-07); rates 1.00 (01-02), 1.02 (01-03), 1.01 (01-06). Horizon `s = 2025-01-02`, `e = 2025-01-07`: 01-03 `102/1.02 / 100 − 1 = 0`; 01-04 and 01-05 0; 01-06 `102/1.01/100 − 1 = +0.990099…%`; 01-07 `101/1.01/100 − 1 = 0`. With `s = 2025-01-01` the line starts at 2025-01-02 (since 2025-01-02, value 0) and has the same values after it.

### Calendar

Per position (one asset in one portfolio), from today's quantity; in the Total, events of the same asset, kind and date are added up. Euro amounts use today's rate of the event's currency: the last ECB rate, else that of the owner's last movement in it.

- **Coupons**: dates of the coupon schedule from today to one year from today (29 February → 28 February), included; gross = nominal held now × rate / frequency; net of 12.5% (`government`) or 26%. A zero-coupon bond has none. A date on which a coupon is already recorded for that position is left out.
- **Redemptions**: the nominal held, on the maturity date, whatever the date (today or later). No tax is taken off.
- **Expected dividends** (estimate): every dividend recorded on a position still held, at date `d` such that `d ≤ today < d + 1 year`, is projected to `d + 1 year` (29 February → 28 February). Gross = recorded gross × (quantity held now ÷ quantity held at the end of the day before `d`, brought to today's units by the ratios of the splits dated from `d` on), net of the same withholding percentage, in the currency of the recorded dividend. Left out when nothing was held at the end of the day before `d`.
- **Income received per calendar year**, from the year of the first movement: dividends (net), coupons (net), accrued interest (received − paid), total. The totals add up to "Income received".
- **Income by month** (M17): 24 calendar months, from 11 before the month of today to 12 after it. For the months up to today's: dividends (net) and coupons (net) of the movements dated in the month, at each movement's rate, as in the income per year but without accrued interest (it belongs to a trade, not to a receipt). For today's month and the 12 after it: **expected**, the sum of the net amounts of the coupons and expected dividends above dated in the month. Today's month has both.
- **Expected in 12 months**: the sum of the net amounts of the coupons and expected dividends above. **Expected yield on cost** = that sum ÷ invested capital (Σ `K` of the open positions of the portfolio, or of all); **on value** = that sum ÷ `V`. None when the divisor is 0. Both are estimates: they hold what is held now for a year and repeat last year's dividends.
- **Maturities per year** (M17): for each calendar year from that of the first redemption above to that of the last, the sum of the redemptions dated in it (EUR at today's rate) and how many they are; a year in between with none has 0.

**Example N — calendar.** Today 2026-11-30. Stock: buy 100 on 2025-06-02; dividend 2026-05-20 gross 50.00 EUR, withheld 13.00; dividend 2025-11-20 gross 40.00, withheld 10.40; split 2:1 on 2026-07-01; buy 50 on 2026-09-01 (250 held). Expected: 2027-05-20, quantity before 100 → 200 in today's units, gross `50 × 250/200 = 62.50`, withheld 16.25, net **46.25**. The one of 2025-11-20 is more than a year old and is not projected. BTP of Example C: coupons 2027-03-01 and 2027-09-01, gross 150.00, net 131.25 each; redemption 2030-03-01, 10 000.00. Income per year: 2025 dividends 29.60, accrued −58.01, total −28.41; 2026 dividends 37.00, coupons 262.50, total 299.50.

**Example N, continued — months, yield and maturities.** The stock's buys are at 10.00 and 6.00 without fees (`K = 1 300.00`), its price today is 6.50 (`V = 1 625.00`); the BTP is worth 9 920.00 (`K = 9 855.00`). Months 2025-12 to 2027-11. Received: 2026-03 coupons 131.25; 2026-05 dividends 37.00; 2026-09 coupons 131.25; nothing in the others (the dividend of 2025-11-20 is before the first month). Expected: 2027-03 131.25; 2027-05 46.25; 2027-09 131.25; 0 in the others, 2026-11 included. Expected in 12 months **308.75**; on cost `308.75 / 11 155.00` = **2.7678…%**; on value `308.75 / 11 545.00` = **2.6743…%**. Maturities: 2030, 10 000.00, one.

### Positions map

For one portfolio or the Total and a horizon `(s, e]` (day, week, month, year to date, year, max: "Horizons"): one cell per security with a value above 0 at `e` (in the Total, its positions in every portfolio together, as one series, as in Statistics "Securities"):

- **value** `V_i` at `e` and **weight** `V_i / Σ V`;
- **return**: the TWR of its own series over the horizon; a security bought within the horizon counts from its first day;
- **contribution**: its change over the horizon (EUR).

Cells are ordered by value, largest first. Example Q, max horizon: A 945.00 (48.0916…%) and B 1 020.00 (51.9083…%), with the return and contribution of Statistics "Securities".

### Price and purchases of a security

The chart of the position page, for one security in one portfolio, or in the Total (its positions in every portfolio together), over a horizon `(s, e]` (month, year to date, year, max, custom); `s` is not before the day before the security's first movement in that scope. Everything is per unit **as units are today**: with `u_p(d)` the product of `new/old` of the splits of position `p` dated after `d` (a split dated on `d` is already applied on `d`, as in the processing order). The splits of a position are those its prices consider (Valuation series, "Prices and splits"): its own, plus those recorded in the owner's other portfolios while it held nothing, so a position closed before a split is drawn in today's units too.

- **Price** on day `d`: the price used on `d` (Valuation series: last known price, or the last trade before the first known one), carried to today's units, divided by the FX rate of `d`; for a bond it stays a percentage of nominal, divided by the rate when its currency is not the euro. The closed-holding correction of "Prices and splits" is not applied. A point is **stale** when its price is more than five weekdays older than `d`.
- **Average cost** on day `d`: `Σ_p K_p(d) / Σ_p (q_p(d) · u_p(d))` (× 100 for a bond), with `K_p` and `q_p` after the movements dated up to `d`; none while nothing is held. It is the "average price" of the position, in today's units.
- **Trades**: each buy, sell and redemption dated in `(s, e]` with its quantity `n · u_p(date)` and its price `p / x / u_p(date)` (its own price and rate; fees left out). A redemption is at 100.

One point per calendar day from `s` (or the first movement, when later) to `e`.

**Example U — price and purchases.** The USD stock of Example G, no known price (the trades give price and rate), today 2025-11-29, max horizon. Units today are post-split: `u = 2` up to 2025-06-09, 1 from the split on.

| Day | Price (EUR, today's units) | Average cost | Trades |
| --- | --- | --- | --- |
| 2025-02-03 | `50 / 2 / 1.04` = 24.0384… | `963.5384… / 40` = 24.0884… | buy 40 @ 24.0384… |
| 2025-06-09 | 24.0384… | 24.0884… | |
| 2025-06-10 | `30 / 1.14` = 26.3157… | `722.6538… / 30` = 24.0884… | sell 10 @ 26.3157… |
| 2025-09-01 | `28 / 1.17` = 23.9316… | `843.3119… / 35` = 24.0946… | buy 5 @ 23.9316… |
| 2025-11-29 | 23.9316… (stale: its price is of 2025-09-01) | 24.0946… | |

For ETF A of Example Q (max horizon, no split): the price is its last close; the average cost is 100.20 from 2025-12-22, `1 483 / 15` = 98.8666… from 2026-01-07 and unchanged by the sale; trades buy 10 @ 100.00, buy 5 @ 96.00, sell 6 @ 104.00.

Expected values of Examples N (continued) and U in `packages/domain/test/fixtures/charts.json`, computed independently from this section.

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

### Risk and return (M17)

Over the horizon, on the market days counted in "Volatility and records", with returns `r_k`. None of these below 20 of them.

- **Risk-free rate**: the euro short-term rate (€STR) of the ECB, percent per year. The rate `ε_d` of calendar day `d` is the last published on or before `d`; before the first one known, the first one. A market day `k` earns `f_k = Σ ε_d / 36 000` over its calendar days (the weekday and the weekend days gathered into it; actual/360, as the rate is quoted). With no rate known at all, Sharpe and Sortino have no value. Shown with them: the mean of `ε_d` over the calendar days of the horizon.
- **Excess return** `x_k = r_k − f_k`, with mean `x̄` over the `n` market days counted.
- **Sharpe ratio** = `x̄ / sd(x) × √252`, `sd` the sample standard deviation (divided by `n − 1`). None when `sd(x) = 0`.
- **Sortino ratio** = `x̄ × √252 / √(Σ min(x_k, 0)² / n)`. None when no `x_k` is negative.
- **Against the benchmark.** The benchmark's return on market day `k` is `β_k = (1 + b_z) / (1 + b_a) − 1`, with `b` its line (domain "Benchmark"; any starting point gives the same ratio), `z` the last calendar day of the market day and `a` the calendar day before its first one; it exists when the line has a value on both. On the market days counted where it exists (at least 20, else none): **beta** = `cov(r, β) / var(β)` and **correlation** = `cov(r, β) / (sd(r) · sd(β))`, sample covariance and variances (divided by `m − 1`) on those days alone. None when a variance is 0, or without a benchmark.

### Rolling return (M17)

The return of the twelve months ending on each day: with `W` the wealth index of the whole series (`W = 1` on the day before the first movement, `W_d = W_{d−1} · (1 + r_d)`), `R_d = W_d / W_{d−12 months} − 1`, for every day `d` of the horizon `(s, e]` whose `d − 12 months` (29 February → 28 February) is not before the day before the first movement. The benchmark's, on the same days, is `(1 + b_d) / (1 + b_{d−12 months}) − 1` when its line has both values. Under a year of history there is no point.

Example: one ETF, buy 10 @ 100.00 without fees on 2025-01-31; closes 100.00 (2025-01-31), 105.00 (2025-02-28), 110.00 (2026-01-30), 121.00 (2026-02-27), 126.00 (2026-03-10); today 2026-03-10. The first point is 2026-01-30 (`2025-01-30` is the day before the first movement): `1.10 / 1 − 1` = **+10%**. On 2026-02-28: `1.21 / 1.05 − 1` = **+15.2380…%**. On 2026-03-10: `1.26 / 1.05 − 1` = **+20%**.

### Correlation between securities (M17)

How the securities held now moved together over the horizon, and how much of the risk each one carries at today's weights. It is about prices, not about what was held when: a security bought last week counts with its whole price history.

- **Securities**: those with a value above 0 at `e` (as in Concentration) whose prices come from a provider (not entered by hand, and with at least one known price); the 15 largest by value when there are more. The share of `Σ V` they make up is shown when it is below 100%.
- **Prices**: for security `i`, `P_i(d)` = its last known price on or before `d` (trade prices are not used), carried to today's units as in "Price and purchases of a security", divided by the FX rate of `d`.
- **Sample**: `t_0` = `s`, or the latest first-known-price date among those securities when that is later; `t_1 … t_n` the weekdays (Monday to Friday) after `t_0` up to `e`. Returns `ρ_i,k = P_i(t_k) / P_i(t_{k−1}) − 1`. Below `n = 20` there is no result.
- Means, sample variances and covariances (divided by `n − 1`) of the `ρ` on the sample. **Volatility** of a security = `sd(ρ_i) × √252`. **Correlation** `c_ij = cov_ij / (sd_i · sd_j)`; none when one of the two never moved.
- **Average correlation**: the mean of `c_ij` over the pairs `i < j` that have one; none without such a pair.
- **Weights** `w_i = V_i / Σ V` over those securities. **Share of the risk** of `i` = `w_i · Σ_j w_j cov_ij / Σ_i Σ_j w_i w_j cov_ij`; the shares add up to 1; none when the denominator is 0.

**Example V — risk, rolling return and correlation.** Example Q, with:

- €STR published: 2.00 on 2025-12-19, 1.90 on 2026-01-16.
- Benchmark, an index in EUR, closes: 2025-12-22 200.00, 12-23 201.00, 12-29 198.00, 12-31 199.00; 2026-01-05 196.00, 01-07 197.00, 01-12 199.00, 01-14 200.00, 01-19 202.00, 01-21 201.00, 01-26 204.00, 01-28 205.00, 02-02 203.00, 02-05 206.00.
- The closes of A and B come from a provider.

For the max horizon and the custom one `(2026-01-09, 2026-02-06]`: mean risk-free rate, Sharpe, Sortino, beta and correlation with the benchmark (on the max horizon the first market day, 2025-12-22, has no benchmark return: the line starts that day); no rolling point (under a year); between A and B: the sample (`t_0` = 2026-01-02 with 25 weekdays on max, because B's first price is of that day; `t_0` = 2026-01-09 with 20 on the custom one), volatilities, correlation, weights `945 / 1 965` and `1 020 / 1 965`, shares of the risk. Expected values in `packages/domain/test/fixtures/risk.json`, computed independently from this section, with the rolling example above.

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

A security of the file is matched by ISIN to one the user can use, or to the one the user chose for that ISIN in an earlier import (a BTP Valore bought under its provisional ISIN). Otherwise it is looked up in the price sources and created, or the user picks one, or leaves its rows out. An Italian government bond's placement ISIN is looked up as in the search (D39): the security found carries both ISINs, so the rows match it.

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
- **Net worth series** (M17): for each calendar day `d` from the earlier of the first portfolio movement and the first cash movement to today: investments `V_d` (the valuation series of the Total; 0 before its first movement), cash `C_d` (0 before the first cash movement) and their sum. Same horizons; the first point is the state at the start of the horizon. Empty when there is no movement of either kind by today.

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
10. Net worth series at step 8, with investments first bought on 2026-01-08 and worth 48 000.00 until 2026-01-31, 48 300.00 from 2026-02-01: 2026-01-05 **5 000.00** (cash alone); 01-08 **53 000.00**; 01-10 **65 000.00**; 01-15 **65 250.00**; 02-01 **65 550.00**; 02-03 **65 870.50**; 02-10 and today **64 450.00**.

Expected values in `packages/domain/test/fixtures/cash.json`, taken from this example.

## Savings plan (PAC)

Concept, "Savings plan (PAC)" (2026-12-03). The formulas are those of the user's Google Sheet "PAC - Piano di accumulo", read on 2026-12-03; where this section departs from the sheet it says so. A plan changes no number above: it is a second reading of some movements of its portfolio.

### Entities

| Entity | Fields | Notes |
| --- | --- | --- |
| Plan | portfolio, state (`active`, `closed`), target amount `T > 0` (EUR), target date `D`, monthly budget `B` (optional, `> 0`), creation date, closing date (when closed) | Scoped by the portfolio's owner. At most one `active` plan per portfolio. Dates are Rome dates. `D` is not before today when it is set or changed; a late plan can be saved with its date unchanged. |
| Class | plan, name, weight `w_c` (`0 < w_c ≤ 100%`; `0` when retired), retired (yes/no), position | `Σ w_c = 100%` over the active classes. A class is retired exactly when all its securities are retired. A plan has at least one active class. A new plan proposes Azioni, Commodities, Bond. |
| Plan security | class, asset (any type but `bond`), share of the class `s_i` (`0 < s_i ≤ 100%`; `0` when retired), fractional (yes/no), retired (yes/no), position | `Σ s_i = 100%` over the active securities of each class; an active class has at least one active security; an asset appears once in a plan, retired or not. Target weight `t_i = w_c · s_i` (0 when retired). Moving a security to another class keeps its links. |
| Link | plan, movement | Only a `buy` or a `sell` of a plan security in the plan's portfolio, and only to an `active` plan. Set and removed by the user only. A movement has at most one link per plan; links to closed plans stay as they were and do not stop a link to the active one. |
| Month record | plan, month, security (with its class, and the class's name then), asked units `A_i`, unit price `p_i`, asked amount `A_i · p_i` | See "Month by month". |

A plan is saved only when the sums are exactly 100%. Weights and shares are entered with up to 2 decimals.

**Changes that touch the links.** A link is dropped with its movement (deleted), and when the movement moves to another portfolio, changes asset, or becomes a type other than `buy` or `sell`. A change of the movements or of the links (link, unlink, edit, delete, move) that would make the units of the plan negative at some date (`q_i` below) is refused with an explanation, as the portfolio refuses a negative quantity; linking or unlinking several movements is checked on the result of all of them. The asset of a plan security cannot become a `bond`.

**Removing a security or a class.** Removing a security that has linked movements **retires** it (concept, chosen by the user on 2026-12-03): `s_i = 0`, `t_i = 0`, its links and its month record are kept, and its movements can still be linked and unlinked (to record its sale, say). The other securities of its class must then add up to 100% again. A retired security counts in units, deposited, value, gain, the series and month by month like any other; it has no target quantity and is never proposed (`Q_i = M_i = A_i = N_i = 0`, progress not shown). A security without linked movements is removed outright, with its rows of the month record (nothing was ever bought, so past months would only show it as not bought). Removing a class does the same to each of its securities; the class is retired (`w_c = 0`) when some of them are retired, removed otherwise; the other classes must add up to 100% again. A retired security comes back by giving it a share again (and its class a weight, when retired), at which point the sums are checked as for any change; a retired security whose links are all removed by the user stays retired until removed again, which then removes it outright. The confirmation says which securities are retired and which removed.

### Prices and units

- **Units** `q_i(t)` on day `t`: the linked buys minus the linked sells of the security dated up to `t`, in the processing order, with every split of that asset in the plan's portfolio dated up to `t` applied (`q ← q · new/old`, truncated to 8 decimals as in "Position"). A split on a day when the plan holds none of the security changes nothing (the portfolio's own check already applies to the split; there is no error here).
- **Unit price** of a security on day `t`, in EUR: the price per unit the valuation series of the portfolio uses for that asset on `t` (last known price, latest quote for today, trade prices before the first known price, split handling of "Prices and splits", rate of that day), divided by that day's rate. On a day without a close it is the last close before it; a trade price is used only before the first known price, never between two closes. Only the units come from the plan: the price is the portfolio's, so the same security never has two prices on one day. For a security the portfolio has never traded, its own prices and rates by the same rules, without trade prices.
- `p_i` is the unit price today (the last point of the series, so the headline's price). A security with no price at all is flagged, counts 0 in `V`, and its quantities below are 0.
- When `q_i` today is more than the quantity the portfolio holds (a sale not linked), the security is flagged: the plan counts units that are no longer there.

### Numbers

Today is `d` (Rome date); for a closed plan, `d` is its closing date (see "End"). Everything is computed on the linked movements dated up to `d` only, in EUR.

| Number | Formula |
| --- | --- |
| Units held `q_i` | `q_i(d)`, above. |
| Deposited `dep_i`, `Dep` | `dep_i` = Σ cost of the linked buys (`n·p·f / x + c`) − Σ proceeds of the linked sells (`n·p·f / x − c`): the net deposits of the linked movements. `Dep = Σ dep_i`. |
| Value `V_i`, `V` | `V_i = q_i · p_i`; `V = Σ V_i`. |
| Gain | `G = V − Dep`; percent `G / Dep` (none when `Dep ≤ 0`). It is on net deposits, as in the sheet, not on the cost of the open positions as the portfolio's gain is. |
| Progress | `Dep / T`, shown up to 100%. The plan is **reached** when `Dep ≥ T`. |
| Left to deposit `R` | `max(0, T − Dep)`. |
| Months left `m` | `max(1, (year(D) − year(d))·12 + month(D) − month(d) + 1)`: the calendar months from the current one to the target's, both included. The plan is **late** when `D < d` and it is not reached; then `m = 1`. A closed plan is never flagged late, but `m`, required per month, `C`, `Q_i` and `M_i` are still computed at its closing date. |
| Required per month | `R / m`. |
| Estimated capital at the target date `C` | `V + R`: today's value plus what is still to deposit. |
| Target quantity `Q_i` | `C · t_i / p_i`, rounded to a whole unit (half away from zero); rounded to 8 decimals (half away from zero) for a fractional security. 0 for a retired security. |
| Missing `M_i` | `max(0, Q_i − q_i)`. |
| Progress of a security | `min(1, q_i / Q_i)`; 1 when `Q_i = 0`; none for a retired security. |
| Current weight, difference | `V_i / V` (0 when `V = 0`); difference `V_i / V − t_i`, in points (a retired security or class has target 0%, so its difference is its whole weight). For a class, the sums over its securities. |

Sizing the target quantities on `C`, not on `T`, is what sends the new purchases to the securities below their weight.

### This month

`b_i` = units of the linked buys of the security dated in the current month, each in today's units (multiplied by the `new/old` of the splits after it up to `d`); `I` = their total cost, fees included, over all securities. The sheet nets the month's sells from both; here only buys count, so a sale does not come back as a purchase proposed in the same month.

| Number | Formula |
| --- | --- |
| Asked this month `A_i` | `round((M_i + b_i) / m)` in whole units (half away from zero); for a fractional security rounded to 8 decimals. Amount `A_i · p_i`. `b_i` is in the formula even when `M_i = 0`: a security already at its target that was bought this month is asked part of what was bought (so a month's record can ask units of it). |
| To buy now `N_i` | `max(0, A_i − b_i)`; cost `N_i · p_i`. A fractional security shows the cost only. |
| Proposed | `Σ N_i · p_i`. |
| Margin on the budget | `B − I − proposed` (only with a budget; negative when the plan asks more than the budget). |
| Deposits at the target date with the budget alone | `Dep + max(0, B·m − I)`. |
| Purchases not linked | Count of the `buy` movements of the plan's securities in its portfolio dated in the current month up to `d` and not linked to the plan. |

When the plan is reached, `A_i = N_i = 0` for every security (the sheet would go on proposing purchases to rebalance). A whole-unit security with less than half a unit a month missing gets 0 until the months left are few enough: that is the sheet's behaviour, kept. A flagged security without a price gets 0.

### Month by month

- For each month from the plan's creation to the current one (to the closing month for a closed plan) and each security: asked (`A_i` and `A_i · p_i`) and bought (units and cost of the linked buys dated in that month). Bought units are in the units of the month's last day (of `d` for the current month and for a closed plan's closing month): each buy multiplied by the `new/old` of the splits after it up to that day, as `b_i` is.
- The record of a month has one row per security of the plan as it is then, retired ones included (asked 0, with their price). A security removed later loses its rows (above), so a past month never shows it.
- The current month is live. A month that has ended is **recorded** once: its asked figures are computed as at its last day (that day's prices and rates, the linked movements dated up to that day, the plan as it is then, `m` counted from that month) and stored; they never change after. The record is written the first time the plan is read or changed after the month ends, before anything else, and every change of the plan or of its links writes it first, so the plan used is the one in force when the month ended. Months with no access in between are recorded one by one in the same way. Bought is always read from the movements, so a movement linked later still counts in its month.
- Closing a plan records its closing month at once, as at the closing date.
- Months before the plan's creation that have linked buys show bought only.
- A month is **fully bought** when `b_i ≥ A_i` for every security of its record (bought units in that month's units). The current month of an active plan is judged on its live `A_i`. The test is literal: a month that asked 0 of every security (a reached plan) is fully bought. A month with no record (before the plan) is not marked.
- A past month shows each security under the class it had then, by the class's current name, or by its name then when the class has since been removed.

### Series

- For each day `t` from the first linked movement to `d`: `Dep_t` (linked movements up to `t`) and `V_t = Σ q_i(t) · unit price of the security on t` (a security with no price yet on `t` counts 0).
- Gain per month: `V_t − Dep_t` on the last day of each month, and on `d` for the current one, from the month of the first linked movement to that of `d`.
- Projection, when the plan is active and not reached: a straight line from (`d`, `Dep`) to (`D`, `T`); with a budget, a second one to (`D`, `Dep + max(0, B·m − I)`). When late, none.

### End

- **Reached**: proposes nothing (above); the rest is shown as usual. A sale that brings `Dep` under `T` again ends the reached state.
- **Late**: flagged until the user moves the date or closes the plan.
- **Closed**: read-only. Its classes, securities, links and record stay; nothing can be linked or unlinked. It shows its state on the closing date: the numbers with that day's prices, the allocation, the series up to that day, month by month up to the closing month; no purchases of the month, no projection, no late flag. A movement edited later still changes it, because bought always follows the movements. It can be deleted, not reopened.
- **Deleted**: the plan, its classes, securities, links and record go; never a movement. Deleting a portfolio (allowed only without movements) deletes its plans.

**Example S — a plan shaped like the user's sheet, with invented data.** The user's sheet (2026-12-03) checked the formulas on their real purchases; those stay out of the repository (D30), so this example keeps the sheet's shape (three classes, two securities in one, buys over several months, two securities above their weight) with invented securities, prices and quantities. Today 2026-12-03. `T` = 40 000.00, `D` = 2027-12-31, `B` = 1 400.00. All assets in EUR, type `etf` or `etc_etn`, whole units, no fees. Every movement below is linked.

| Class | `w_c` | Security | `s_i` | `t_i` | Price |
| --- | --- | --- | --- | --- | --- |
| Azioni | 70% | World equity (Equity) | 100% | 70.00% | 24.50 |
| Commodities | 10% | Physical gold (Gold) | 100% | 10.00% | 61.80 |
| Bond | 20% | Global aggregate bond (Agg) | 75% | 15.00% | 5.12 |
| Bond | | Inflation-linked bond (Infl) | 25% | 5.00% | 98.40 |

Buys: Gold 10 @ 52.30 (2025-07-14), 12 @ 55.10 (2025-10-01), 18 @ 58.75 (2026-08-03), 20 @ 60.20 (2026-11-16); Equity 400 @ 22.84 (2026-08-03), 60 @ 23.61 (2026-10-01), 55 @ 24.05 (2026-11-02); Infl 15 @ 96.25 (2026-08-03); Agg 900 @ 5.064 (2026-08-04).

| Security | q | dep | V | Weight | Diff. | Q | M | Progress | A | Cost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Equity | 515 | 11 875.35 | 12 617.50 | 56.30% | −13.70 | 1 174 (1 173.91…) | 659 | 43.87% | 51 | 1 249.50 |
| Gold | 60 | 3 445.70 | 3 708.00 | 16.55% | +6.55 | 66 (66.48…) | 6 | 90.91% | 0 | 0.00 |
| Agg | 900 | 4 557.60 | 4 608.00 | 20.56% | +5.56 | 1 204 (1 203.72…) | 304 | 74.75% | 23 | 117.76 |
| Infl | 15 | 1 443.75 | 1 476.00 | 6.59% | +1.59 | 21 (20.87…) | 6 | 71.43% | 0 | 0.00 |

`Dep` = **21 322.40**, `V` = **22 409.50**, `G` = **1 087.10**, **5.10%** (5.0983…%); progress **53.31%** (53.306%); `m` = 13 (December 2026 to December 2027), `R` = **18 677.60**, required per month **1 436.74** (1 436.7384…); `C` = **41 087.10**; the Bond class weighs **27.15%** (27.1492…%), difference **+7.15** (7.1492…); proposed **1 367.26** (Equity 51 × 24.50 = 1 249.50, Agg 23 × 5.12 = 117.76; Gold and Infl miss 6 units each, round(6 / 13) = 0), `I` = 0, margin **32.74**; with the budget alone **39 522.40** (21 322.40 + 1 400.00 × 13).

Then a buy of the Equity units proposed, at 24.50 on 2026-12-04, is recorded and linked (today 2026-12-04, same prices). Equity `q` = 566, `Dep` = **22 571.90**, `V` = **23 659.00**; `C` = **41 087.10** and every `Q` unchanged (`V` and `R` move by the same 1 249.50); Equity `M` = 608, `b` = 51, `A` = round((608 + 51) / 13) = round(50.69…) = **51**, `N` = 0; `I` = **1 249.50**, proposed **117.76** (Agg only), margin **32.74**, required per month **1 340.62** (1 340.6230…), with the budget alone **39 522.40** (22 571.90 + 1 400.00 × 13 − 1 249.50). The same buy recorded but not linked leaves every figure of the first step as it was.

The expected values are in `packages/domain/test/fixtures/plan.json`, computed independently from this section.

**Example T — what Example S does not cover.** Inputs only; the expected values are in `packages/domain/test/fixtures/plan-t.json`, computed independently from this section (Example S's are in `plan.json`). Every price is a close as published (no restatement: X's closes jump at its splits); no latest quotes. Fees in EUR.

*T1 — late plan, splits, linked sell, USD, fractional, retired and removed securities.* Portfolio P1 (EUR). Today 2026-12-10.

| Asset | Type, currency | Closes | Notes |
| --- | --- | --- | --- |
| X | `etf`, EUR | 2026-08-03 50.00; 08-21 25.50; 09-01 26.00; 10-06 25.00; 10-27 28.00; 11-02 14.20; 11-30 15.00; 12-02 15.50; 12-09 16.00 | Splits 2:1 on 2026-08-20 and 2026-10-29. |
| Y | `stock`, USD | 2026-10-06 100.00; 10-30 104.00; 11-30 110.00; 12-09 120.00 (USD) | ECB EUR/USD: 2026-10-06 1.25; 10-30 1.30; 11-30 1.25; 12-09 1.20. |
| Z | `crypto`, EUR | 2026-10-07 60 000.00; 10-30 62 000.00; 11-30 58 000.00; 12-09 65 000.00 | |
| W | `etf`, EUR | 2026-10-06 30.00; 10-30 31.00; 11-30 29.00; 12-09 32.00 | |
| V | `etf`, EUR | 2026-10-01 10.00; 10-30 10.50; 11-30 11.00 | Never traded in P1. |

Movements of P1 (L = linked to the plan):

| Date | Movement | L |
| --- | --- | --- |
| 2026-08-03 | buy 6 X @ 50.00, fees 0 | no |
| 2026-08-20 | split X 2:1 | |
| 2026-09-01 | buy 10 X @ 26.00, fees 1.00 | yes |
| 2026-10-06 | buy 4 X @ 25.00, fees 1.00 | yes |
| 2026-10-06 | buy 3 Y @ 100.00 USD, rate 1.25, fees 2.00 | yes |
| 2026-10-06 | buy 20 W @ 30.00, fees 0 | yes |
| 2026-10-07 | buy 0.01 Z @ 60 000.00, fees 1.00 | yes |
| 2026-10-29 | split X 2:1 | |
| 2026-11-20 | sell 5 W @ 29.50, fees 0 | no |
| 2026-12-02 | buy 6 X @ 15.50, fees 1.00 | yes |
| 2026-12-04 | sell 4 X @ 15.80, fees 1.00 | yes |
| 2026-12-09 | buy 0.002 Z @ 65 000.00, fees 1.00 | no |

Plan, created 2026-10-05: `T` = 3 000.00, `D` = 2026-11-30, `B` = 500.00. Until 2026-11-10: class "Azioni" 60% with X 70% and W 30%; class "Altro" 40% with Y 40%, Z 40% (in fractions) and V 20%; all other securities whole units. On 2026-11-10 the plan is changed (October already recorded): W is removed (it has links, so it is retired) and X gets 100%; V is removed (no links, so removed outright with its record rows); "Altro" is renamed "Diversificati", with Y 50% and Z 50%. Weights, `T`, `D` and `B` unchanged. October is recorded on 2026-11-02 (first read after it ended), November on 2026-12-01.

To compute: on 2026-12-10 every number of "Numbers" and "This month" for each security and class (flags included) and for the plan, with the purchases not linked; month by month for September (before the plan), October (as recorded, with V, and as shown after V's removal), November and December (live), with the class each security is shown under; the series `Dep_t` and `V_t` on 09-01, 09-30, 10-06, 10-07, 10-28, 10-29, 10-31, 11-02, 11-20, 11-30, 12-02, 12-04, 12-09 and 12-10, the gain per month and the projections; the end state. Also on 2026-11-02 (before the change, plan active and not yet late): every number of "Numbers" and "This month" and the two projections. Links: whether each of these unlinkings, all at once, is accepted, and if refused the date at which the units go negative: the buy of X of 2026-09-01 alone; with the one of 2026-10-06; with those of 2026-10-06 and 2026-12-02.

*T2 and T3 — a closed plan and a reached one on the same movement.* Portfolio P2 (EUR). Asset R, `etf`, EUR, whole units; closes 2026-10-02 100.00; 10-30 104.00; 11-02 103.00; 11-03 102.00; 11-30 106.00; 12-04 108.00; 12-09 110.00. Movements: buy 5 R @ 100.00, fees 0, on 2026-10-02; buy 6 R @ 102.00, fees 1.00, on 2026-11-03.

- T3: created 2026-10-01, `T` = 2 000.00, `D` = 2026-10-31, no budget; class "Azioni" 100% with R 100%. The buy of 2026-10-02 is linked to it. Closed on 2026-11-02 (October recorded first, then November at the closing).
- T2: created 2026-11-02 after T3 was closed, `T` = 1 000.00, `D` = 2027-06-30, no budget; class "Azioni" 100% with R 100%. Both buys are linked to it (the first stays linked to T3 as well). November is recorded on 2026-12-01.

To compute, both read on 2026-12-10: every number of "Numbers" (and, for T2, "This month"); month by month (T3: October and November; T2: October before the plan, November, December); the series and the gain per month; projections; the end state of each (reached, late, closed).

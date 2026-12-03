import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useCash } from "../../cashQueries.ts";
import { formatEuro } from "../../format.ts";
import { Icon } from "../../icons.tsx";
import { BigValue } from "../Amounts.tsx";
import { ErrorAlert } from "../ErrorText.tsx";
import { InfoTip } from "../InfoTip.tsx";

/** The share of a part in a two-part bar; a negative part takes no room. */
function share(part: string, other: string): number {
  const a = Math.max(Number(part), 0);
  const b = Math.max(Number(other), 0);
  return a + b === 0 ? 0 : (a / (a + b)) * 100;
}

/**
 * Net worth ("Patrimonio", design.md): investments plus cash, with the two parts. Not shown while
 * the user has no cash account. In Totale it links to Liquidità.
 */
export function NetWorthCard(props: { linked?: boolean }) {
  const { t } = useTranslation();
  const q = useCash();
  const data = q.data;
  if (!data || data.accounts.length === 0) return null;
  const invested = share(data.portfolios, data.cash);
  return (
    <section className="card" aria-label={t("cash.netWorth")}>
      <div className="card-head">
        <h2>
          {t("cash.netWorth")} <InfoTip label={t("cash.netWorth")} text={t("cash.netWorthInfo")} />
        </h2>
        <div className="spacer" />
        {props.linked && (
          <Link
            className="icon-btn"
            to="/liquidita"
            aria-label={t("cash.open")}
            title={t("cash.open")}
          >
            <Icon name="chevron" />
          </Link>
        )}
      </div>
      <ErrorAlert error={q.error} shown />
      <BigValue value={data.netWorth} />
      <div className="split-bar" aria-hidden="true">
        <span style={{ width: `${invested}%`, background: "var(--chart-line)" }} />
        <span style={{ width: `${100 - invested}%`, background: "var(--series-1)" }} />
      </div>
      <div className="summary-row">
        <span className="legend">
          <i style={{ background: "var(--chart-line)" }} />
          {t("cash.investments")}
        </span>
        <span className="num">{formatEuro(data.portfolios)}</span>
      </div>
      <div className="summary-row">
        <span className="legend">
          <i style={{ background: "var(--series-1)" }} />
          {t("cash.title")}
        </span>
        <span className="num">{formatEuro(data.cash)}</span>
      </div>
    </section>
  );
}

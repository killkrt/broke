import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { formatEuro, formatMonthShort } from "../format.ts";
import type { CalendarEvent } from "../queries.ts";

export function EstimateTag() {
  const { t } = useTranslation();
  return <span className="estimate-tag">≈ {t("calendar.estimate")}</span>;
}

/** One expected receipt or maturity; estimates look like estimates (design.md "Estimate"). */
export function CalendarRow(props: {
  event: CalendarEvent;
  portfolioId: number | null;
  /** Maturities can be years away: the badge shows the year too. */
  withYear?: boolean;
}) {
  const { t } = useTranslation();
  const e = props.event;
  const href = `/posizioni/${e.assetId}${props.portfolioId === null ? "" : `?portafoglio=${props.portfolioId}`}`;
  return (
    <div className="list-row">
      <div className="date-badge">
        <b className="num">{Number(e.date.slice(8))}</b>
        <small>
          {formatMonthShort(e.date)}
          {props.withYear && ` ${e.date.slice(0, 4)}`}
        </small>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <Link to={href} className="asset-name cal-name">
          {t(`calendar.kinds.${e.kind}`)} · {e.kind === "dividend" ? (e.ticker ?? e.name) : e.name}
        </Link>
        {e.estimate ? (
          <span title={t("calendar.estimateTip")}>
            <EstimateTag />
          </span>
        ) : (
          <span className="faint" style={{ fontSize: 12 }}>
            {t(e.kind === "redemption" ? "calendar.nominal" : "calendar.net")}
          </span>
        )}
      </div>
      <div className="num" style={{ textAlign: "right" }}>
        {e.estimate && "≈ "}
        {formatEuro(e.net)}
        {e.kind !== "redemption" && (
          <div className="faint" style={{ fontSize: 12 }}>
            {t("calendar.gross", { gross: formatEuro(e.gross) })}
          </div>
        )}
      </div>
    </div>
  );
}

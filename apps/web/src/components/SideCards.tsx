import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { formatEuro } from "../format.ts";
import { Icon } from "../icons.tsx";
import { useAllocation, useCalendar } from "../queries.ts";
import { AllocationView, type Grouping, isGrouping } from "./AllocationView.tsx";
import { CalendarRow } from "./CalendarRow.tsx";
import { ErrorAlert } from "./ErrorText.tsx";
import { usePreference } from "./usePreference.ts";

function CardHead(props: { title: string; to: string; open: string }) {
  return (
    <div className="card-head">
      <h2>{props.title}</h2>
      <div className="spacer" />
      <Link className="icon-btn" to={props.to} aria-label={props.open} title={props.open}>
        <Icon name="chevron" />
      </Link>
    </div>
  );
}

const pageLink = (page: string, portfolioId: number | null) =>
  `/${page}${portfolioId === null ? "" : `?portafoglio=${portfolioId}`}`;

export function AllocationCard({ portfolioId }: { portfolioId: number | null }) {
  const { t } = useTranslation();
  const [by, setBy] = usePreference<Grouping>("broke.allocation", "class", isGrouping);
  const q = useAllocation(portfolioId);
  return (
    <section className="card" aria-label={t("allocation.title")}>
      <CardHead
        title={t("allocation.title")}
        to={pageLink("allocazione", portfolioId)}
        open={t("allocation.open")}
      />
      <ErrorAlert error={q.error} shown={q.data !== undefined} />
      {q.data && (
        <AllocationView data={q.data} by={by} onBy={setBy} portfolioId={portfolioId} compact />
      )}
    </section>
  );
}

const CARD_EVENTS = 4;

/** The next receipts and maturities; the page has the rest. */
export function CalendarCard({ portfolioId }: { portfolioId: number | null }) {
  const { t } = useTranslation();
  const q = useCalendar(portfolioId);
  const next = q.data
    ? [...q.data.receipts, ...q.data.redemptions]
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(0, CARD_EVENTS)
    : [];
  const year = q.data?.years[0];
  return (
    <section className="card" aria-label={t("calendar.next")}>
      <CardHead
        title={t("calendar.next")}
        to={pageLink("calendario", portfolioId)}
        open={t("calendar.open")}
      />
      <ErrorAlert error={q.error} shown={q.data !== undefined} />
      {q.data && next.length === 0 && (
        <p className="muted" style={{ margin: 0 }}>
          {t("calendar.empty")}
        </p>
      )}
      <div className="list">
        {next.map((e) => (
          <CalendarRow
            key={`${e.date}${e.kind}${e.assetId}`}
            event={e}
            portfolioId={portfolioId}
            withYear={e.date.slice(0, 4) !== q.data?.today.slice(0, 4)}
          />
        ))}
      </div>
      {year && (
        <div className="faint" style={{ fontSize: 13, marginTop: 8 }}>
          {t("calendar.receivedYear", { year: year.year })}{" "}
          <span className="num" style={{ color: "var(--text)" }}>
            {formatEuro(year.total)}
          </span>
        </div>
      )}
    </section>
  );
}

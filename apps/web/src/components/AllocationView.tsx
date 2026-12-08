import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { countryName, formatEuro, formatPercent } from "../format.ts";
import type { Allocation } from "../queries.ts";
import { Ring } from "./charts/Ring.tsx";
import { InfoTip } from "./InfoTip.tsx";
import { Segmented } from "./Segmented.tsx";

export const GROUPINGS = ["class", "type", "currency", "security", "area"] as const;
export type Grouping = (typeof GROUPINGS)[number];

export const isGrouping = (v: unknown): v is Grouping =>
  (GROUPINGS as readonly unknown[]).includes(v);

interface Group {
  key: string;
  label: string;
  value: string;
  share: string;
  href?: string;
  countries?: { key: string; value: string; share: string }[];
}

/** The palette has six colours; with more groups the last one stands for all the others. */
const COLORS = 6;
const colorOf = (i: number, count: number) =>
  `var(--series-${count > COLORS ? Math.min(i, COLORS - 1) + 1 : i + 1})`;

export function AllocationView(props: {
  data: Allocation;
  by: Grouping;
  onBy: (by: Grouping) => void;
  portfolioId: number | null;
  /** The card: groups beyond the palette in one row, no countries. */
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const { data, by, compact } = props;
  if (data.bySecurity.length === 0) {
    return <p className="empty muted">{t("allocation.empty")}</p>;
  }

  const groups: Group[] =
    by === "class"
      ? // Unassigned last, whatever its weight: it is what is not known.
        [...data.byClass]
          .sort((a, b) => Number(a.key === "unassigned") - Number(b.key === "unassigned"))
          .map((g) => ({ ...g, label: t(`allocation.classes.${g.key}`) }))
      : by === "type"
        ? data.byType.map((g) => ({ ...g, label: t(`allocation.types.${g.key}`) }))
        : by === "currency"
          ? data.byCurrency.map((g) => ({ ...g, label: g.key }))
          : by === "security"
            ? data.bySecurity.map((g) => ({
                ...g,
                label: compact ? (g.ticker ?? g.name) : g.name,
                href: `/posizioni/${g.assetId}${props.portfolioId === null ? "" : `?portafoglio=${props.portfolioId}`}`,
              }))
            : data.byArea.map((g) => ({ ...g, label: t(`allocation.areas.${g.key}`) }));

  const folded = groups.length > COLORS;
  const rest = groups.slice(COLORS - 1);
  // Only lengths of arcs and the sum of already exact shares for the folded row: display values.
  const restShare = rest.reduce((s, g) => s + Number(g.share), 0);
  const segments = groups
    .slice(0, folded ? COLORS - 1 : COLORS)
    .map((g, i) => ({ key: g.key, share: Number(g.share), color: colorOf(i, groups.length) }));
  if (folded) {
    segments.push({ key: "rest", share: restShare, color: colorOf(COLORS - 1, groups.length) });
  }
  const listed = compact && folded ? groups.slice(0, COLORS - 1) : groups;

  return (
    <>
      <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
        <Segmented
          label={t("allocation.by")}
          options={GROUPINGS}
          value={by}
          text={(g) => t(`allocation.${g}`)}
          onChange={props.onBy}
        />
        {by === "class" && (
          <InfoTip label={t("allocation.class")} text={t("allocation.classHint")} />
        )}
      </div>
      <div className={compact ? undefined : "alloc-full"}>
        <div className="donut-wrap">
          <Ring
            label={t("allocation.chart", { by: t(`allocation.${by}`).toLowerCase() })}
            segments={segments}
            size={compact ? 180 : 240}
          />
          <div className="donut-center">
            <div className="faint" style={{ fontSize: 12 }}>
              {t("allocation.groups", { count: groups.length })}
            </div>
            <div className="num" style={{ fontWeight: 500 }}>
              {formatEuro(data.total)}
            </div>
          </div>
        </div>
        <div className="alloc-list">
          {listed.map((g, i) => (
            <div key={g.key}>
              <div className="alloc-row">
                <i style={{ background: colorOf(i, groups.length) }} />
                <span className="alloc-name" title={g.label}>
                  {g.href ? <Link to={g.href}>{g.label}</Link> : g.label}
                </span>
                <span className="num muted">{formatEuro(g.value)}</span>
                <span className="num alloc-share">{formatPercent(g.share)}</span>
              </div>
              {!compact &&
                g.countries?.map((c) => (
                  <div key={c.key} className="alloc-row alloc-sub">
                    <i />
                    <span className="alloc-name">{countryName(c.key)}</span>
                    <span className="num">{formatEuro(c.value)}</span>
                    <span className="num alloc-share">{formatPercent(c.share)}</span>
                  </div>
                ))}
            </div>
          ))}
          {compact && folded && (
            <div className="alloc-row">
              <i style={{ background: colorOf(COLORS - 1, groups.length) }} />
              <span className="alloc-name">{t("allocation.rest", { count: rest.length })}</span>
              <span />
              <span className="num alloc-share">{formatPercent(restShare.toFixed(6))}</span>
            </div>
          )}
        </div>
      </div>
      {!compact && (by === "area" || by === "currency") && (
        <p className="faint" style={{ fontSize: 13, marginBottom: 0 }}>
          {t(by === "area" ? "allocation.areaHint" : "allocation.currencyHint")}
        </p>
      )}
    </>
  );
}

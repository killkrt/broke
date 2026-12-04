import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDateShort, todayRome } from "../format.ts";
import { Icon } from "../icons.tsx";
import { STATS_HORIZONS, type StatsHorizon } from "../queries.ts";
import { CustomRange } from "./PerformanceCard.tsx";
import { Segmented } from "./Segmented.tsx";

/**
 * The horizons of a chart that has no day or week (1M, YTD, 1A, Max) with the custom range, and
 * the period actually shown beside them.
 */
export function HorizonPicker(props: {
  value: StatsHorizon;
  onChange: (horizon: StatsHorizon) => void;
  /** First and last date on screen. */
  shown: { from: string; to: string } | null;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const [picking, setPicking] = useState(false);
  const { value, shown } = props;
  return (
    <>
      <div className="filters">
        <Segmented
          label={t("charts.horizon")}
          options={STATS_HORIZONS}
          value={value.kind === "custom" ? ("" as (typeof STATS_HORIZONS)[number]) : value.kind}
          text={(h) => t(`charts.h.${h}`)}
          onChange={(kind) => {
            setPicking(false);
            props.onChange({ kind });
          }}
        >
          <button
            type="button"
            className="calendar-btn"
            aria-pressed={value.kind === "custom"}
            aria-expanded={picking}
            aria-label={t("charts.custom")}
            title={t("charts.custom")}
            onClick={() => setPicking(!picking)}
          >
            <Icon name="calendar" />
          </button>
        </Segmented>
        {shown && (
          <span className="faint chart-note">
            {t("charts.period", {
              from: formatDateShort(shown.from),
              to: formatDateShort(shown.to),
            })}
          </span>
        )}
        {props.children}
      </div>
      {picking && (
        <CustomRange
          initial={
            value.kind === "custom"
              ? { from: value.from, to: value.to }
              : { from: shown?.from ?? "", to: shown?.to ?? todayRome() }
          }
          onApply={(from, to) => {
            setPicking(false);
            props.onChange({ kind: "custom", from, to });
          }}
        />
      )}
    </>
  );
}

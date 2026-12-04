import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { formatEuro, formatPercent, formatSignedEuro, formatSignedPercent } from "../format.ts";
import { HORIZONS, usePositionsMap } from "../queries.ts";
import { MAP_FULL, tintStrength, treemap } from "./charts/treemap.ts";
import { ErrorAlert } from "./ErrorText.tsx";
import { Segmented } from "./Segmented.tsx";
import { usePreference } from "./usePreference.ts";

type MapHorizon = (typeof HORIZONS)[number];
const isMapHorizon = (v: unknown): v is MapHorizon => HORIZONS.includes(v as MapHorizon);

/** Room between tiles, taken from each. */
const GAP = 2;

/**
 * The positions map (design.md "Charts"): one tile per security, as large as its weight, tinted
 * by its return over the map's own horizon. Pointing at a tile, or pressing it, shows its figures
 * under the map; a click (a second press on touch) opens the position.
 */
export function PositionsMap(props: { portfolioId: number | null }) {
  const { t } = useTranslation();
  const [horizon, setHorizon] = usePreference<MapHorizon>(
    "broke.positions.mapHorizon",
    "1d",
    isMapHorizon,
  );
  const q = usePositionsMap(props.portfolioId, horizon);
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() =>
      setSize({ width: el.clientWidth, height: el.clientHeight }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const cells = q.data?.cells ?? [];
  const rects = treemap(
    cells.map((c) => Number(c.weight)),
    size.width,
    size.height,
  );
  const full = MAP_FULL[horizon] ?? 0.25;
  const shown = cells.find((c) => c.assetId === active) ?? null;
  const scope = props.portfolioId === null ? "" : `?portafoglio=${props.portfolioId}`;

  return (
    <div className={q.isPlaceholderData ? "chart-loading" : undefined}>
      <div className="filters">
        <Segmented
          label={t("charts.horizon")}
          options={HORIZONS}
          value={horizon}
          text={(h) => t(`charts.h.${h}`)}
          onChange={setHorizon}
        />
      </div>
      <ErrorAlert error={q.error} shown={q.data !== undefined} />
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would need a legend; the group is labelled. */}
      <div
        ref={ref}
        className="posmap"
        role="group"
        aria-label={t("overview.mapLabel")}
        onPointerLeave={(e) => e.pointerType !== "touch" && setActive(null)}
      >
        {size.width > 0 &&
          cells.map((c, i) => {
            const r = rects[i];
            if (!r || r.width < 1 || r.height < 1) return null;
            const width = Math.max(1, r.width - GAP);
            const height = Math.max(1, r.height - GAP);
            const value = Number(c.return);
            const strength = tintStrength(value, full);
            const colour = value > 0 ? "var(--gain)" : "var(--loss)";
            const label = c.ticker ?? c.name;
            const roomy = width >= 64 && height >= 40;
            const some = width >= 40 && height >= 20;
            return (
              <Link
                key={c.assetId}
                to={`/posizioni/${c.assetId}${scope}`}
                className={`posmap-tile ${active === c.assetId ? "is-active" : ""}`}
                aria-label={t("overview.mapTile", {
                  name: c.name,
                  weight: formatPercent(c.weight),
                  return: formatSignedPercent(c.return),
                })}
                style={{
                  left: r.x,
                  top: r.y,
                  width,
                  height,
                  background:
                    strength === 0
                      ? undefined
                      : `color-mix(in srgb, ${colour} ${Math.round(8 + strength * 42)}%, var(--surface-2))`,
                }}
                onPointerEnter={(e) => e.pointerType !== "touch" && setActive(c.assetId)}
                onFocus={() => setActive(c.assetId)}
                onClick={(e) => {
                  // On touch the first press shows the figures, the second opens the position.
                  const touch = (e.nativeEvent as PointerEvent).pointerType === "touch";
                  if (touch && active !== c.assetId) {
                    e.preventDefault();
                    setActive(c.assetId);
                  }
                }}
              >
                {some && <span className="posmap-name">{label}</span>}
                {roomy && (
                  <span className="posmap-return num">{formatSignedPercent(c.return)}</span>
                )}
              </Link>
            );
          })}
      </div>
      <p className="posmap-detail" aria-live="polite">
        {shown ? (
          <>
            <b>{shown.name}</b>
            <span className="num muted">
              {t("overview.mapDetail", {
                value: formatEuro(shown.value),
                weight: formatPercent(shown.weight),
                return: formatSignedPercent(shown.return),
                contribution: formatSignedEuro(shown.contribution),
              })}
            </span>
          </>
        ) : (
          <span className="faint">{t("overview.mapHint")}</span>
        )}
      </p>
    </div>
  );
}

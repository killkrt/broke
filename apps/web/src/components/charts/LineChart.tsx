import { useId } from "react";
import { ChartFrame, Grid, type Tip } from "./ChartFrame.tsx";
import { type Box, niceTicks, paddedRange, runs, spread } from "./scale.ts";

export interface LinePoint {
  readonly y: number;
  readonly dashed?: boolean;
  readonly axis: string;
  readonly tip: Tip;
}

export interface LineMarker {
  /** The point it belongs to. */
  readonly index: number;
  readonly y: number;
  /** A filled dot or a ring. */
  readonly ring?: boolean;
}

/** A line over evenly spaced points, with a dotted baseline (design.md "Charts"). */
export function LineChart(props: {
  label: string;
  points: readonly LinePoint[];
  base: number | null;
  /** A second line to compare with, one value per point; null where it has none. */
  compare?: readonly (number | null)[] | null;
  /** The second line is a balance (net deposits): solid steps in `series-1`, not a dashed benchmark. */
  compareSteps?: boolean;
  formatTick: (value: number, step: number) => string;
  /** A value that holds until the next point (a balance): drawn as steps, without the gain fill. */
  stepped?: boolean;
  /** No gain fill under the line: it is not a value of the user's (a price). */
  plain?: boolean;
  /** Events drawn on the chart at their own height (trades on a price). */
  markers?: readonly LineMarker[];
}) {
  const id = useId();
  const { points, base } = props;
  const compare = props.compare ?? null;
  const stepped = props.stepped ?? false;
  const stroke = stepped ? "var(--series-1)" : "var(--chart-line)";
  const n = points.length;
  const xOf = (i: number, box: Box) =>
    n <= 1 ? box.width - box.right : box.left + (i / (n - 1)) * (box.width - box.left - box.right);
  const indexAt = (x: number, box: Box) =>
    Math.round(((x - box.left) / (box.width - box.left - box.right)) * (n - 1));

  return (
    <ChartFrame
      label={props.label}
      count={n}
      xOf={xOf}
      indexAt={indexAt}
      tip={(i) => (points[i] as LinePoint).tip}
    >
      {(box, active) => {
        const [min, max] = paddedRange([
          ...points.map((p) => p.y),
          ...(base === null ? [] : [base]),
          ...(compare ?? []).filter((v) => v !== null),
          ...(props.markers ?? []).map((m) => m.y),
        ]);
        const bottom = box.height - box.bottom;
        const y = (v: number) => box.top + (1 - (v - min) / (max - min)) * (bottom - box.top);
        const path = (from: number, to: number) => {
          let d = "";
          for (let i = from; i <= to; i++) {
            const p = points[i] as LinePoint;
            const x = xOf(i, box).toFixed(1);
            if (stepped && i > from) d += `L${x},${y((points[i - 1] as LinePoint).y).toFixed(1)}`;
            d += `${i === from ? "M" : "L"}${x},${y(p.y).toFixed(1)}`;
          }
          return d;
        };
        let comparePath = "";
        let gap = true;
        for (const [i, v] of (compare ?? []).entries()) {
          if (v === null || i >= n) {
            // The line stops where it has no value and starts again after.
            gap = true;
            continue;
          }
          const x = xOf(i, box).toFixed(1);
          const before = compare?.[i - 1];
          if (props.compareSteps && !gap && before != null) {
            comparePath += `L${x},${y(before).toFixed(1)}`;
          }
          comparePath += `${gap ? "M" : "L"}${x},${y(v).toFixed(1)}`;
          gap = false;
        }
        const ticks = niceTicks(min, max);
        const labels = spread(n, box.width < 480 ? 3 : 5);
        const shown = points[active ?? n - 1];
        const shownX = xOf(active ?? n - 1, box);
        return (
          <>
            <defs>
              <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="var(--chart-fill-top)" />
                <stop offset="1" stopColor="var(--chart-fill-top)" stopOpacity="0" />
              </linearGradient>
            </defs>
            <Grid
              box={box}
              ticks={ticks.values}
              y={y}
              format={(v) => props.formatTick(v, ticks.step)}
            />
            {base !== null && (
              <line
                x1={box.left}
                x2={box.width - box.right}
                y1={y(base)}
                y2={y(base)}
                stroke="var(--text-3)"
                strokeDasharray="2 4"
              />
            )}
            {n > 1 && !stepped && !props.plain && (
              <path
                d={`${path(0, n - 1)}L${xOf(n - 1, box)},${bottom}L${box.left},${bottom}Z`}
                fill={`url(#${id})`}
              />
            )}
            {runs(points.map((p) => p.dashed === true)).map((r) => (
              <path
                key={r.from}
                className={r.flag ? "line-stale" : undefined}
                d={path(r.from, r.to)}
                fill="none"
                stroke={stroke}
                strokeWidth="2"
                strokeLinejoin="round"
                strokeDasharray={r.flag ? "5 4" : undefined}
              />
            ))}
            {comparePath !== "" && (
              <path
                className="line-compare"
                d={comparePath}
                fill="none"
                stroke={props.compareSteps ? "var(--series-1)" : "var(--bench)"}
                strokeWidth={props.compareSteps ? "2" : "1.6"}
                strokeLinejoin="round"
                strokeDasharray={props.compareSteps ? undefined : "5 4"}
              />
            )}
            {(props.markers ?? []).map((m) => (
              <circle
                key={`${m.index}-${m.y}-${m.ring ? "r" : "f"}`}
                className="line-marker"
                cx={xOf(m.index, box)}
                cy={y(m.y)}
                r="4"
                fill={m.ring ? "var(--surface)" : "var(--series-1)"}
                stroke={m.ring ? "var(--text)" : "var(--surface)"}
                strokeWidth={m.ring ? "2" : "1.5"}
              />
            ))}
            {labels.map((i) => (
              <text
                key={i}
                x={xOf(i, box)}
                y={box.height - 6}
                fontSize="11"
                fill="var(--text-3)"
                textAnchor={i === 0 && n > 1 ? "start" : i === n - 1 ? "end" : "middle"}
              >
                {(points[i] as LinePoint).axis}
              </text>
            ))}
            {active !== null && (
              <line x1={shownX} x2={shownX} y1={box.top} y2={bottom} stroke="var(--text-3)" />
            )}
            {shown && (
              <circle
                cx={shownX}
                cy={y(shown.y)}
                r="4.5"
                fill={stroke}
                stroke="var(--surface)"
                strokeWidth="2"
              />
            )}
          </>
        );
      }}
    </ChartFrame>
  );
}

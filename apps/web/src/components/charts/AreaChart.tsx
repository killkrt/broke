import { ChartFrame, Grid, type Tip } from "./ChartFrame.tsx";
import { type Box, niceTicks, paddedRange, spread } from "./scale.ts";

export interface AreaPoint {
  /** The lower layer, from zero. */
  readonly lower: number;
  /** The top edge: lower layer plus the upper one. */
  readonly total: number;
  readonly axis: string;
  readonly tip: Tip;
}

/**
 * Two stacked areas over evenly spaced points (design.md "Net worth over time"): the lower layer
 * from zero, the upper one on top of it, so the top edge is their sum.
 */
export function AreaChart(props: {
  label: string;
  points: readonly AreaPoint[];
  /** Lower and upper layer. */
  colors: readonly [string, string];
  formatTick: (value: number, step: number) => string;
}) {
  const { points } = props;
  const [lowerColor, upperColor] = props.colors;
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
      tip={(i) => (points[i] as AreaPoint).tip}
    >
      {(box, active) => {
        // Areas are amounts: they are read from zero.
        const [, top] = paddedRange([0, ...points.flatMap((p) => [p.lower, p.total])]);
        const low = Math.min(0, ...points.flatMap((p) => [p.lower, p.total]));
        const min = low < 0 ? low * 1.08 : 0;
        const max = top;
        const bottom = box.height - box.bottom;
        const y = (v: number) => box.top + (1 - (v - min) / (max - min)) * (bottom - box.top);
        const line = (pick: (p: AreaPoint) => number, reverse = false) => {
          const order = points.map((_, i) => i);
          if (reverse) order.reverse();
          return order
            .map((i) => `${xOf(i, box).toFixed(1)},${y(pick(points[i] as AreaPoint)).toFixed(1)}`)
            .join("L");
        };
        const first = xOf(0, box).toFixed(1);
        const last = xOf(n - 1, box).toFixed(1);
        const zero = y(0).toFixed(1);
        const ticks = niceTicks(min, max);
        const labels = spread(n, box.width < 480 ? 3 : 5);
        const shown = points[active ?? n - 1];
        const shownX = xOf(active ?? n - 1, box);
        return (
          <>
            <Grid
              box={box}
              ticks={ticks.values}
              y={y}
              format={(v) => props.formatTick(v, ticks.step)}
            />
            {n > 1 && (
              <>
                <path
                  d={`M${first},${zero}L${line((p) => p.lower)}L${last},${zero}Z`}
                  fill={lowerColor}
                  fillOpacity="0.28"
                />
                <path
                  d={`M${line((p) => p.total)}L${line((p) => p.lower, true)}Z`}
                  fill={upperColor}
                  fillOpacity="0.36"
                />
                <path
                  d={`M${line((p) => p.lower)}`}
                  fill="none"
                  stroke={lowerColor}
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
                <path
                  d={`M${line((p) => p.total)}`}
                  fill="none"
                  stroke={upperColor}
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
              </>
            )}
            {labels.map((i) => (
              <text
                key={i}
                x={xOf(i, box)}
                y={box.height - 6}
                fontSize="11"
                fill="var(--text-3)"
                textAnchor={i === 0 && n > 1 ? "start" : i === n - 1 ? "end" : "middle"}
              >
                {(points[i] as AreaPoint).axis}
              </text>
            ))}
            {active !== null && (
              <line x1={shownX} x2={shownX} y1={box.top} y2={bottom} stroke="var(--text-3)" />
            )}
            {shown && (
              <>
                <circle
                  cx={shownX}
                  cy={y(shown.lower)}
                  r="3.5"
                  fill={lowerColor}
                  stroke="var(--surface)"
                  strokeWidth="2"
                />
                <circle
                  cx={shownX}
                  cy={y(shown.total)}
                  r="4.5"
                  fill={upperColor}
                  stroke="var(--surface)"
                  strokeWidth="2"
                />
              </>
            )}
          </>
        );
      }}
    </ChartFrame>
  );
}

import { ChartFrame, Grid, type Tip } from "./ChartFrame.tsx";
import { type Box, niceTicks, spread } from "./scale.ts";

export interface Bar {
  readonly key: string;
  readonly y: number;
  readonly axis: string;
  readonly tip: Tip;
  /** Instead of gain or loss by sign. */
  readonly color?: string;
}

/** Bars around zero, in gain and loss colours (the sign is also above or below the line). */
export function BarChart(props: {
  label: string;
  bars: readonly Bar[];
  formatTick: (value: number, step: number) => string;
}) {
  const { bars } = props;
  const n = bars.length;
  const slot = (box: Box) => (box.width - box.left - box.right) / Math.max(1, n);
  const xOf = (i: number, box: Box) => box.left + (i + 0.5) * slot(box);

  return (
    <ChartFrame
      label={props.label}
      count={n}
      xOf={xOf}
      indexAt={(x, box) => Math.floor((x - box.left) / slot(box))}
      tip={(i) => (bars[i] as Bar).tip}
    >
      {(box, active) => {
        const values = bars.map((b) => b.y);
        const top = Math.max(0, ...values) * 1.1;
        const low = Math.min(0, ...values) * 1.1;
        const [min, max] = top === low ? [-1, 1] : [low, top];
        const bottom = box.height - box.bottom;
        const y = (v: number) => box.top + (1 - (v - min) / (max - min)) * (bottom - box.top);
        const ticks = niceTicks(min, max);
        const step = slot(box);
        const width = Math.max(1, Math.min(step * 0.64, step - 2, 48));
        return (
          <>
            <Grid
              box={box}
              ticks={ticks.values}
              y={y}
              format={(v) => props.formatTick(v, ticks.step)}
            />
            {active !== null && (
              <rect
                x={box.left + active * step}
                y={box.top}
                width={step}
                height={bottom - box.top}
                rx="4"
                fill="var(--surface-2)"
              />
            )}
            {bars.map((b, i) => {
              const height = Math.abs(y(b.y) - y(0));
              return (
                <rect
                  key={b.key}
                  className="bar"
                  x={xOf(i, box) - width / 2}
                  width={width}
                  y={b.y >= 0 ? y(0) - height : y(0)}
                  height={b.y === 0 ? 0 : Math.max(1, height)}
                  rx={Math.min(3, width / 2)}
                  fill={b.color ?? (b.y >= 0 ? "var(--gain)" : "var(--loss)")}
                />
              );
            })}
            <line
              x1={box.left}
              x2={box.width - box.right}
              y1={y(0)}
              y2={y(0)}
              stroke="var(--text-3)"
            />
            {spread(n, box.width < 480 ? 3 : 6).map((i) => (
              <text
                key={i}
                x={xOf(i, box)}
                y={box.height - 6}
                fontSize="11"
                fill="var(--text-3)"
                textAnchor="middle"
              >
                {(bars[i] as Bar).axis}
              </text>
            ))}
          </>
        );
      }}
    </ChartFrame>
  );
}

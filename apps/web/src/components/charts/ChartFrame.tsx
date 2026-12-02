import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { type Box, boxFor } from "./scale.ts";

export interface Tip {
  readonly title: string;
  readonly lines: readonly string[];
}

/**
 * Sizing, crosshair and tooltip shared by every chart. Pointing (or pressing and dragging on
 * touch, or the arrow keys) selects the nearest item; `tip` describes it.
 */
export function ChartFrame(props: {
  label: string;
  count: number;
  /** Nearest item for a horizontal position in the plot. */
  indexAt: (x: number, box: Box) => number;
  xOf: (index: number, box: Box) => number;
  tip: (index: number) => Tip;
  children: (box: Box, active: number | null) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [selected, setSelected] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() =>
      setSize({ width: el.clientWidth, height: el.clientHeight }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const box = boxFor(size.width, size.height);
  const last = props.count - 1;
  const active = selected === null || last < 0 ? null : Math.min(selected, last);
  const clamp = (i: number) => Math.max(0, Math.min(last, i));

  const onPointer = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setSelected(clamp(props.indexAt(e.clientX - rect.left, box)));
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const from = active ?? last;
    const to = {
      ArrowLeft: from - 1,
      ArrowRight: from + 1,
      Home: 0,
      End: last,
    }[e.key];
    if (e.key === "Escape") setSelected(null);
    if (to === undefined) return;
    e.preventDefault();
    setSelected(clamp(to));
  };

  const tip = active === null ? null : props.tip(active);
  // Near the edges the tooltip stays inside the card.
  const x = active === null ? 0 : props.xOf(active, box);
  const shift = x < box.width * 0.2 ? "0%" : x > box.width * 0.75 ? "-100%" : "-50%";

  return (
    <div
      ref={ref}
      className="chart-wrap"
      role="slider"
      tabIndex={0}
      aria-label={props.label}
      aria-valuemin={0}
      aria-valuemax={Math.max(0, last)}
      aria-valuenow={active ?? Math.max(0, last)}
      aria-valuetext={last < 0 ? props.label : tipText(tip ?? props.tip(last))}
      onPointerMove={onPointer}
      onPointerDown={onPointer}
      onPointerLeave={() => setSelected(null)}
      onPointerCancel={() => setSelected(null)}
      onKeyDown={onKey}
      onBlur={() => setSelected(null)}
    >
      {size.width > 0 && (
        <svg viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true">
          {props.children(box, active)}
        </svg>
      )}
      {tip && (
        <div
          className="chart-tip num"
          style={{ left: x, opacity: 1, transform: `translateX(${shift})` }}
        >
          <b>{tip.title}</b>
          {tip.lines.map((line) => (
            <div key={line} className="faint">
              {line}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const tipText = (tip: Tip) => [tip.title, ...tip.lines].join(", ");

/** Horizontal grid lines with their labels on the right. */
export function Grid(props: {
  box: Box;
  ticks: readonly number[];
  y: (v: number) => number;
  format: (v: number) => string;
}) {
  const { box } = props;
  return props.ticks.map((t) => (
    <g key={t}>
      <line
        x1={box.left}
        x2={box.width - box.right}
        y1={props.y(t)}
        y2={props.y(t)}
        stroke="var(--chart-grid)"
      />
      <text
        className="num"
        x={box.width - box.right + 10}
        y={props.y(t) + 4}
        fontSize="11"
        fill="var(--text-3)"
      >
        {props.format(t)}
      </text>
    </g>
  ));
}

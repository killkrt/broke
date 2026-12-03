import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";

/**
 * Reordering by the grip handle, as for portfolios (design.md "Portfolio order"): drag with mouse
 * or finger, arrows up and down from the keyboard. The rows are the children of `listRef`; the
 * order lives with the caller, which is told the move (`onMove`).
 */

export interface GripHandle {
  onPointerDown: (e: PointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (e: PointerEvent<HTMLButtonElement>) => void;
  onPointerUp: (e: PointerEvent<HTMLButtonElement>) => void;
  onPointerCancel: () => void;
  onLostPointerCapture: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void;
  ref: (el: HTMLButtonElement | null) => void;
}

interface Drag {
  key: string;
  order: string;
  from: number;
  pointerId: number;
  startY: number;
  dy: number;
  tops: number[];
  heights: number[];
}

function dropIndex(d: Drag): number {
  const top = (d.tops[d.from] ?? 0) + d.dy;
  const bottom = top + (d.heights[d.from] ?? 0);
  const middle = (i: number) => (d.tops[i] ?? 0) + (d.heights[i] ?? 0) / 2;
  for (let i = 0; i < d.from; i++) if (top < middle(i)) return i;
  for (let i = d.tops.length - 1; i > d.from; i--) if (bottom > middle(i)) return i;
  return d.from;
}

function shift(d: Drag, index: number, to: number): number {
  if (index === d.from) return d.dy;
  const gap = d.tops.length > 1 ? (d.tops[1] ?? 0) - (d.tops[0] ?? 0) - (d.heights[0] ?? 0) : 0;
  const room = (d.heights[d.from] ?? 0) + gap;
  if (d.from < to && index > d.from && index <= to) return -room;
  if (d.from > to && index >= to && index < d.from) return room;
  return 0;
}

export function useGripReorder(
  keys: readonly string[],
  onMove: (from: number, to: number) => void,
) {
  const listRef = useRef<HTMLDivElement>(null);
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const [drag, setDrag] = useState<Drag | null>(null);
  const [refocus, setRefocus] = useState<string | null>(null);
  const order = keys.join(",");

  // A drag ends if the list changes under it.
  useEffect(() => {
    setDrag((d) => (d && d.order !== order ? null : d));
  }, [order]);

  // A row moved with the keyboard keeps the focus on its handle.
  useEffect(() => {
    if (refocus === null) return;
    handles.current.get(refocus)?.focus();
    setRefocus(null);
  }, [refocus]);

  const handleFor = (key: string, index: number): GripHandle => ({
    ref: (el) => {
      if (el) handles.current.set(key, el);
      else handles.current.delete(key);
    },
    onPointerDown: (e) => {
      if (drag || e.button !== 0 || !listRef.current) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const rows = Array.from(listRef.current.children, (el) => el.getBoundingClientRect());
      setDrag({
        key,
        order,
        from: index,
        pointerId: e.pointerId,
        startY: e.clientY,
        dy: 0,
        tops: rows.map((r) => r.top),
        heights: rows.map((r) => r.height),
      });
    },
    onPointerMove: (e) => {
      if (drag?.pointerId !== e.pointerId) return;
      const first = drag.tops[0] ?? 0;
      const last = (drag.tops.at(-1) ?? 0) + (drag.heights.at(-1) ?? 0);
      const top = (drag.tops[drag.from] ?? 0) + (e.clientY - drag.startY);
      const height = drag.heights[drag.from] ?? 0;
      const clamped = Math.min(Math.max(top, first), last - height);
      setDrag({ ...drag, dy: clamped - (drag.tops[drag.from] ?? 0) });
    },
    onPointerUp: (e) => {
      if (drag?.pointerId !== e.pointerId) return;
      setDrag(null);
      const to = dropIndex(drag);
      if (drag.order === order && to !== drag.from) onMove(drag.from, to);
    },
    onPointerCancel: () => setDrag(null),
    onLostPointerCapture: () => setDrag(null),
    onKeyDown: (e) => {
      const to = e.key === "ArrowUp" ? index - 1 : e.key === "ArrowDown" ? index + 1 : null;
      if (to === null) return;
      e.preventDefault();
      if (to < 0 || to >= keys.length) return;
      onMove(index, to);
      setRefocus(key);
    },
  });

  const to = drag ? dropIndex(drag) : 0;
  const styleFor = (index: number): CSSProperties | undefined =>
    drag ? { transform: `translateY(${shift(drag, index, to)}px)` } : undefined;

  return { listRef, dragging: drag?.key ?? null, handleFor, styleFor };
}

import {
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { Editing } from "../components/Editing.tsx";
import { ErrorAlert } from "../components/ErrorText.tsx";
import { Icon } from "../icons.tsx";
import {
  type Portfolio,
  useCreatePortfolio,
  useDeletePortfolio,
  usePortfolios,
  useRenamePortfolio,
  useReorderPortfolios,
} from "../queries.ts";
import { TopBar } from "../Shell.tsx";

/** What the handle of a row needs: drag with mouse or finger, arrows from the keyboard. */
interface Handle {
  onPointerDown: (e: PointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (e: PointerEvent<HTMLButtonElement>) => void;
  onPointerUp: (e: PointerEvent<HTMLButtonElement>) => void;
  onPointerCancel: () => void;
  onLostPointerCapture: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void;
  ref: (el: HTMLButtonElement | null) => void;
}

/** A row being dragged: where the rows were when it started and how far the pointer went. */
interface Drag {
  id: number;
  /** The order when it started: if the list changes meanwhile, the drag is dropped. */
  order: number[];
  from: number;
  pointerId: number;
  startY: number;
  dy: number;
  tops: number[];
  heights: number[];
}

/**
 * The place the dragged row would take if dropped now: moving up, it passes a row once its top
 * edge is above that row's middle; moving down, once its bottom edge is below it.
 */
function dropIndex(d: Drag): number {
  const top = (d.tops[d.from] ?? 0) + d.dy;
  const bottom = top + (d.heights[d.from] ?? 0);
  const middle = (i: number) => (d.tops[i] ?? 0) + (d.heights[i] ?? 0) / 2;
  for (let i = 0; i < d.from; i++) if (top < middle(i)) return i;
  for (let i = d.tops.length - 1; i > d.from; i--) if (bottom > middle(i)) return i;
  return d.from;
}

/** How far a row moves while another is dragged: the others make room where it would land. */
function shift(d: Drag, index: number, to: number): number {
  if (index === d.from) return d.dy;
  const gap = d.tops.length > 1 ? (d.tops[1] ?? 0) - (d.tops[0] ?? 0) - (d.heights[0] ?? 0) : 0;
  const room = (d.heights[d.from] ?? 0) + gap;
  if (d.from < to && index > d.from && index <= to) return -room;
  if (d.from > to && index >= to && index < d.from) return room;
  return 0;
}

function moved(ids: number[], from: number, to: number): number[] {
  const next = [...ids];
  const [id] = next.splice(from, 1);
  if (id !== undefined) next.splice(to, 0, id);
  return next;
}

function PortfolioRow({
  portfolio,
  handle,
  style,
  dragging,
}: {
  portfolio: Portfolio;
  handle: Handle;
  style: CSSProperties | undefined;
  dragging: boolean;
}) {
  const { t } = useTranslation();
  const rename = useRenamePortfolio();
  const remove = useDeletePortfolio();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(portfolio.name);
  const [confirming, setConfirming] = useState(false);

  const save = (e: FormEvent) => {
    e.preventDefault();
    rename.mutate({ id: portfolio.id, name }, { onSuccess: () => setEditing(false) });
  };

  return (
    <div
      className={dragging ? "list-row portfolio-row dragging" : "list-row portfolio-row"}
      style={{ flexWrap: "wrap", ...style }}
    >
      <button
        type="button"
        className="drag-handle"
        aria-label={t("portfolios.move", { name: portfolio.name })}
        title={t("portfolios.move", { name: portfolio.name })}
        {...handle}
      >
        <Icon name="grip" />
      </button>
      {editing ? (
        <form className="row" style={{ flex: 1 }} onSubmit={save}>
          <label className="visually-hidden" htmlFor={`pf-${portfolio.id}`}>
            {t("portfolios.name")}
          </label>
          <input
            id={`pf-${portfolio.id}`}
            className="input-field"
            style={{ flex: 1, minWidth: 160 }}
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            // biome-ignore lint/a11y/noAutofocus: the field appears because the user asked to rename
            autoFocus
            required
          />
          <button type="submit" className="btn btn-primary" disabled={rename.isPending}>
            {t("common.save")}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setEditing(false);
              setName(portfolio.name);
              rename.reset();
            }}
          >
            {t("common.cancel")}
          </button>
        </form>
      ) : (
        <>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Link
              to={`/portafogli/${portfolio.id}`}
              className="asset-name"
              style={{ textDecoration: "none" }}
            >
              {portfolio.name}
            </Link>
            <div className="muted" style={{ fontSize: "var(--fs-small)" }}>
              {t("portfolios.movementCount", { count: portfolio.movementCount })}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            aria-label={t("portfolios.rename")}
            onClick={() => setEditing(true)}
          >
            <Icon name="edit" />
            <span className="btn-label">{t("portfolios.rename")}</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            aria-label={t("common.delete")}
            onClick={() => setConfirming(true)}
          >
            <Icon name="trash" />
            <span className="btn-label">{t("common.delete")}</span>
          </button>
        </>
      )}
      <div style={{ flexBasis: "100%" }}>
        <ErrorAlert error={rename.error} />
      </div>
      <ConfirmDialog
        open={confirming}
        title={t("portfolios.deleteTitle", { name: portfolio.name })}
        confirmLabel={t("common.delete")}
        danger
        // A portfolio with movements cannot be deleted: say so before, not after confirming.
        busy={remove.isPending || portfolio.movementCount > 0}
        onCancel={() => {
          setConfirming(false);
          remove.reset();
        }}
        onConfirm={() => remove.mutate(portfolio.id, { onSuccess: () => setConfirming(false) })}
      >
        {remove.error ? (
          <ErrorAlert error={remove.error} />
        ) : portfolio.movementCount > 0 ? (
          <div className="alert" role="alert">
            {t("errors.portfolio_has_movements", { count: portfolio.movementCount })}
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            {t("portfolios.deleteBody")}
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}

export function PortfoliosPage() {
  const { t } = useTranslation();
  const portfolios = usePortfolios();
  const create = useCreatePortfolio();
  const reorder = useReorderPortfolios();
  const [name, setName] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);
  const [announce, setAnnounce] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const handles = useRef(new Map<number, HTMLButtonElement>());
  const [refocus, setRefocus] = useState<number | null>(null);
  // The order just chosen, shown until the list from the server catches up, so a dropped row
  // never flashes back to its old place and the next move starts from what is on screen.
  const [pending, setPending] = useState<number[] | null>(null);
  const data = portfolios.data ?? [];
  const byId = new Map(data.map((p) => [p.id, p]));
  const usable = pending?.length === data.length && pending.every((id) => byId.has(id));
  const list = usable ? pending.flatMap((id) => byId.get(id) ?? []) : data;
  const ids = list.map((p) => p.id);
  const same = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

  // A drag ends if the list changes under it (a portfolio added elsewhere, an order refused).
  const listKey = ids.join(",");
  useEffect(() => {
    setDrag((d) => (d && d.order.join(",") !== listKey ? null : d));
  }, [listKey]);

  // A row moved with the keyboard keeps the focus on its handle once the list is reordered.
  useEffect(() => {
    if (refocus === null) return;
    handles.current.get(refocus)?.focus();
    setRefocus(null);
  }, [refocus]);

  const save = (next: number[], id: number) => {
    if (same(next, ids)) return;
    setPending(next);
    reorder.mutate(next, {
      onError: () => setPending(null),
      onSuccess: () => setPending((p) => (p === next ? null : p)),
    });
    const p = list.find((x) => x.id === id);
    if (p) {
      setAnnounce(
        t("portfolios.moved", {
          name: p.name,
          position: next.indexOf(id) + 1,
          count: next.length,
        }),
      );
    }
  };

  const handleFor = (p: Portfolio, index: number): Handle => ({
    ref: (el) => {
      if (el) handles.current.set(p.id, el);
      else handles.current.delete(p.id);
    },
    onPointerDown: (e) => {
      if (drag || e.button !== 0 || !listRef.current) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const rows = Array.from(listRef.current.children, (el) => el.getBoundingClientRect());
      setDrag({
        id: p.id,
        order: ids,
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
      // Kept within the list, so a row cannot be dragged out of sight.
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
      if (same(drag.order, ids)) save(moved(ids, drag.from, dropIndex(drag)), drag.id);
    },
    onPointerCancel: () => setDrag(null),
    onLostPointerCapture: () => setDrag(null),
    onKeyDown: (e) => {
      const to = e.key === "ArrowUp" ? index - 1 : e.key === "ArrowDown" ? index + 1 : null;
      if (to === null) return;
      e.preventDefault();
      if (to < 0 || to >= ids.length) return;
      save(moved(ids, index, to), p.id);
      setRefocus(p.id);
    },
  });

  const to = drag ? dropIndex(drag) : 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(name.trim(), { onSuccess: () => setName("") });
  };

  return (
    <>
      <TopBar title={t("portfolios.title")} />
      <Editing>
        <div className="stack" style={{ maxWidth: 720 }}>
          <section className="card">
            <div className="card-head">
              <h2>{t("portfolios.yours")}</h2>
            </div>
            <ErrorAlert error={portfolios.error} shown={portfolios.data !== undefined} />
            <ErrorAlert error={reorder.error} />
            {portfolios.data?.length === 0 && <p className="muted">{t("portfolios.empty")}</p>}
            <div ref={listRef} className={drag ? "list reordering" : "list"}>
              {list.map((p, i) => (
                <PortfolioRow
                  key={p.id}
                  portfolio={p}
                  handle={handleFor(p, i)}
                  dragging={drag?.id === p.id}
                  style={drag ? { transform: `translateY(${shift(drag, i, to)}px)` } : undefined}
                />
              ))}
            </div>
            <div className="visually-hidden" aria-live="polite">
              {announce}
            </div>
          </section>
          <section className="card">
            <form className="stack" onSubmit={submit}>
              <div className="field">
                <label htmlFor="new-portfolio">{t("portfolios.newName")}</label>
                <input
                  id="new-portfolio"
                  className="input-field"
                  value={name}
                  maxLength={80}
                  placeholder={t("portfolios.namePlaceholder")}
                  onChange={(e) => {
                    setName(e.target.value);
                    create.reset();
                  }}
                  required
                />
              </div>
              <ErrorAlert error={create.error} />
              <div>
                <button type="submit" className="btn btn-primary" disabled={create.isPending}>
                  <Icon name="plus" />
                  {t("portfolios.create")}
                </button>
              </div>
            </form>
          </section>
        </div>
      </Editing>
    </>
  );
}

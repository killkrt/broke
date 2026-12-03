import { dec } from "@broke/domain";
import type { TFunction } from "i18next";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ApiFailure } from "../api/client.ts";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { EditLink } from "../components/Editing.tsx";
import { ErrorAlert, useErrorMessage } from "../components/ErrorText.tsx";
import { useDebounced } from "../components/useDebounced.ts";
import { useSessionState } from "../components/usePreference.ts";
import { saveMovements } from "../export.ts";
import {
  formatBondPrice,
  formatDate,
  formatMonth,
  formatNumber,
  formatPrice,
  formatQuantity,
  formatSignedEuro,
} from "../format.ts";
import { Icon } from "../icons.tsx";
import { searchMovements } from "../movementSearch.ts";
import { useOffline } from "../offline/connection.ts";
import {
  FILTER_PARAMS,
  filterFromSearch,
  isLinked,
  LINK_STATES,
  type LinkOutcome,
  type LinkState,
} from "../planLink.ts";
import { useLinkMovements, usePlansOf } from "../planLinkQueries.ts";
import {
  isFiltered,
  type Movement,
  type MovementFilter,
  useAssets,
  useBrokers,
  useDeleteMovements,
  useMoveMovements,
  useMovements,
  usePortfolios,
} from "../queries.ts";
import { TopBar } from "../Shell.tsx";

const TYPE_COLOUR: Record<Movement["type"], string> = {
  buy: "var(--series-2)",
  sell: "var(--series-4)",
  redemption: "var(--series-4)",
  dividend: "var(--gain)",
  coupon: "var(--gain)",
  split: "var(--text-3)",
  tax: "var(--loss)",
};

/** Short description of a movement for lists. */
export function movementDetail(m: Movement, t: TFunction): string {
  switch (m.type) {
    case "buy":
    case "sell":
    case "redemption":
      if (m.assetType === "bond") {
        return t("movements.bondDetail", {
          q: formatQuantity(m.quantity ?? "0"),
          price: formatBondPrice(m.price ?? "0"),
        });
      }
      return `${formatQuantity(m.quantity ?? "0")} × ${formatPrice(m.price ?? "0", m.currency)}`;
    case "dividend":
    case "coupon":
      return t("movements.incomeDetail", {
        gross: formatPrice(m.grossAmount ?? "0", m.currency),
        withheld: formatPrice(m.taxWithheld ?? "0", m.currency),
      });
    case "split":
      return `${formatNumber(m.splitNew ?? "1")}:${formatNumber(m.splitOld ?? "1")}`;
    case "tax":
      // Without a security the kind is already the row's title.
      return m.assetName ? t(`movement.taxKinds.${m.taxKind ?? "other"}`) : "";
  }
}

const TYPES: readonly Movement["type"][] = [
  "buy",
  "sell",
  "redemption",
  "dividend",
  "coupon",
  "split",
  "tax",
];

/**
 * A filter pill (design.md "Transactions list") that opens a list of check boxes: several
 * values can be chosen, none means all.
 */
function MultiFilter(props: {
  label: string;
  values: readonly string[];
  onChange: (values: string[]) => void;
  options: readonly { value: string; label: string }[];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLFieldSetElement>(null);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  // A menu that would leave the screen on the right opens towards the left.
  useLayoutEffect(() => {
    if (!open || !box.current || !menu.current) return;
    const left = box.current.getBoundingClientRect().left;
    setAlignRight(left + menu.current.offsetWidth > document.documentElement.clientWidth - 8);
  }, [open]);

  const chosen = props.options.filter((o) => props.values.includes(o.value));
  const first = chosen[0];
  const summary =
    first === undefined
      ? t("movements.all")
      : chosen.length === 1
        ? first.label
        : t("movements.andMore", { first: first.label, count: chosen.length - 1 });
  const toggle = (value: string) =>
    props.onChange(
      props.values.includes(value)
        ? props.values.filter((v) => v !== value)
        : props.options.map((o) => o.value).filter((v) => v === value || props.values.includes(v)),
    );

  return (
    <div className="multi-filter" ref={box}>
      <button
        type="button"
        className={`select${first ? " on" : ""}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {props.label}
        <b>{summary}</b>
        <Icon name="chevron" />
      </button>
      {open && (
        <fieldset
          ref={menu}
          className={`multi-menu${alignRight ? " right" : ""}`}
          aria-label={props.label}
        >
          <label>
            <input
              type="checkbox"
              checked={first === undefined}
              onChange={() => props.onChange([])}
            />
            {t("movements.all")}
          </label>
          {props.options.map((o) => (
            <label key={o.value}>
              <input
                type="checkbox"
                checked={props.values.includes(o.value)}
                onChange={() => toggle(o.value)}
              />
              {o.label}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}

const isString = (v: unknown): v is string => typeof v === "string";
const isList = (v: unknown, item: (x: unknown) => boolean) =>
  v === undefined || (Array.isArray(v) && v.every(item));
const isIdList = (v: unknown): v is readonly number[] =>
  Array.isArray(v) && isList(v, Number.isInteger);

function isMovementFilter(v: unknown): v is MovementFilter {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const f = v as Record<string, unknown>;
  return (
    isList(f.portfolioIds, Number.isInteger) &&
    isList(f.types, (x) => TYPES.includes(x as Movement["type"])) &&
    isList(f.brokers, isString) &&
    isList(f.years, isString) &&
    isList(f.links, (x) => LINK_STATES.includes(x as LinkState)) &&
    isList(f.months, isString) &&
    isList(f.assetIds, Number.isInteger)
  );
}

/** A filter that has no pill of its own (from the plan's note): shown with a button to remove it. */
function RemovableFilter(props: { label: string; value: string; onRemove: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="select on"
      aria-label={t("planLink.removeFilter", { name: `${props.label} ${props.value}` })}
      onClick={props.onRemove}
    >
      {props.label}
      <b>{props.value}</b>
      <Icon name="close" />
    </button>
  );
}

/** What a link or unlink did (design.md "Linking movements"): how many, and why the others not. */
function outcomeText(o: LinkOutcome, t: TFunction): string {
  const parts = [
    o.linked
      ? t("planLink.linkedCount", { count: o.changed })
      : t("planLink.unlinkedCount", { count: o.changed }),
  ];
  if (o.unchanged > 0) {
    parts.push(
      o.linked
        ? t("planLink.alreadyLinked", { count: o.unchanged })
        : t("planLink.notLinkedBefore", { count: o.unchanged }),
    );
  }
  const reasons = o.refused.map(([code, n]) => t(`planLink.reasons.${code}`, { count: n }));
  const refused = o.refused.reduce((s, [, n]) => s + n, 0);
  // One reason reads as a sentence of its own ("2 non sono titoli del piano.").
  if (reasons.length === 1) parts.push(`${reasons[0]}.`);
  if (reasons.length > 1) {
    parts.push(t("planLink.refused", { count: refused, reasons: reasons.join("; ") }));
  }
  return parts.join(" ");
}

/**
 * Movements grouped by day (design.md "Transactions list"): text search; filters by portfolio,
 * type, broker and year, several values each; multi-select with a floating bar to move or delete. A row opens the movement.
 */
export function MovementsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const portfolios = usePortfolios();
  const brokers = useBrokers();
  // Filters, search and selection survive opening a movement and coming back.
  const [filter, setFilter] = useSessionState<MovementFilter>(
    "movements.filter",
    {},
    isMovementFilter,
  );
  const [query, setQuery] = useSessionState("movements.query", "", isString);
  const search = useDebounced(query, 150);
  const plans = usePlansOf((portfolios.data ?? []).map((p) => p.id));
  const hasPlan = plans.active.size > 0;
  const movements = useMovements(filter, plans.active);
  const everything = useMovements();
  const assets = useAssets();
  const offline = useOffline();
  const [selectedIds, setSelectedIds] = useSessionState<readonly number[]>(
    "movements.selected",
    [],
    isIdList,
  );
  const selected = new Set(selectedIds);
  const [moving, setMoving] = useState(false);
  const [target, setTarget] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const move = useMoveMovements();
  const remove = useDeleteMovements();
  const link = useLinkMovements(plans.active);
  const errorMessage = useErrorMessage();

  // Filters given in the address (the plan's note on purchases not linked) replace the others,
  // then leave the address: from there on they are the page's own, as the rest.
  const [params, setParams] = useSearchParams();
  useLayoutEffect(() => {
    const seeded = filterFromSearch(params);
    if (!seeded) return;
    setFilter(seeded);
    setQuery("");
    setSelectedIds([]);
    setParams(
      (p) => {
        for (const k of FILTER_PARAMS) p.delete(k);
        return p;
      },
      { replace: true },
    );
  }, [params, setFilter, setQuery, setSelectedIds, setParams]);

  const years = [...new Set((everything.data ?? []).map((m) => m.date.slice(0, 4)))];
  const visible = searchMovements(movements.data ?? [], search, assets.data ?? [], (k) =>
    t(`movement.taxKinds.${k}`),
  );
  // Selection only counts rows still shown (a filter change hides the others).
  const chosen = visible.filter((m) => selected.has(m.id)).map((m) => m.id);
  const toggle = (id: number) => {
    if (link.data || link.error) link.reset();
    setSelectedIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  };
  const clear = () => setSelectedIds([]);
  const update = (patch: MovementFilter) => {
    setFilter((f) => ({ ...f, ...patch }));
  };

  const days = new Map<string, Movement[]>();
  for (const m of visible) days.set(m.date, [...(days.get(m.date) ?? []), m]);

  const closeMove = () => {
    setMoving(false);
    move.reset();
  };
  const closeDelete = () => {
    setDeleting(false);
    remove.reset();
  };
  const changeLinks = (linked: boolean) =>
    link.mutate(
      { movements: visible.filter((m) => selected.has(m.id)), linked },
      { onSuccess: clear },
    );
  // The plan refusing (its units would go negative) names the security.
  const linkError = (error: unknown): string => {
    if (error instanceof ApiFailure && error.code === "plan_units_negative") {
      const asset = assets.data?.find((a) => a.id === error.details.assetId);
      const date = error.details.date;
      if (asset && typeof date === "string") {
        return t("planLink.unitsNegative", { name: asset.name, date: formatDate(date) });
      }
    }
    return errorMessage(error);
  };
  const assetNames = (filter.assetIds ?? []).map((id) => {
    const a = assets.data?.find((x) => x.id === id);
    return a?.ticker ?? a?.name ?? "…";
  });

  return (
    <>
      <TopBar title={t("nav.movements")}>
        <EditLink to="/importa" className="btn hide-phone">
          <Icon name="upload" />
          {t("nav.import")}
        </EditLink>
        <button
          type="button"
          className="btn hide-phone"
          disabled={visible.length === 0 || !assets.data}
          onClick={() => saveMovements(visible, assets.data ?? [], t, plans.created)}
        >
          <Icon name="download" />
          {t("export.button")}
        </button>
      </TopBar>
      <div className="filters">
        <label className="select filter-search">
          <Icon name="search" />
          <input
            type="search"
            aria-label={t("movements.search")}
            placeholder={t("movements.searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <MultiFilter
          label={t("movements.portfolio")}
          values={(filter.portfolioIds ?? []).map(String)}
          onChange={(v) => update({ portfolioIds: v.map(Number) })}
          options={(portfolios.data ?? []).map((p) => ({ value: String(p.id), label: p.name }))}
        />
        <MultiFilter
          label={t("movements.type")}
          values={filter.types ?? []}
          onChange={(v) => update({ types: v as Movement["type"][] })}
          options={TYPES.map((ty) => ({ value: ty, label: t(`movement.types.${ty}`) }))}
        />
        <MultiFilter
          label={t("movements.broker")}
          values={filter.brokers ?? []}
          onChange={(v) => update({ brokers: v })}
          options={(brokers.data ?? []).map((b) => ({ value: b, label: b }))}
        />
        <MultiFilter
          label={t("movements.year")}
          values={filter.years ?? []}
          onChange={(v) => update({ years: v })}
          options={years.map((y) => ({ value: y, label: y }))}
        />
        {(hasPlan || (filter.links?.length ?? 0) > 0) && (
          <MultiFilter
            label={t("planLink.filter")}
            values={filter.links ?? []}
            onChange={(v) => update({ links: v as LinkState[] })}
            options={[
              { value: "linked", label: t("planLink.linked") },
              { value: "not_linked", label: t("planLink.notLinked") },
            ]}
          />
        )}
        {filter.months?.[0] && (
          <RemovableFilter
            label={t("planLink.month")}
            value={
              filter.months.length === 1
                ? formatMonth(`${filter.months[0]}-01`)
                : t("movements.andMore", {
                    first: formatMonth(`${filter.months[0]}-01`),
                    count: filter.months.length - 1,
                  })
            }
            onRemove={() => update({ months: [] })}
          />
        )}
        {assetNames[0] && (
          <RemovableFilter
            label={t("planLink.assets")}
            value={
              assetNames.length === 1
                ? assetNames[0]
                : t("movements.andMore", { first: assetNames[0], count: assetNames.length - 1 })
            }
            onRemove={() => update({ assetIds: [] })}
          />
        )}
      </div>
      <section className="card phone-list">
        <ErrorAlert error={movements.error} shown={movements.data !== undefined} />
        {movements.data && visible.length === 0 && (
          <div className="empty">
            {search.trim() || isFiltered(filter) ? (
              <p style={{ margin: 0 }}>{t("movements.noneForFilter")}</p>
            ) : (
              <>
                <p style={{ margin: 0 }}>{t("movements.empty")}</p>
                <div className="row">
                  <EditLink to="/movimenti/nuovo" className="btn btn-primary">
                    {t("movements.addFirst")}
                  </EditLink>
                  <EditLink to="/importa" className="btn">
                    <Icon name="upload" />
                    {t("nav.import")}
                  </EditLink>
                </div>
              </>
            )}
          </div>
        )}
        {visible.length > 0 && (
          <table className="table">
            <tbody>
              {[...days.entries()].map(([date, list]) => [
                <tr key={`d${date}`}>
                  <td colSpan={6} style={{ border: 0, textAlign: "left", padding: 0 }}>
                    <div className="day-head">{formatDate(date)}</div>
                  </td>
                </tr>,
                ...list.map((m) => {
                  const a = m.cashEur;
                  const isSelected = selected.has(m.id);
                  const label = m.assetName ?? t(`movement.taxKinds.${m.taxKind ?? "other"}`);
                  const detail = movementDetail(m, t);
                  return (
                    <tr
                      key={m.id}
                      className={`clickable${isSelected ? " selected" : ""}`}
                      onClick={() => navigate(`/movimenti/${m.id}`)}
                    >
                      <td style={{ width: 34 }}>
                        <input
                          type="checkbox"
                          className="row-check"
                          checked={isSelected}
                          disabled={offline}
                          aria-label={t("movements.select", {
                            name: label,
                            date: formatDate(m.date),
                          })}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggle(m.id)}
                        />
                      </td>
                      <td className="grow" style={{ textAlign: "left" }}>
                        <div style={{ minWidth: 0 }}>
                          <Link
                            to={`/movimenti/${m.id}`}
                            className="asset-name"
                            style={{ display: "block", fontWeight: 500, textDecoration: "none" }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {label}
                          </Link>
                          <div className="asset-meta">
                            <span className="tx-type">
                              <i style={{ background: TYPE_COLOUR[m.type] }} />
                              {t(`movement.types.${m.type}`)}
                            </span>
                            {m.generated && (
                              <span className="chip">{t("movements.generated")}</span>
                            )}
                            {isLinked(m, plans.active) && (
                              <span className="chip plan-chip" title={t("planLink.chipTitle")}>
                                {t("planLink.chip")}
                              </span>
                            )}
                            {detail && (
                              <span className="num show-phone show-tablet">· {detail}</span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="hide-phone hide-tablet num muted">{detail}</td>
                      <td className="hide-phone hide-tablet">
                        <span className="chip">{m.portfolioName}</span>
                      </td>
                      <td className="hide-phone hide-tablet">
                        {m.broker && <span className="chip">{m.broker}</span>}
                      </td>
                      <td className="num" style={{ fontWeight: 500 }}>
                        {a !== null && (
                          <span
                            className={dec(a).isPositive() && !dec(a).isZero() ? "gain" : undefined}
                          >
                            {formatSignedEuro(a)}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                }),
              ])}
            </tbody>
          </table>
        )}
      </section>
      <div className="action-dock">
        {(link.data || link.error) && (
          <div
            className={`action-bar link-result${link.error ? " failed" : ""}`}
            role={link.error ? "alert" : "status"}
          >
            <span style={{ flex: 1 }}>
              {link.error ? linkError(link.error) : link.data && outcomeText(link.data, t)}
            </span>
            <button
              type="button"
              className="icon-btn"
              aria-label={t("planLink.dismiss")}
              onClick={() => link.reset()}
            >
              <Icon name="close" />
            </button>
          </div>
        )}
        {chosen.length > 0 && (
          <div
            className={`action-bar${hasPlan ? " with-plan" : ""}`}
            role="toolbar"
            aria-label={t("movements.actions")}
          >
            <b className="num">{chosen.length}</b>
            <span className="action-count">
              {t("movements.selected", { count: chosen.length })}
            </span>
            <div style={{ flex: 1 }} />
            {hasPlan && (
              <>
                <button
                  type="button"
                  className="btn"
                  disabled={offline || link.isPending}
                  aria-label={t("planLink.link")}
                  onClick={() => changeLinks(true)}
                >
                  <Icon name="link" />
                  <span className="action-label">{t("planLink.link")}</span>
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={offline || link.isPending}
                  aria-label={t("planLink.unlink")}
                  onClick={() => changeLinks(false)}
                >
                  <Icon name="unlink" />
                  <span className="action-label">{t("planLink.unlink")}</span>
                </button>
              </>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={offline}
              aria-label={hasPlan ? t("movements.moveTo") : undefined}
              onClick={() => {
                setTarget(portfolios.data?.[0]?.id ?? null);
                setMoving(true);
              }}
            >
              <Icon name="move" />
              <span className="action-label">{t("movements.moveTo")}</span>
            </button>
            <button
              type="button"
              className="btn"
              disabled={offline}
              aria-label={hasPlan ? t("common.delete") : undefined}
              onClick={() => setDeleting(true)}
            >
              <Icon name="trash" />
              <span className="action-label">{t("common.delete")}</span>
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={t("movements.clearSelection")}
              onClick={clear}
            >
              <Icon name="close" />
            </button>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={moving}
        title={t("movements.moveTitle", { count: chosen.length })}
        confirmLabel={t("movements.move")}
        busy={move.isPending}
        onCancel={closeMove}
        onConfirm={() =>
          target !== null &&
          move.mutate(
            { ids: chosen, portfolioId: target },
            {
              onSuccess: () => {
                closeMove();
                clear();
              },
            },
          )
        }
      >
        <div className="field">
          <label htmlFor="move-target">{t("movement.portfolio")}</label>
          <select
            id="move-target"
            className="input-field"
            value={target ?? ""}
            onChange={(e) => setTarget(Number(e.target.value))}
          >
            {portfolios.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <ErrorAlert error={move.error} />
      </ConfirmDialog>
      <ConfirmDialog
        open={deleting}
        title={t("movements.deleteTitle", { count: chosen.length })}
        confirmLabel={t("common.delete")}
        danger
        busy={remove.isPending}
        onCancel={closeDelete}
        onConfirm={() =>
          remove.mutate(chosen, {
            onSuccess: () => {
              closeDelete();
              clear();
            },
          })
        }
      >
        {remove.error ? (
          <ErrorAlert error={remove.error} />
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            {t("movement.deleteBody")}
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}

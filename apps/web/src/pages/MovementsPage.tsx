import { dec } from "@broke/domain";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { EditLink } from "../components/Editing.tsx";
import { ErrorAlert } from "../components/ErrorText.tsx";
import { saveMovements } from "../export.ts";
import {
  formatBondPrice,
  formatDate,
  formatNumber,
  formatPrice,
  formatQuantity,
  formatSignedEuro,
} from "../format.ts";
import { Icon } from "../icons.tsx";
import { useOffline } from "../offline/connection.ts";
import {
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

/** A filter pill: label, then a native select (design.md "Transactions list"). */
function FilterSelect(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
}) {
  const { t } = useTranslation();
  return (
    <label className="select">
      {props.label}
      <select
        aria-label={props.label}
        style={{ border: 0, background: "transparent", fontWeight: 500, color: "inherit" }}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      >
        <option value="">{t("movements.all")}</option>
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * Movements grouped by day (design.md "Transactions list"): filters by portfolio, type, broker
 * and year; multi-select with a floating bar to move or delete. A row opens the movement.
 */
export function MovementsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const portfolios = usePortfolios();
  const brokers = useBrokers();
  const [filter, setFilter] = useState<MovementFilter>({});
  const movements = useMovements(filter);
  const everything = useMovements();
  const assets = useAssets();
  const offline = useOffline();
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [moving, setMoving] = useState(false);
  const [target, setTarget] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const move = useMoveMovements();
  const remove = useDeleteMovements();

  const years = [...new Set((everything.data ?? []).map((m) => m.date.slice(0, 4)))];
  const visible = movements.data ?? [];
  // Selection only counts rows still shown (a filter change hides the others).
  const chosen = visible.filter((m) => selected.has(m.id)).map((m) => m.id);
  const toggle = (id: number) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const clear = () => setSelected(new Set());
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
          onClick={() => saveMovements(visible, assets.data ?? [], t)}
        >
          <Icon name="download" />
          {t("export.button")}
        </button>
      </TopBar>
      <div className="filters">
        <FilterSelect
          label={t("movements.portfolio")}
          value={String(filter.portfolioId ?? "")}
          onChange={(v) => update({ portfolioId: v ? Number(v) : undefined })}
          options={(portfolios.data ?? []).map((p) => ({ value: String(p.id), label: p.name }))}
        />
        <FilterSelect
          label={t("movements.type")}
          value={filter.type ?? ""}
          onChange={(v) => update({ type: v ? (v as Movement["type"]) : undefined })}
          options={TYPES.map((ty) => ({ value: ty, label: t(`movement.types.${ty}`) }))}
        />
        <FilterSelect
          label={t("movements.broker")}
          value={filter.broker ?? ""}
          onChange={(v) => update({ broker: v || undefined })}
          options={(brokers.data ?? []).map((b) => ({ value: b, label: b }))}
        />
        <FilterSelect
          label={t("movements.year")}
          value={String(filter.year ?? "")}
          onChange={(v) => update({ year: v ? Number(v) : undefined })}
          options={years.map((y) => ({ value: y, label: y }))}
        />
      </div>
      <section className="card phone-list">
        <ErrorAlert error={movements.error} shown={movements.data !== undefined} />
        {movements.data?.length === 0 && (
          <div className="empty">
            {Object.values(filter).some((v) => v !== undefined) ? (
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
      {chosen.length > 0 && (
        <div className="action-bar" role="toolbar" aria-label={t("movements.actions")}>
          <b className="num">{chosen.length}</b>
          <span>{t("movements.selected", { count: chosen.length })}</span>
          <div style={{ flex: 1 }} />
          <button
            type="button"
            className="btn btn-primary"
            disabled={offline}
            onClick={() => {
              setTarget(portfolios.data?.[0]?.id ?? null);
              setMoving(true);
            }}
          >
            <Icon name="move" />
            {t("movements.moveTo")}
          </button>
          <button
            type="button"
            className="btn"
            disabled={offline}
            onClick={() => setDeleting(true)}
          >
            <Icon name="trash" />
            {t("common.delete")}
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

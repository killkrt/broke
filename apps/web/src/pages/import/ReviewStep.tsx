import { dec, sum } from "@broke/domain";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { ErrorAlert } from "../../components/ErrorText.tsx";
import { Segmented } from "../../components/Segmented.tsx";
import {
  formatBondPrice,
  formatDate,
  formatPrice,
  formatQuantity,
  formatSignedEuro,
} from "../../format.ts";
import {
  type ImportMovement,
  type ImportPreview,
  type ImportRequest,
  useCommitImport,
  usePortfolios,
} from "../../queries.ts";
import { ExcludedList } from "./Excluded.tsx";
import { Issues } from "./Issues.tsx";
import { leftOut } from "./leftOut.ts";

const FILTERS = ["selected", "likely", "imported", "out"] as const;
type Filter = (typeof FILTERS)[number];

function filterOf(m: ImportMovement): Filter {
  if (m.state === "likely") return "likely";
  if (m.state === "imported") return "imported";
  return m.state === "new" ? "selected" : "out";
}

/** Step 4: the movements, what repeats, what does not fit; then the import. */
export function ReviewStep(props: {
  preview: ImportPreview | null;
  stale: boolean;
  error: unknown;
  request: ImportRequest;
  onInclude: (keys: string[]) => void;
  onDone: (created: number) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const portfolios = usePortfolios();
  const commit = useCommitImport();
  const [filter, setFilter] = useState<Filter>("selected");
  const [asking, setAsking] = useState(false);
  const { preview } = props;

  if (!preview) {
    return props.error ? (
      <ErrorAlert error={props.error} />
    ) : (
      <div className="faint">{t("app.loading")}</div>
    );
  }

  const securities = new Map(preview.securities.map((s) => [s.key, s]));
  const selected = new Set(
    props.request.include ?? preview.movements.filter((m) => m.selected).map((m) => m.key),
  );
  const counts = Object.fromEntries(
    FILTERS.map((f) => [f, preview.movements.filter((m) => filterOf(m) === f).length]),
  ) as Record<Filter, number>;
  const rows = preview.movements.filter((m) => filterOf(m) === filter).reverse();
  const chosen = preview.movements.filter((m) => selected.has(m.key));
  const cash = sum(chosen.map((m) => m.cashEur ?? "0"));
  const portfolioName = (id: number) => portfolios.data?.find((p) => p.id === id)?.name ?? "";
  const several = (portfolios.data?.length ?? 0) > 1;

  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    props.onInclude([...next]);
  };

  const nameOf = (m: ImportMovement) => {
    const s = m.securityKey === null ? undefined : securities.get(m.securityKey);
    return s ? (s.assetName ?? s.name ?? s.key) : t(`movement.taxKinds.${m.taxKind ?? "other"}`);
  };
  const detail = (m: ImportMovement): string => {
    if (m.type === "tax") {
      return m.securityKey ? t(`movement.taxKinds.${m.taxKind ?? "other"}`) : "";
    }
    if (m.quantity === null || m.price === null)
      return m.quantity ? formatQuantity(m.quantity) : "";
    const bond = securities.get(m.securityKey ?? "")?.assetType === "bond";
    return bond
      ? t("movements.bondDetail", {
          q: formatQuantity(m.quantity),
          price: formatBondPrice(m.price),
        })
      : `${formatQuantity(m.quantity)} × ${formatPrice(m.price, m.currency)}`;
  };
  const differing = preview.movements.filter((m) => m.differs).length;
  const note = (m: ImportMovement): string | null => {
    if (m.differs && m.existing) return t("import.differs", { date: formatDate(m.existing.date) });
    if (m.existing) {
      return t("import.existing", {
        date: formatDate(m.existing.date),
        portfolio: m.existing.portfolioName,
      });
    }
    if (m.state === "unresolved") return t("import.unresolved");
    if (m.problem) return t(`errors.${m.problem}`, { defaultValue: t("errors.import_invalid") });
    return null;
  };

  const out = leftOut(preview);
  const nothingOut = out.securities.length === 0 && out.invalid === 0 && out.unreadable === 0;
  const confirm = () =>
    commit.mutate(
      { ...props.request, include: [...selected] },
      { onSuccess: (r) => props.onDone(r.created), onError: () => setAsking(false) },
    );

  return (
    <div className="stack">
      {!nothingOut && (
        <section className="card stack" aria-label={t("import.excluded.title")}>
          <h2 className="card-title">{t("import.excluded.title")}</h2>
          <ExcludedList preview={preview} />
          {out.securities.length > 0 && (
            <div>
              <button type="button" className="btn" onClick={props.onBack}>
                {t("import.excluded.back")}
              </button>
            </div>
          )}
        </section>
      )}
      {preview.conflicts.length > 0 && (
        <div className="alert" role="alert">
          <b>{t("import.conflictsTitle")}</b>
          <ul className="import-issues">
            {preview.conflicts.map((c) => (
              <li key={`${c.portfolioId}-${c.assetId}`}>
                {t(`import.conflict.${c.code}`, {
                  name: preview.securities.find((s) => s.assetId === c.assetId)?.assetName ?? "",
                  portfolio: portfolioName(c.portfolioId),
                  date: formatDate(c.date),
                  held: formatQuantity(c.held),
                })}
              </li>
            ))}
          </ul>
          {t("import.conflictsHint")}
        </div>
      )}
      <section className="card stack">
        <div className="card-head" style={{ margin: 0 }}>
          <h2>{t("import.reviewTitle")}</h2>
          <div className="spacer" />
          <Segmented
            label={t("import.reviewTitle")}
            value={filter}
            onChange={setFilter}
            options={FILTERS.filter((f) => f === "selected" || counts[f] > 0)}
            text={(f) => `${t(`import.filters.${f}`)} (${counts[f]})`}
          />
        </div>
        {(filter === "likely" || filter === "imported") && (
          <p className="muted">{t(`import.${filter}Hint`)}</p>
        )}
        {differing > 0 && (
          <div className="notice">{t("import.differsHint", { count: differing })}</div>
        )}
        {rows.length === 0 && <p className="muted">{t("import.noneHere")}</p>}
        {rows.length > 0 && (
          <div className="import-scroll import-rows">
            <table className="table">
              <tbody>
                {rows.map((m) => {
                  const name = nameOf(m);
                  const can = m.state === "new" || m.state === "likely";
                  return (
                    <tr key={m.key}>
                      <td style={{ width: 34 }}>
                        {can && (
                          <input
                            type="checkbox"
                            className="row-check"
                            checked={selected.has(m.key)}
                            aria-label={t("import.includeRow", {
                              name,
                              date: formatDate(m.date),
                            })}
                            onChange={() => toggle(m.key)}
                          />
                        )}
                      </td>
                      <td className="grow" style={{ textAlign: "left" }}>
                        <div className="asset-name">{name}</div>
                        <div className="asset-meta">
                          <span>{formatDate(m.date)}</span>
                          <span>· {t(`movement.types.${m.type}`)}</span>
                          {several && <span className="chip">{portfolioName(m.portfolioId)}</span>}
                          {note(m) && <span>· {note(m)}</span>}
                        </div>
                      </td>
                      <td className="num muted">{detail(m)}</td>
                      <td className="num">
                        {m.cashEur !== null && (
                          <span
                            className={
                              dec(m.cashEur).isPositive() && !dec(m.cashEur).isZero()
                                ? "gain"
                                : undefined
                            }
                          >
                            {formatSignedEuro(m.cashEur)}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="summary-row total">
          <span>{t("import.cash")}</span>
          <span className="num">{formatSignedEuro(cash)}</span>
        </div>
        {preview.ignored.length > 0 && (
          <p className="faint">
            {t("import.ignored", {
              list: preview.ignored.map((i) => `${i.label} (${i.count})`).join(", "),
            })}
          </p>
        )}
        <ErrorAlert error={commit.error ?? props.error} />
        <div className="row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={
              chosen.length === 0 || preview.conflicts.length > 0 || props.stale || commit.isPending
            }
            // What nobody decided to leave out is said once more.
            onClick={() => (out.unintended ? setAsking(true) : confirm())}
          >
            {t("import.confirm", { count: chosen.length })}
          </button>
        </div>
      </section>
      <ConfirmDialog
        open={asking}
        title={t("import.excluded.askTitle")}
        confirmLabel={t("import.excluded.anyway", { count: chosen.length })}
        busy={commit.isPending}
        onCancel={() => setAsking(false)}
        onConfirm={confirm}
      >
        {asking && <ExcludedList preview={preview} />}
        <p className="muted" style={{ margin: 0 }}>
          {t("import.excluded.askBody")}
        </p>
      </ConfirmDialog>
      <Issues issues={preview.issues} count={preview.issueCount} />
    </div>
  );
}

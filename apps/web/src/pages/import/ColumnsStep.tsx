import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorAlert } from "../../components/ErrorText.tsx";
import {
  type ImportAnalysis,
  type ImportKind,
  type ImportMapping,
  useSaveImportPreset,
} from "../../queries.ts";
import { Issues } from "./Issues.tsx";

type Field = keyof ImportMapping["columns"];

const FIELDS: readonly Field[] = [
  "date",
  "type",
  "isin",
  "ticker",
  "name",
  "quantity",
  "price",
  "amount",
  "amountCurrency",
  "currency",
  "fxRate",
  "fees",
  "tax",
  "accrued",
  "order",
];
const KINDS: readonly ImportKind[] = [
  "buy",
  "sell",
  "redemption",
  "income",
  "fee",
  "accrued",
  "income_tax",
  "withholding",
  "gain_tax",
  "stamp_duty",
  "other_tax",
  "ignore",
];
const HINTED: readonly Field[] = ["amount", "order"];

/** Step 2: which column holds what, and what each operation of the broker means. */
export function ColumnsStep(props: {
  analysis: ImportAnalysis;
  broker: string | null;
  busy: boolean;
  error: unknown;
  onChange: (mapping: ImportMapping) => void;
  onNext: (() => void) | null;
}) {
  const { t } = useTranslation();
  const { analysis } = props;
  const { mapping } = analysis;
  const [name, setName] = useState(analysis.preset?.name ?? props.broker ?? "");
  const save = useSaveImportPreset();

  const setColumn = (field: Field, column: string) => {
    const { [field]: _, ...rest } = mapping.columns;
    props.onChange({ ...mapping, columns: column ? { ...rest, [field]: column } : rest });
  };
  const setKind = (key: string, kind: string) => {
    const { [key]: _, ...rest } = mapping.kinds;
    props.onChange({
      ...mapping,
      kinds: kind ? { ...rest, [key]: kind as ImportKind } : rest,
    });
  };

  return (
    <div className="stack">
      <section className="card stack">
        <h2 className="card-title">{t("import.columnsTitle")}</h2>
        <div className="form-grid import-columns">
          {FIELDS.map((f) => (
            <div className="field" key={f}>
              <label htmlFor={`col-${f}`}>{t(`import.fields.${f}`)}</label>
              <select
                id={`col-${f}`}
                className="input-field"
                value={mapping.columns[f] ?? ""}
                onChange={(e) => setColumn(f, e.target.value)}
              >
                <option value="">{t("import.noColumn")}</option>
                {analysis.columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {HINTED.includes(f) && <span className="hint">{t(`import.fieldHints.${f}`)}</span>}
            </div>
          ))}
        </div>
        <div className="form-grid import-columns">
          <div className="field">
            <label htmlFor="import-dates">{t("import.dateOrder")}</label>
            <select
              id="import-dates"
              className="input-field"
              value={mapping.dateOrder}
              onChange={(e) =>
                props.onChange({
                  ...mapping,
                  dateOrder: e.target.value as ImportMapping["dateOrder"],
                })
              }
            >
              {(["dmy", "ymd", "mdy"] as const).map((o) => (
                <option key={o} value={o}>
                  {t(`import.dateOrders.${o}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="import-decimals">{t("import.decimalMark")}</label>
            <select
              id="import-decimals"
              className="input-field"
              value={mapping.decimalMark}
              onChange={(e) =>
                props.onChange({
                  ...mapping,
                  decimalMark: e.target.value as ImportMapping["decimalMark"],
                })
              }
            >
              <option value=",">{t("import.decimalComma")}</option>
              <option value=".">{t("import.decimalPoint")}</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="import-signed">{t("import.signed")}</label>
            <select
              id="import-signed"
              className="input-field"
              value={mapping.signed ? "yes" : "no"}
              onChange={(e) => props.onChange({ ...mapping, signed: e.target.value === "yes" })}
            >
              <option value="yes">{t("import.signedYes")}</option>
              <option value="no">{t("import.signedNo")}</option>
            </select>
          </div>
        </div>
        <details>
          <summary className="muted">{t("import.sample")}</summary>
          <div className="import-scroll">
            <table className="table import-sample">
              <thead>
                <tr>
                  {analysis.columns.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {analysis.sample.map((row, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: fixed rows of a file, never reordered
                  <tr key={i}>
                    {analysis.columns.map((c, k) => (
                      <td key={c}>{row[k] ?? ""}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
      {analysis.labels.length > 0 && (
        <section className="card stack">
          <h2 className="card-title">{t("import.kindsTitle")}</h2>
          <div className="list">
            {analysis.labels.map((l) => (
              <div className="list-row" key={l.key}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  {l.label || t("import.noColumn")}{" "}
                  <span className="faint">{t("import.times", { count: l.count })}</span>
                </span>
                <select
                  aria-label={l.label}
                  className="input-field import-kind"
                  aria-invalid={mapping.kinds[l.key] === undefined}
                  value={mapping.kinds[l.key] ?? ""}
                  onChange={(e) => setKind(l.key, e.target.value)}
                >
                  <option value="">{t("import.kindChoose")}</option>
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {t(`import.kinds.${k}`)}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </section>
      )}
      <Issues issues={analysis.issues} count={analysis.issueCount} />
      <section className="card stack">
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ name: name.trim(), broker: props.broker, mapping });
          }}
        >
          <label htmlFor="preset-name">{t("import.savePreset")}</label>
          <input
            id="preset-name"
            className="input-field import-kind"
            value={name}
            required
            maxLength={60}
            placeholder={t("import.presetName")}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className="btn" disabled={save.isPending}>
            {t("import.presetSave")}
          </button>
        </form>
        {save.isSuccess && (
          <div className="notice" role="status">
            {t("import.presetSaved")}
          </div>
        )}
        <ErrorAlert error={save.error ?? props.error} />
        <div className="row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={props.onNext === null || props.busy}
            onClick={() => props.onNext?.()}
          >
            {t("import.next")}
          </button>
          <span className="muted">
            {t("import.movementsFound", { count: analysis.movementCount })}
          </span>
        </div>
      </section>
    </div>
  );
}

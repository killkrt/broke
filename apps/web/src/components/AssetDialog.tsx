import { type FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { parseUserDecimal, toInputText } from "../format.ts";
import { useOffline } from "../offline/connection.ts";
import { type Asset, type AssetCandidate, useCreateAsset, useUpdateAsset } from "../queries.ts";
import { ErrorAlert } from "./ErrorText.tsx";

type AssetType = Asset["type"];
type TaxClass = Asset["taxClass"];
type Frequency = 1 | 2 | 4 | 12;

const TYPES: AssetType[] = ["etf", "stock", "etc_etn", "bond", "crypto"];
const FREQUENCIES: Frequency[] = [1, 2, 4, 12];

export type AssetDialogSource =
  /** `searched`: the ISIN the user typed, when the security was found under another one. */
  | { kind: "candidate"; candidate: AssetCandidate; searched?: string }
  | { kind: "manual"; name: string }
  | { kind: "edit"; asset: Asset };

/**
 * Confirms a search result before it becomes an asset, creates one by hand, or corrects an
 * existing one. Type and tax class are proposed and editable (M1-T5); bonds need their fields.
 */
export function AssetDialog(props: {
  source: AssetDialogSource | null;
  onDone: (asset: Asset) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const create = useCreateAsset();
  const update = useUpdateAsset();
  const offline = useOffline();
  const src = props.source;

  const initial = (() => {
    if (!src) return null;
    if (src.kind === "candidate") {
      const c = src.candidate;
      return {
        name: c.name,
        type: c.type ?? "etf",
        taxClass: c.taxClass,
        currency: c.currency ?? "EUR",
        isins: c.isins.join(", "),
        ticker: c.ticker ?? "",
        maturityDate: c.maturityDate ?? "",
        couponRate: toInputText(c.couponRate),
        couponFrequency: c.couponFrequency as Frequency | null,
      };
    }
    if (src.kind === "manual") {
      const isIsin = /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(src.name.trim().toUpperCase());
      return {
        name: isIsin ? "" : src.name,
        type: "etf" as AssetType,
        taxClass: "standard" as TaxClass,
        currency: "EUR",
        isins: isIsin ? src.name.trim().toUpperCase() : "",
        ticker: "",
        maturityDate: "",
        couponRate: "",
        couponFrequency: 2 as Frequency | null,
      };
    }
    const a = src.asset;
    return {
      name: a.name,
      type: a.type,
      taxClass: a.taxClass,
      currency: a.currency,
      isins: a.isins.join(", "),
      ticker: a.ticker ?? "",
      maturityDate: a.maturityDate ?? "",
      couponRate: toInputText(a.couponRate),
      couponFrequency: (a.couponFrequency ?? 2) as Frequency | null,
    };
  })();

  const [form, setForm] = useState(initial);
  const [localError, setLocalError] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the source changes
  useEffect(() => {
    setForm(initial);
    setLocalError(null);
    create.reset();
    update.reset();
    const d = ref.current;
    if (!d) return;
    if (src && !d.open) d.showModal();
    if (!src && d.open) d.close();
  }, [src]);

  // Rendered in a portal: the dialog is often opened from inside another form (the movement form).
  if (!form || !src) return createPortal(<dialog ref={ref} className="modal" />, document.body);

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm({ ...form, [k]: v });
  const isBond = form.type === "bond";
  const bound = src.kind === "candidate" && src.candidate.provider !== null;
  const editing = src.kind === "edit";

  const submit = (e: FormEvent) => {
    e.preventDefault();
    // React events bubble through portals: keep this submit from reaching the outer form.
    e.stopPropagation();
    const isins = form.isins
      .split(/[\s,;]+/)
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    if (isins.some((i) => !/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(i))) {
      setLocalError(t("asset.invalidIsin"));
      return;
    }
    const couponRate = isBond ? parseUserDecimal(form.couponRate) : null;
    if (isBond && (couponRate === null || !form.maturityDate || form.couponFrequency === null)) {
      setLocalError(t("asset.bondFieldsRequired"));
      return;
    }
    setLocalError(null);
    const bond = {
      maturityDate: isBond ? form.maturityDate : null,
      couponRate,
      couponFrequency: isBond ? form.couponFrequency : null,
    };
    if (editing) {
      update.mutate(
        {
          id: src.asset.id,
          body: {
            type: form.type,
            name: form.name.trim(),
            isins,
            ticker: form.ticker.trim() || null,
            taxClass: form.taxClass,
            ...bond,
          },
        },
        { onSuccess: props.onDone },
      );
      return;
    }
    const c = src.kind === "candidate" ? src.candidate : null;
    create.mutate(
      {
        type: form.type,
        name: form.name.trim(),
        isins,
        ticker: form.ticker.trim() || null,
        exchange: c?.exchange ?? null,
        currency: form.currency.trim().toUpperCase(),
        taxClass: form.taxClass,
        ...bond,
        provider: c?.provider ?? null,
        priceKey: c?.priceKey ?? null,
      },
      { onSuccess: props.onDone },
    );
  };

  const busy = offline || create.isPending || update.isPending;
  const title = editing
    ? t("asset.editTitle")
    : bound
      ? t("asset.confirmTitle")
      : t("asset.manualTitle");

  return createPortal(
    <dialog
      ref={ref}
      className="modal"
      onCancel={props.onCancel}
      aria-labelledby="asset-title"
      style={{ maxWidth: 640 }}
    >
      <form className="card" onSubmit={submit}>
        <h2 id="asset-title" style={{ margin: 0, fontSize: "var(--fs-heading)" }}>
          {title}
        </h2>
        {src.kind === "candidate" && (
          <div className="notice">
            {bound
              ? t("asset.sourceFound", {
                  exchange: src.candidate.exchange ?? "",
                  provider: t(`asset.provider.${src.candidate.provider}`),
                })
              : t("asset.sourceNone")}
            {src.searched && (
              <>
                {" "}
                {t("asset.foundUnder", {
                  trading: src.candidate.isins[0] ?? "",
                  searched: src.searched,
                })}
              </>
            )}
          </div>
        )}
        {src.kind === "manual" && <div className="notice">{t("asset.manualNotice")}</div>}
        <div className="form-grid">
          <div className="field full">
            <label htmlFor="asset-name">{t("asset.name")}</label>
            <input
              id="asset-name"
              className="input-field"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              required
              maxLength={200}
            />
          </div>
          <div className="field">
            <label htmlFor="asset-type">{t("asset.type")}</label>
            <select
              id="asset-type"
              className="input-field"
              value={form.type}
              onChange={(e) => {
                const type = e.target.value as AssetType;
                setForm({ ...form, type, taxClass: type === "bond" ? form.taxClass : "standard" });
              }}
            >
              {TYPES.map((ty) => (
                <option key={ty} value={ty}>
                  {t(`asset.types.${ty}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="asset-tax">{t("asset.taxClass")}</label>
            {form.type === "crypto" ? (
              // One rate for every crypto-asset: nothing to choose.
              <select id="asset-tax" className="input-field" disabled value="crypto">
                <option value="crypto">{t("asset.taxClasses.crypto")}</option>
              </select>
            ) : (
              <select
                id="asset-tax"
                className="input-field"
                value={form.taxClass}
                onChange={(e) => set("taxClass", e.target.value as TaxClass)}
              >
                <option value="standard">{t("asset.taxClasses.standard")}</option>
                <option value="government">{t("asset.taxClasses.government")}</option>
              </select>
            )}
            <span className="hint">{t("asset.taxHint")}</span>
          </div>
          <div className="field">
            <label htmlFor="asset-isins">{t("asset.isins")}</label>
            <input
              id="asset-isins"
              className="input-field"
              value={form.isins}
              onChange={(e) => set("isins", e.target.value)}
              autoCapitalize="characters"
            />
            <span className="hint">{t("asset.isinsHint")}</span>
          </div>
          <div className="field">
            <label htmlFor="asset-ticker">{t("asset.ticker")}</label>
            <input
              id="asset-ticker"
              className="input-field"
              value={form.ticker}
              onChange={(e) => set("ticker", e.target.value)}
              maxLength={20}
            />
          </div>
          {!editing && !bound && (
            <div className="field">
              <label htmlFor="asset-currency">{t("asset.currency")}</label>
              <input
                id="asset-currency"
                className="input-field"
                value={form.currency}
                onChange={(e) => set("currency", e.target.value.toUpperCase())}
                pattern="[A-Za-z]{3}"
                maxLength={3}
                required
              />
            </div>
          )}
          {isBond && (
            <>
              <div className="field">
                <label htmlFor="asset-maturity">{t("asset.maturityDate")}</label>
                <input
                  id="asset-maturity"
                  type="date"
                  className="input-field"
                  value={form.maturityDate}
                  onChange={(e) => set("maturityDate", e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="asset-coupon">{t("asset.couponRate")}</label>
                <div className="input-unit">
                  <input
                    id="asset-coupon"
                    className="input-field num"
                    inputMode="decimal"
                    value={form.couponRate}
                    onChange={(e) => set("couponRate", e.target.value)}
                    required
                  />
                  <span className="unit">%</span>
                </div>
                <span className="hint">{t("asset.couponHint")}</span>
              </div>
              <div className="field">
                <label htmlFor="asset-frequency">{t("asset.couponFrequency")}</label>
                <select
                  id="asset-frequency"
                  className="input-field"
                  value={form.couponFrequency ?? ""}
                  onChange={(e) => set("couponFrequency", Number(e.target.value) as Frequency)}
                  required
                >
                  {form.couponFrequency === null && (
                    <option value="">{t("asset.chooseFrequency")}</option>
                  )}
                  {FREQUENCIES.map((f) => (
                    <option key={f} value={f}>
                      {t(`asset.frequencies.${f}`)}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
        </div>
        {localError && (
          <div className="alert" role="alert">
            {localError}
          </div>
        )}
        <ErrorAlert error={create.error ?? update.error} />
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={props.onCancel}>
            {t("common.cancel")}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {editing ? t("common.save") : t("asset.create")}
          </button>
        </div>
      </form>
    </dialog>,
    document.body,
  );
}

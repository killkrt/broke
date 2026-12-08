import { ISIN_PATTERN } from "@broke/domain";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiFailure } from "../api/client.ts";
import { formatBondPrice, formatPrice } from "../format.ts";
import { Icon } from "../icons.tsx";
import {
  type Asset,
  type AssetCandidate,
  getAsset,
  resolveAsset,
  useAssetSearch,
  useAssets,
} from "../queries.ts";
import { AssetDialog, type AssetDialogSource } from "./AssetDialog.tsx";
import { ErrorAlert } from "./ErrorText.tsx";
import { useDebounced } from "./useDebounced.ts";

export function assetLabel(a: Pick<Asset, "name" | "ticker" | "isins">): string {
  return [a.name, a.ticker, a.isins[0]].filter(Boolean).join(" · ");
}

/**
 * Picks the asset of a movement: the user's known assets first, then the providers' search
 * (ISIN, ticker or name), then creation by hand (design.md, transaction form).
 */
export function AssetPicker(props: {
  id: string;
  value: Asset | null;
  onChange: (asset: Asset | null) => void;
  invalid?: boolean;
  /** Types not offered (the plan leaves out bonds held directly). */
  excludeTypes?: readonly Asset["type"][];
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<AssetDialogSource | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const assets = useAssets();
  const debounced = useDebounced(query.trim(), 450);
  const remote = useAssetSearch(open ? debounced : "");

  const excluded = props.excludeTypes;
  const local = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!assets.data) return [];
    const offered = excluded ? assets.data.filter((a) => !excluded.includes(a.type)) : assets.data;
    if (!q) return offered.slice(0, 8);
    return offered
      .filter((a) => [a.name, a.ticker ?? "", ...a.isins].some((s) => s.toLowerCase().includes(q)))
      .slice(0, 8);
  }, [assets.data, query, excluded]);

  // Hide provider results for assets already listed above (also right after creating one).
  const remoteNew = (remote.data ?? []).filter(
    (c) =>
      !(c.type !== null && excluded?.includes(c.type)) &&
      !local.some(
        (a) =>
          a.id === c.existingAssetId ||
          (c.priceKey !== null && a.priceKey === c.priceKey) ||
          c.isins.some((i) => a.isins.includes(i)),
      ),
  );

  const choose = (asset: Asset) => {
    props.onChange(asset);
    setOpen(false);
    setQuery("");
  };

  const pickCandidate = async (c: AssetCandidate) => {
    setError(null);
    setBusy(true);
    try {
      if (c.existingAssetId !== null) {
        choose(await getAsset(c.existingAssetId));
        return;
      }
      let candidate = c;
      if (!c.provider && c.isins[0]) {
        try {
          candidate = await resolveAsset(c.isins[0]);
        } catch (e) {
          if (!(e instanceof ApiFailure && e.status === 404)) throw e;
        }
        if (candidate.existingAssetId !== null) {
          choose(await getAsset(candidate.existingAssetId));
          return;
        }
      }
      // A bond bought at issue is found under its trading ISIN; the one typed is kept with it.
      const typed = debounced.toUpperCase();
      const searched =
        ISIN_PATTERN.test(typed) && candidate.isins[0] !== typed && candidate.isins.includes(typed)
          ? typed
          : undefined;
      setDialog({ kind: "candidate", candidate, ...(searched ? { searched } : {}) });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  if (props.value && !open) {
    const a = props.value;
    return (
      <div className="input" style={{ minHeight: 46 }}>
        <span
          style={{
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          <b style={{ fontWeight: 500 }}>{a.name}</b>{" "}
          <span className="faint">{[a.ticker, a.isins[0]].filter(Boolean).join(" · ")}</span>
        </span>
        <button
          type="button"
          className="link"
          style={{ marginLeft: "auto" }}
          onClick={() => {
            setOpen(true);
            setQuery("");
          }}
        >
          {t("assetPicker.change")}
        </button>
      </div>
    );
  }

  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="input-unit">
        <input
          id={props.id}
          className="input-field"
          placeholder={t("assetPicker.placeholder")}
          value={query}
          aria-invalid={props.invalid ?? false}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
        />
        <span className="unit">
          <Icon name="search" />
        </span>
      </div>
      {open && (
        <div className="card" style={{ padding: "8px 16px", background: "var(--surface-2)" }}>
          <div className="list" role="listbox" aria-label={t("assetPicker.results")}>
            {local.map((a) => (
              <button
                type="button"
                role="option"
                aria-selected={false}
                key={`a${a.id}`}
                className="list-row"
                style={{ background: "none", border: 0, textAlign: "left", width: "100%" }}
                onClick={() => choose(a)}
              >
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span className="asset-name" style={{ display: "block" }}>
                    {a.name}
                  </span>
                  <span className="faint" style={{ fontSize: "var(--fs-small)" }}>
                    {[a.ticker, a.isins[0], t(`asset.types.${a.type}`)].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="chip">{t("assetPicker.known")}</span>
              </button>
            ))}
            {remoteNew.map((c) => (
              <button
                type="button"
                role="option"
                aria-selected={false}
                key={`c${c.isins[0] ?? ""}${c.priceKey ?? c.name}`}
                className="list-row"
                style={{ background: "none", border: 0, textAlign: "left", width: "100%" }}
                disabled={busy}
                onClick={() => void pickCandidate(c)}
              >
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span className="asset-name" style={{ display: "block" }}>
                    {c.name}
                  </span>
                  <span className="faint" style={{ fontSize: "var(--fs-small)" }}>
                    {[c.ticker, c.isins[0], c.exchange, c.type ? t(`asset.types.${c.type}`) : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {c.lastPrice && (
                  <span className="num muted">
                    {c.type === "bond"
                      ? formatBondPrice(c.lastPrice)
                      : formatPrice(c.lastPrice, c.currency ?? "EUR")}
                  </span>
                )}
              </button>
            ))}
            {debounced.length >= 2 && remote.isFetching && (
              <div className="list-row faint">{t("assetPicker.searching")}</div>
            )}
            {debounced.length >= 2 &&
              remote.isSuccess &&
              remoteNew.length === 0 &&
              local.length === 0 && (
                <div className="list-row faint">{t("assetPicker.noResults")}</div>
              )}
            {remote.isError && (
              <div className="list-row">
                <ErrorAlert error={remote.error} />
              </div>
            )}
          </div>
          <ErrorAlert error={error} />
          <div className="row" style={{ padding: "8px 0" }}>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setDialog({ kind: "manual", name: query })}
            >
              <Icon name="plus" />
              {t("assetPicker.createManual")}
            </button>
            <div className="spacer" />
            {props.value && (
              <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
                {t("common.cancel")}
              </button>
            )}
          </div>
        </div>
      )}
      <span className="hint">{t("assetPicker.hint")}</span>
      <AssetDialog
        source={dialog}
        onCancel={() => setDialog(null)}
        onDone={(asset) => {
          setDialog(null);
          choose(asset);
        }}
      />
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useOffline } from "../offline/connection.ts";
import {
  type Benchmark,
  type BenchmarkBody,
  useBenchmark,
  useBenchmarkSearch,
  useSetBenchmark,
} from "../queries.ts";
import { ErrorAlert } from "./ErrorText.tsx";
import { useDebounced } from "./useDebounced.ts";

/** Picks what to compare the return with: a ready-made index, or one found by search. */
export function BenchmarkDialog(props: {
  portfolioId: number | null;
  /** Of the portfolio, or of the Total. */
  name: string;
  current: Benchmark | null;
  onClose: () => void;
  onChosen: () => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const debounced = useDebounced(query.trim(), 450);
  const presets = useBenchmark(props.portfolioId).data?.presets ?? [];
  const found = useBenchmarkSearch(debounced);
  const save = useSetBenchmark(props.portfolioId);
  const offline = useOffline();
  const busy = offline || save.isPending;
  useEffect(() => ref.current?.showModal(), []);

  const choose = (body: BenchmarkBody | null) =>
    save.mutate(body, { onSuccess: body === null ? props.onClose : props.onChosen });
  const row = (key: string, name: string, meta: string, body: BenchmarkBody) => (
    <button
      key={key}
      type="button"
      className="list-row list-button"
      disabled={busy}
      onClick={() => choose(body)}
    >
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="asset-name" style={{ display: "block" }}>
          {name}
        </span>
        <span className="faint" style={{ fontSize: "var(--fs-small)" }}>
          {meta}
        </span>
      </span>
    </button>
  );
  const searching = query.trim().length >= 2;

  return (
    <dialog ref={ref} className="modal" onClose={props.onClose} aria-labelledby="benchmark-title">
      <div className="card">
        <h2 id="benchmark-title" style={{ margin: 0, fontSize: "var(--fs-heading)" }}>
          {t("benchmark.title")}
        </h2>
        <p className="faint" style={{ margin: 0, fontSize: "var(--fs-small)" }}>
          {t("benchmark.hint", { name: props.name })}
        </p>
        <input
          className="input-field"
          aria-label={t("benchmark.search")}
          placeholder={t("benchmark.placeholder")}
          value={query}
          autoComplete="off"
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="list bench-list">
          {searching ? (
            <>
              {found.data?.map((c) =>
                row(
                  `${c.kind}${c.assetId ?? c.entityValue ?? c.isin}`,
                  c.name,
                  [
                    c.kind === "index" ? t("benchmark.index") : null,
                    c.ticker,
                    c.isin,
                    c.type ? t(`asset.types.${c.type}`) : null,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                  c.assetId !== null
                    ? { assetId: c.assetId }
                    : c.entityValue !== null
                      ? { index: c.entityValue }
                      : { isin: c.isin ?? "" },
                ),
              )}
              {found.isFetching && <div className="list-row faint">{t("benchmark.searching")}</div>}
              {found.data?.length === 0 && (
                <div className="list-row faint">{t("benchmark.noResults")}</div>
              )}
              <ErrorAlert error={found.error} />
            </>
          ) : (
            <>
              <div className="faint" style={{ fontSize: "var(--fs-small)" }}>
                {t("benchmark.presets")}
              </div>
              {presets.map((p) =>
                row(
                  p.entityValue,
                  p.name,
                  t(p.dividends ? "benchmark.withDividends" : "benchmark.priceOnly"),
                  { index: p.entityValue },
                ),
              )}
            </>
          )}
        </div>
        {save.isPending && <span className="faint">{t("benchmark.saving")}</span>}
        <ErrorAlert error={save.error} />
        <div className="row" style={{ justifyContent: "flex-end" }}>
          {props.current && (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => choose(null)}
            >
              {t("benchmark.remove")}
            </button>
          )}
          <button type="button" className="btn" onClick={props.onClose}>
            {t("common.cancel")}
          </button>
        </div>
      </div>
    </dialog>
  );
}

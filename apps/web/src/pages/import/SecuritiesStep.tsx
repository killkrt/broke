import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AssetDialog } from "../../components/AssetDialog.tsx";
import { AssetPicker } from "../../components/AssetPicker.tsx";
import { ErrorAlert } from "../../components/ErrorText.tsx";
import {
  type Asset,
  type AssetCandidate,
  type AssetCreateBody,
  createAssetQuietly,
  type ImportPreview,
  type ImportRequest,
  type ImportSecurity,
  resolveAssets,
  useAssets,
  useInvalidateAll,
  usePortfolios,
} from "../../queries.ts";
import { sameByName } from "./names.ts";

type Choices = NonNullable<ImportRequest["securities"]>;

const ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/;
/** As many as the server resolves at once. */
const CHUNK = 10;

/**
 * What a security of the file is looked up by: its ISIN, else its symbol (a crypto-asset such as
 * BTC, which has none).
 */
function lookupId(s: ImportSecurity): string | null {
  if (s.isin && ISIN.test(s.isin)) return s.isin;
  return s.ticker ? `ticker:${s.ticker}` : null;
}

/** The sources call bonds in German or in codes: the broker's name is better. */
function named(c: AssetCandidate, fileName: string | null): AssetCandidate {
  return c.type === "bond" && fileName ? { ...c, name: fileName } : c;
}

/** A candidate that can be created without asking anything. */
function complete(c: AssetCandidate, fileName: string | null): AssetCreateBody | null {
  if (!c.type || !c.currency || !c.provider || !c.priceKey) return null;
  if (
    c.type === "bond" &&
    (c.maturityDate === null || c.couponRate === null || c.couponFrequency === null)
  ) {
    return null;
  }
  return { ...named(c, fileName), type: c.type, currency: c.currency };
}

/** Step 3: every security of the file is one of broke's, is created, or is left out. */
export function SecuritiesStep(props: {
  preview: ImportPreview | null;
  error: unknown;
  choices: Choices;
  onChange: (next: Choices) => void;
  /** New securities: the movements to import are chosen again. */
  onCreated: () => void;
  onNext: () => void;
}) {
  const { t } = useTranslation();
  const portfolios = usePortfolios();
  const assets = useAssets();
  const invalidate = useInvalidateAll();
  const [found, setFound] = useState<ReadonlyMap<string, AssetCandidate | null>>(new Map());
  const [looking, setLooking] = useState(false);
  const [lookError, setLookError] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState(0);
  const [dialog, setDialog] = useState<{ key: string; candidate: AssetCandidate } | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const started = useRef(new Set<string>());

  const securities = props.preview?.securities ?? [];
  const missing = securities.filter((s) => s.assetId === null && !s.skipped);
  const toLook = missing.map(lookupId).filter((i): i is string => i !== null && !found.has(i));

  const look = useCallback(async (ids: readonly string[]) => {
    setLooking(true);
    setLookError(false);
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK);
      try {
        const answers = await resolveAssets(
          chunk.filter((id) => !id.startsWith("ticker:")),
          chunk.filter((id) => id.startsWith("ticker:")).map((id) => id.slice("ticker:".length)),
        );
        setFound(
          (m) =>
            new Map([
              ...m,
              ...answers.map((a) => [a.isin ?? `ticker:${a.ticker}`, a.candidate] as const),
            ]),
        );
      } catch {
        for (const id of ids.slice(i)) started.current.delete(id);
        setLookError(true);
        break;
      }
    }
    setLooking(false);
  }, []);

  // Once per security: what was asked is not asked again until the user retries.
  const pendingKey = toLook.join(",");
  useEffect(() => {
    const todo = pendingKey.split(",").filter((i) => i && !started.current.has(i));
    if (todo.length === 0 || looking || lookError) return;
    for (const i of todo) started.current.add(i);
    void look(todo);
  }, [pendingKey, looking, lookError, look]);

  const set = (key: string, patch: Choices[string]) =>
    props.onChange({ ...props.choices, [key]: { ...props.choices[key], ...patch } });

  const candidateOf = (s: ImportSecurity) => {
    const id = lookupId(s);
    return id ? found.get(id) : undefined;
  };

  const creatable = missing.flatMap((s) => {
    const c = candidateOf(s);
    const body = c && c.existingAssetId === null ? complete(c, s.name) : null;
    return body ? [{ key: s.key, body }] : [];
  });

  // A security of broke found under another ISIN needs no creation.
  const same = missing.flatMap((s) => {
    const id = candidateOf(s)?.existingAssetId;
    return id ? [{ key: s.key, id }] : [];
  });
  const sameKey = JSON.stringify(same);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the list changes
  useEffect(() => {
    if (same.length === 0) return;
    const next = { ...props.choices };
    for (const { key, id } of same) next[key] = { ...next[key], assetId: id };
    props.onChange(next);
  }, [sameKey]);

  const createAll = async () => {
    setFailed(0);
    setProgress({ done: 0, total: creatable.length });
    let errors = 0;
    for (const [i, { body }] of creatable.entries()) {
      try {
        await createAssetQuietly(body);
      } catch {
        errors++;
      }
      setProgress({ done: i + 1, total: creatable.length });
    }
    setProgress(null);
    setFailed(errors);
    props.onCreated();
    invalidate();
  };

  if (!props.preview) {
    return props.error ? (
      <ErrorAlert error={props.error} />
    ) : (
      <div className="faint">{t("app.loading")}</div>
    );
  }

  const assetOf = (id: number | null): Asset | null =>
    assets.data?.find((a) => a.id === id) ?? null;
  const several = (portfolios.data?.length ?? 0) > 1;
  // Those that need something from the user come first.
  const ordered = [...securities].sort(
    (a, b) => Number(a.assetId !== null) - Number(b.assetId !== null),
  );

  const status = (s: ImportSecurity) => {
    if (s.skipped) return <span className="chip">{t("import.skipped")}</span>;
    if (s.assetId !== null) {
      return (
        <span className="muted">
          {s.assetName}
          {s.matchedBy && s.matchedBy !== "isin" && (
            <span className="faint"> · {t(`import.matched.${s.matchedBy}`)}</span>
          )}
        </span>
      );
    }
    if (picking === s.key) return null;
    const c = candidateOf(s);
    if (c) {
      const ready = complete(c, s.name) !== null;
      return (
        <span className="row">
          <span className="muted">{named(c, s.name).name}</span>
          {ready ? (
            <span className="chip">{t("import.willCreate")}</span>
          ) : (
            <button
              type="button"
              className="btn"
              onClick={() => setDialog({ key: s.key, candidate: named(c, s.name) })}
            >
              {t("import.complete")}
            </button>
          )}
        </span>
      );
    }
    const id = lookupId(s);
    if (id && !found.has(id) && (looking || !lookError)) {
      return <span className="faint">…</span>;
    }
    const twin = sameByName(
      s.name,
      securities.filter((o) => o.key !== s.key && o.assetId !== null),
    );
    return (
      <span className="stack" style={{ gap: 6, justifyItems: "start" }}>
        <span className="muted">{t("import.notFound")}</span>
        {twin?.assetId && (
          <>
            <button
              type="button"
              className="btn"
              onClick={() => set(s.key, { assetId: twin.assetId })}
            >
              {t("import.sameAs", { name: twin.assetName ?? twin.name })}
            </button>
            <span className="hint">{t("import.sameAsHint")}</span>
          </>
        )}
      </span>
    );
  };

  return (
    <section className="card stack">
      <h2 className="card-title">{t("import.securitiesTitle")}</h2>
      <p className="muted" role="status">
        {looking
          ? t("import.looking", { done: found.size, total: found.size + toLook.length })
          : progress
            ? t("import.creating", progress)
            : missing.length === 0
              ? t("import.securitiesDone")
              : t("import.securitiesMissing", { count: missing.length })}
      </p>
      {lookError && (
        <div className="alert row" role="alert">
          {t("import.lookFailed")}
          <button type="button" className="btn" onClick={() => setLookError(false)}>
            {t("import.retry")}
          </button>
        </div>
      )}
      {failed > 0 && (
        <div className="alert" role="alert">
          {t("import.createFailed", { count: failed })}
        </div>
      )}
      {creatable.length > 0 && (
        <div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={looking || progress !== null}
            onClick={() => void createAll()}
          >
            {t("import.createAll", { count: creatable.length })}
          </button>
        </div>
      )}
      <div className="list">
        {ordered.map((s) => (
          <div className="list-row import-security" key={s.key} data-key={s.key}>
            <div className="import-security-name">
              <div className="asset-name">{s.name ?? s.ticker ?? s.key}</div>
              <div className="faint">
                {[s.isin, s.ticker].filter(Boolean).join(" · ")}
                {" · "}
                {t("import.movementsFound", { count: s.movementCount })}
              </div>
            </div>
            <div className="import-security-status">
              {status(s)}
              {picking === s.key && (
                <AssetPicker
                  id={`pick-${s.key}`}
                  value={assetOf(s.assetId)}
                  onChange={(a) => {
                    setPicking(null);
                    if (a) set(s.key, { assetId: a.id, skip: false });
                  }}
                />
              )}
            </div>
            <div className="row import-security-actions">
              {several && !s.skipped && s.assetId !== null && (
                <select
                  className="input-field"
                  aria-label={t("import.portfolio")}
                  value={s.portfolioId}
                  onChange={(e) => set(s.key, { portfolioId: Number(e.target.value) })}
                >
                  {portfolios.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
              {!s.skipped && picking !== s.key && (
                <button type="button" className="link" onClick={() => setPicking(s.key)}>
                  {s.assetId === null ? t("import.pick") : t("import.change")}
                </button>
              )}
              {picking === s.key && (
                <button type="button" className="link" onClick={() => setPicking(null)}>
                  {t("common.cancel")}
                </button>
              )}
              <button
                type="button"
                className="link"
                onClick={() => set(s.key, { skip: !s.skipped })}
              >
                {s.skipped ? t("import.unskip") : t("import.skip")}
              </button>
            </div>
          </div>
        ))}
      </div>
      {!looking && creatable.length > 0 && (
        <div className="notice">{t("import.addFirst", { count: creatable.length })}</div>
      )}
      {!looking && creatable.length === 0 && missing.length > 0 && (
        <div className="notice">{t("import.unresolvedNotice", { count: missing.length })}</div>
      )}
      <div className="row">
        <button
          type="button"
          // One primary button at a time: adding the securities comes first.
          className={creatable.length > 0 ? "btn" : "btn btn-primary"}
          disabled={looking || progress !== null}
          onClick={props.onNext}
        >
          {t("import.next")}
        </button>
      </div>
      <AssetDialog
        source={dialog ? { kind: "candidate", candidate: dialog.candidate } : null}
        onCancel={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          props.onCreated();
        }}
      />
    </section>
  );
}

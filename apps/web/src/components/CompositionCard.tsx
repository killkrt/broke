import { dec } from "@broke/domain";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { countryName, formatDate, formatPercent } from "../format.ts";
import {
  type Asset,
  type AssetComposition,
  useAssetComposition,
  useSetAssetClass,
} from "../queries.ts";
import { Editing } from "./Editing.tsx";
import { ErrorAlert } from "./ErrorText.tsx";

const CLASSES = ["equity", "bond", "commodity", "crypto", "cash", "other"] as const;
type AssetClass = (typeof CLASSES)[number];

/** Percent of the security (25 is 25%) as the app writes a share. */
const pct = (percent: string) => formatPercent(dec(percent).div(100).toString());

/** Largest first, "other" last: it is what is left. */
const otherLast = <T extends { key: string }>(list: readonly T[]) =>
  [...list].sort((a, b) => Number(a.key === "other") - Number(b.key === "other"));

const COLORS = 6;
const color = (i: number) => `var(--series-${Math.min(i, COLORS - 1) + 1})`;

/**
 * What a security is made of: classes, areas with their countries, sectors (design.md, position
 * page); and the class the user chooses for it, which every allocation follows.
 */
export function CompositionCard({ asset }: { asset: Asset }) {
  const { t } = useTranslation();
  const q = useAssetComposition(asset.id);
  const set = useSetAssetClass(asset.id);
  const [open, setOpen] = useState<string | null>(null);
  const c = q.data;
  const title = t("composition.title");

  const empty = (() => {
    if (!c) return null;
    if (asset.type === "etc_etn" || asset.type === "crypto") return t("composition.notPublished");
    if (asset.type !== "etf") return null;
    if (c.classes.length > 0 || c.areas.length > 0 || c.sectors.length > 0) return null;
    return t(c.asked ? "composition.unknown" : "composition.notYet");
  })();

  return (
    <section className="card" aria-label={title}>
      <div className="card-head">
        <h2>{title}</h2>
      </div>
      {c?.asOf && (
        <p className="faint composition-date">
          {t("composition.asOf", { date: formatDate(c.asOf) })}
        </p>
      )}
      <ErrorAlert error={q.error ?? set.error} shown={c !== undefined} />
      {c && (
        <div className="composition">
          <Editing>
            <div className="field composition-choice">
              <label htmlFor="composition-class">{t("composition.choiceLabel")}</label>
              <select
                id="composition-class"
                className="input-field"
                value={c.choice ?? ""}
                onChange={(e) => set.mutate((e.target.value || null) as AssetClass | null)}
              >
                <option value="">{t("composition.automatic")}</option>
                {CLASSES.map((k) => (
                  <option key={k} value={k}>
                    {t(`allocation.classes.${k}`)}
                  </option>
                ))}
              </select>
              <span className="hint">
                {t(
                  c.choice
                    ? "composition.chosenHint"
                    : `composition.source.${c.classSource ?? "none"}`,
                )}
              </span>
            </div>
          </Editing>

          {c.classes.length > 0 && <ClassBlock classes={c.classes} />}

          {c.areas.length > 0 && (
            <div className="composition-block">
              <h3>{t("composition.areas")}</h3>
              <div className="alloc-list">
                {otherLast(c.areas).map((a) => {
                  const expanded = open === a.key;
                  return (
                    <div key={a.key}>
                      {a.countries.length > 0 ? (
                        <button
                          type="button"
                          className="alloc-row composition-toggle"
                          aria-expanded={expanded}
                          onClick={() => setOpen(expanded ? null : a.key)}
                        >
                          <i className={expanded ? "open" : undefined} />
                          <span className="alloc-name">{t(`allocation.areas.${a.key}`)}</span>
                          <span />
                          <span className="num alloc-share">{pct(a.percent)}</span>
                        </button>
                      ) : (
                        <div className="alloc-row">
                          <i />
                          <span className="alloc-name">{t(`allocation.areas.${a.key}`)}</span>
                          <span />
                          <span className="num alloc-share">{pct(a.percent)}</span>
                        </div>
                      )}
                      {expanded &&
                        a.countries.map((k) => (
                          <div key={k.key} className="alloc-row alloc-sub">
                            <i />
                            <span className="alloc-name">{countryName(k.key)}</span>
                            <span />
                            <span className="num alloc-share">{pct(k.percent)}</span>
                          </div>
                        ))}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {c.sectors.length > 0 && (
            <div className="composition-block">
              <h3>{t("composition.sectors")}</h3>
              <div className="composition-bars">
                {otherLast(c.sectors).map((s) => (
                  <div key={s.key} className="composition-bar">
                    <span className="alloc-name">{t(`composition.sectorNames.${s.key}`)}</span>
                    <span className="num alloc-share">{pct(s.percent)}</span>
                    <span className="composition-track">
                      <span style={{ width: `${Math.min(100, Number(s.percent))}%` }} />
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {empty && <p className="muted composition-empty">{empty}</p>}
        </div>
      )}
    </section>
  );
}

function ClassBlock({ classes }: { classes: AssetComposition["classes"] }) {
  const { t } = useTranslation();
  const list = otherLast(classes);
  return (
    <div className="composition-block">
      <h3>{t("composition.classes")}</h3>
      <div
        className="composition-stack"
        role="img"
        aria-label={list
          .map((k) => `${t(`allocation.classes.${k.key}`)} ${pct(k.percent)}`)
          .join(", ")}
      >
        {/* Lengths only: a float is enough. */}
        {list.map((k, i) => (
          <span key={k.key} style={{ width: `${Number(k.percent)}%`, background: color(i) }} />
        ))}
      </div>
      <div className="alloc-list">
        {list.map((k, i) => (
          <div key={k.key} className="alloc-row">
            <i style={{ background: color(i) }} />
            <span className="alloc-name">{t(`allocation.classes.${k.key}`)}</span>
            <span />
            <span className="num alloc-share">{pct(k.percent)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

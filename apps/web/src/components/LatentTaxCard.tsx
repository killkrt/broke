import { dec } from "@broke/domain";
import { useTranslation } from "react-i18next";
import { formatEuro } from "../format.ts";
import type { Overview } from "../queries.ts";
import { EstimateTag } from "./CalendarRow.tsx";

/** Estimated tax on unrealised gains; it must look like an estimate (design.md). */
export function LatentTaxCard({ data }: { data: Overview }) {
  const { t } = useTranslation();
  const rows = data.positions
    .filter((p) => !dec(p.latentTax).isZero())
    .sort((a, b) => dec(b.latentTax).comparedTo(dec(a.latentTax)));
  return (
    <section className="card" aria-label={t("latentTax.title")}>
      <div className="card-head">
        <h2>{t("latentTax.title")}</h2>
        <EstimateTag />
      </div>
      <div className="estimate">
        <div className="num" style={{ fontSize: 24, fontWeight: 500 }}>
          ≈ {formatEuro(data.latentTax)}
        </div>
        <div className="faint" style={{ fontSize: 13, marginTop: 4 }}>
          {t("latentTax.hint")}
        </div>
      </div>
      {rows.length > 0 && (
        <details style={{ marginTop: 12 }}>
          <summary className="muted" style={{ cursor: "pointer" }}>
            {t("latentTax.detail", { count: rows.length })}
          </summary>
          <div className="list">
            {rows.map((p) => (
              <div key={p.assetId} className="summary-row">
                <span className="alloc-name">{p.ticker ?? p.name}</span>
                <span className="num muted" style={{ whiteSpace: "nowrap" }}>
                  ≈ {formatEuro(p.latentTax)}
                </span>
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}

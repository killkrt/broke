import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { usePortfolios } from "../queries.ts";

/** The portfolio of an analysis page, kept in the address (`?portafoglio=`); null for the Total. */
export function usePortfolioParam(): [number | null, (id: number | null) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get("portafoglio");
  const id = raw !== null && /^[1-9]\d*$/.test(raw) ? Number(raw) : null;
  return [
    id,
    (next) => setParams(next === null ? {} : { portafoglio: String(next) }, { replace: true }),
  ];
}

export function PortfolioSelect(props: {
  value: number | null;
  onChange: (id: number | null) => void;
}) {
  const { t } = useTranslation();
  const portfolios = usePortfolios();
  return (
    <label className="select">
      {t("movements.portfolio")}
      <select
        aria-label={t("movements.portfolio")}
        style={{ border: 0, background: "transparent", fontWeight: 500 }}
        value={props.value ?? ""}
        onChange={(e) => props.onChange(e.target.value ? Number(e.target.value) : null)}
      >
        <option value="">{t("nav.total")}</option>
        {portfolios.data?.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
}

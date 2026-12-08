import { useTranslation } from "react-i18next";
import { AllocationView, type Grouping, isGrouping } from "../components/AllocationView.tsx";
import { ErrorAlert } from "../components/ErrorText.tsx";
import { PortfolioSelect, usePortfolioParam } from "../components/PortfolioSelect.tsx";
import { usePreference } from "../components/usePreference.ts";
import { useAllocation } from "../queries.ts";
import { TopBar } from "../Shell.tsx";

export function AllocationPage() {
  const { t } = useTranslation();
  const [portfolioId, setPortfolioId] = usePortfolioParam();
  const [by, setBy] = usePreference<Grouping>("broke.allocation", "class", isGrouping);
  const q = useAllocation(portfolioId);
  return (
    <>
      <TopBar title={t("allocation.title")} />
      <div className="filters">
        <PortfolioSelect value={portfolioId} onChange={setPortfolioId} />
      </div>
      <ErrorAlert error={q.error} shown={q.data !== undefined} />
      {q.data && (
        <section className="card" aria-label={t("allocation.title")}>
          <AllocationView data={q.data} by={by} onBy={setBy} portfolioId={portfolioId} />
        </section>
      )}
    </>
  );
}

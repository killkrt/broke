import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { setUnauthenticatedHandler } from "./api/client.ts";
import { ME_KEY, useMe } from "./auth.ts";
import { ErrorAlert } from "./components/ErrorText.tsx";
import { AllocationPage } from "./pages/AllocationPage.tsx";
import { AnalysisPage } from "./pages/AnalysisPage.tsx";
import { CalendarPage } from "./pages/CalendarPage.tsx";
import { CashAccountPage } from "./pages/CashAccountPage.tsx";
import { CashFormPage } from "./pages/CashFormPage.tsx";
import { CashPage } from "./pages/CashPage.tsx";
import { GoalFormPage } from "./pages/GoalFormPage.tsx";
import { ImportPage } from "./pages/import/ImportPage.tsx";
import { LoginPage } from "./pages/LoginPage.tsx";
import { MovementFormPage } from "./pages/MovementFormPage.tsx";
import { MovementsPage } from "./pages/MovementsPage.tsx";
import { OverviewPage } from "./pages/OverviewPage.tsx";
import { PortfoliosPage } from "./pages/PortfoliosPage.tsx";
import { PositionPage } from "./pages/PositionPage.tsx";
import { SettingsPage } from "./pages/SettingsPage.tsx";
import { StatisticsPage } from "./pages/StatisticsPage.tsx";
import { TaxesPage } from "./pages/TaxesPage.tsx";
import { Shell } from "./Shell.tsx";

export function App() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const me = useMe();

  useEffect(() => {
    setUnauthenticatedHandler(() => client.setQueryData(ME_KEY, null));
  }, [client]);

  if (me.isPending) return <div className="splash">{t("app.loading")}</div>;
  if (me.isError && me.data === undefined) {
    return (
      <div className="splash">
        <div className="empty" style={{ justifyItems: "center" }}>
          <ErrorAlert error={me.error} />
          <button type="button" className="btn" onClick={() => void me.refetch()}>
            {t("connection.retry")}
          </button>
        </div>
      </div>
    );
  }
  if (!me.data) return <LoginPage />;

  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<OverviewPage key="total" />} />
          <Route path="portafogli/:id" element={<OverviewPage />} />
          <Route path="portafogli" element={<PortfoliosPage />} />
          <Route path="liquidita" element={<CashPage />} />
          <Route path="liquidita/conti/nuovo" element={<CashFormPage kind="account" />} />
          <Route path="liquidita/conti/:id" element={<CashAccountPage />} />
          <Route path="liquidita/correzione" element={<CashFormPage kind="correction" />} />
          <Route path="liquidita/trasferimento" element={<CashFormPage kind="transfer" />} />
          <Route path="liquidita/obiettivi/:id" element={<GoalFormPage />} />
          <Route path="movimenti" element={<MovementsPage />} />
          <Route path="movimenti/nuovo" element={<MovementFormPage key="new" />} />
          <Route path="movimenti/:id" element={<MovementFormPage />} />
          <Route path="posizioni/:assetId" element={<PositionPage />} />
          <Route path="allocazione" element={<AllocationPage />} />
          <Route path="statistiche" element={<StatisticsPage />} />
          <Route path="calendario" element={<CalendarPage />} />
          <Route path="analisi" element={<AnalysisPage />} />
          <Route path="tasse" element={<TaxesPage />} />
          <Route path="importa" element={<ImportPage />} />
          <Route path="impostazioni" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

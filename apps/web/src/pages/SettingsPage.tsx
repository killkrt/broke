import { useTranslation } from "react-i18next";
import { useMe } from "../auth.ts";
import { Editing, EditLink } from "../components/Editing.tsx";
import { AccountCard } from "../components/settings/AccountCard.tsx";
import { AppearanceCard } from "../components/settings/AppearanceCard.tsx";
import { BackupCard } from "../components/settings/BackupCard.tsx";
import { UsersCard } from "../components/settings/UsersCard.tsx";
import { saveMovements } from "../export.ts";
import { Icon } from "../icons.tsx";
import { usePlansOf } from "../planLinkQueries.ts";
import { useAssets, useMovements, usePortfolios, useSystemStatus } from "../queries.ts";
import { TopBar } from "../Shell.tsx";

/** Own account, this device's theme and data; accounts of the server and backups for administrators. */
export function SettingsPage() {
  const { t } = useTranslation();
  const me = useMe();
  const movements = useMovements();
  const assets = useAssets();
  const system = useSystemStatus();
  const portfolios = usePortfolios();
  const plans = usePlansOf((portfolios.data ?? []).map((p) => p.id));
  return (
    <>
      <TopBar title={t("nav.settings")} hideNew />
      <div className="stack settings">
        <AccountCard />
        <AppearanceCard />
        <section className="card stack">
          <div className="card-head" style={{ margin: 0 }}>
            <h2>{t("export.title")}</h2>
          </div>
          <p className="muted">{t("export.hint")}</p>
          <div className="row">
            <button
              type="button"
              className="btn"
              disabled={!movements.data?.length || !assets.data}
              onClick={() =>
                saveMovements(movements.data ?? [], assets.data ?? [], t, plans.created)
              }
            >
              <Icon name="download" />
              {t("export.all")}
            </button>
            <EditLink to="/importa" className="btn">
              <Icon name="upload" />
              {t("nav.import")}
            </EditLink>
          </div>
        </section>
        {me.data?.isAdmin && (
          <Editing>
            <UsersCard />
            <BackupCard />
          </Editing>
        )}
        {system.data && (
          <p className="faint">{t("settings.version", { version: system.data.version })}</p>
        )}
      </div>
    </>
  );
}

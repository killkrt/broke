import { useTranslation } from "react-i18next";
import { useCash } from "../cashQueries.ts";
import { BigValue } from "../components/Amounts.tsx";
import { AccountRow, LockedBar, Swatch } from "../components/cash/AccountRow.tsx";
import { CashChartCard } from "../components/cash/CashChartCard.tsx";
import { GoalsCard } from "../components/cash/GoalsCard.tsx";
import { NetWorthCard } from "../components/cash/NetWorthCard.tsx";
import { NetWorthChartCard } from "../components/cash/NetWorthChartCard.tsx";
import { EditLink } from "../components/Editing.tsx";
import { ErrorAlert } from "../components/ErrorText.tsx";
import { InfoTip } from "../components/InfoTip.tsx";
import { formatEuro } from "../format.ts";
import { Icon } from "../icons.tsx";
import { TopBar } from "../Shell.tsx";

/** Liquidità (design.md "Screen inventory"): cash, accounts, goals and net worth. */
export function CashPage() {
  const { t } = useTranslation();
  const q = useCash();
  const data = q.data;
  const empty = data !== undefined && data.accounts.length === 0;

  return (
    <>
      <TopBar title={t("cash.title")} hideNew>
        {data && data.accounts.length > 1 && (
          <EditLink to="/liquidita/trasferimento" className="btn hide-phone">
            <Icon name="move" />
            {t("cash.transfer")}
          </EditLink>
        )}
        <EditLink to="/liquidita/conti/nuovo" className="btn btn-primary">
          <Icon name="plus" />
          {t("cash.newAccountShort")}
        </EditLink>
      </TopBar>
      <ErrorAlert error={q.error} shown={data !== undefined} />
      {!data && !q.error && <div className="card" aria-busy="true" style={{ height: 240 }} />}
      {empty && (
        <section className="card">
          <div className="empty">
            <p style={{ margin: 0 }}>{t("cash.empty")}</p>
            <EditLink className="btn btn-primary" to="/liquidita/conti/nuovo">
              {t("cash.addFirst")}
            </EditLink>
          </div>
        </section>
      )}
      {data && !empty && (
        <div className="grid">
          <div className="col">
            <section className="card" aria-label={t("cash.title")}>
              <div className="muted" style={{ marginBottom: 8 }}>
                {t("cash.total")} <InfoTip label={t("cash.total")} text={t("cash.totalInfo")} />
              </div>
              <BigValue value={data.cash} />
              <LockedBar locked={data.locked} available={data.available} big />
              <div className="kpis">
                <div>
                  <div className="kpi-label">
                    <Swatch part="locked" />
                    {t("cash.locked")}{" "}
                    <InfoTip label={t("cash.locked")} text={t("cash.lockedInfo")} />
                  </div>
                  <div className="kpi-value num">{formatEuro(data.locked)}</div>
                </div>
                <div>
                  <div className="kpi-label">
                    <Swatch part="free" />
                    {t("cash.available")}{" "}
                    <InfoTip label={t("cash.available")} text={t("cash.availableInfo")} />
                  </div>
                  <div className={`kpi-value num ${Number(data.available) < 0 ? "loss" : ""}`}>
                    {formatEuro(data.available)}
                  </div>
                </div>
              </div>
            </section>
            <CashChartCard accountId={null} accounts={data.accounts} />
            <NetWorthChartCard />
            <section className="card" aria-label={t("cash.accounts")}>
              <div className="card-head">
                <h2>{t("cash.accounts")}</h2>
                <span className="chip">{data.accounts.length}</span>
              </div>
              <div className="list">
                {data.accounts.map((a) => (
                  <AccountRow key={a.id} account={a} />
                ))}
              </div>
              {data.accounts.length > 1 && (
                <div className="show-phone" style={{ marginTop: 12 }}>
                  <EditLink to="/liquidita/trasferimento" className="btn">
                    <Icon name="move" />
                    {t("cash.transfer")}
                  </EditLink>
                </div>
              )}
            </section>
            <GoalsCard cash={data} />
          </div>
          <div className="col side-cards">
            <NetWorthCard />
          </div>
        </div>
      )}
    </>
  );
}

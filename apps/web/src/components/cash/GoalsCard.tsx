import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Cash, Goal } from "../../cashQueries.ts";
import { formatEuro, formatPercent } from "../../format.ts";
import { Icon } from "../../icons.tsx";
import { EditLink } from "../Editing.tsx";
import { ShortNote } from "./AccountRow.tsx";

/** Goal row (design.md "Components"): locked, target and progress, the accounts it draws from. */
function GoalRow({ goal, cash }: { goal: Goal; cash: Cash }) {
  const { t } = useTranslation();
  const accounts = goal.locks.flatMap((l) => cash.accounts.find((a) => a.id === l.accountId) ?? []);
  const short = accounts.filter((a) => a.short !== null);
  const percent = goal.progress === null ? 0 : Number(goal.progress) * 100;
  return (
    <Link className="cash-row" to={`/liquidita/obiettivi/${goal.id}`}>
      <div className="cash-row-head">
        <span className="asset-name">{goal.name}</span>
        <span>
          <span className="num">{formatEuro(goal.locked)}</span>
          {goal.target !== null && (
            <span className="faint num">
              {" "}
              {t("cash.goals.of", { amount: formatEuro(goal.target) })}
            </span>
          )}
        </span>
      </div>
      {goal.progress !== null && (
        <>
          <div
            className="progress-bar"
            role="progressbar"
            aria-label={t("cash.goals.progress", { name: goal.name })}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(percent)}
          >
            <span style={{ width: `${percent}%` }} />
          </div>
          <div className="cash-row-foot">
            <span className="faint num">{formatPercent(goal.progress)}</span>
            {goal.reached && (
              <span className="gain short-note">
                <Icon name="check" />
                {t("cash.goals.reached")}
              </span>
            )}
          </div>
        </>
      )}
      {accounts.length > 0 && (
        <div className="row" style={{ gap: 6 }}>
          {accounts.map((a) => (
            <span key={a.id} className="chip">
              {a.name}
            </span>
          ))}
        </div>
      )}
      {short.map((a) => (
        <div key={a.id} className="cash-row-foot">
          <span className="faint">{a.name}</span>
          <ShortNote amount={a.short ?? "0"} />
        </div>
      ))}
      {goal.flagged && <span className="hint">{t("cash.goals.flaggedHint")}</span>}
    </Link>
  );
}

/** The goals in Liquidità ("Obiettivi"), in the order they were created. */
export function GoalsCard({ cash }: { cash: Cash }) {
  const { t } = useTranslation();
  return (
    <section className="card" aria-label={t("cash.goals.title")}>
      <div className="card-head">
        <h2>{t("cash.goals.title")}</h2>
        {cash.goals.length > 0 && <span className="chip">{cash.goals.length}</span>}
        <div className="spacer" />
        <EditLink to="/liquidita/obiettivi/nuovo" className="btn">
          <Icon name="plus" />
          {t("cash.goals.newShort")}
        </EditLink>
      </div>
      {cash.goals.length === 0 && (
        <p className="muted" style={{ margin: 0 }}>
          {t("cash.goals.empty")}
        </p>
      )}
      <div className="list">
        {cash.goals.map((g) => (
          <GoalRow key={g.id} goal={g} cash={cash} />
        ))}
      </div>
    </section>
  );
}

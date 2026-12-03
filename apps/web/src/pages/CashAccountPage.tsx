import type { TFunction } from "i18next";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";
import {
  type Cash,
  type CashMovement,
  useCash,
  useCashMovements,
  useDeleteCashAccount,
  useDeleteCashMovement,
  useRenameCashAccount,
} from "../cashQueries.ts";
import { BigValue } from "../components/Amounts.tsx";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { LockedBar, ShortNote, Swatch } from "../components/cash/AccountRow.tsx";
import { CashChartCard } from "../components/cash/CashChartCard.tsx";
import { Editing, EditLink } from "../components/Editing.tsx";
import { ErrorAlert } from "../components/ErrorText.tsx";
import { formatDateShort, formatEuro, formatSignedEuro, isGain } from "../format.ts";
import { Icon } from "../icons.tsx";
import { TopBar } from "../Shell.tsx";

/** What a movement is, as seen from this account. */
function describe(
  m: CashMovement,
  accountId: number,
  names: Map<number, string>,
  t: TFunction,
): string {
  if (m.type === "correction") return t("cash.correction");
  return m.accountId === accountId
    ? t("cash.transferTo", { name: names.get(m.toAccountId ?? 0) ?? "" })
    : t("cash.transferFrom", { name: names.get(m.accountId) ?? "" });
}

function editLink(m: CashMovement): string {
  return m.type === "correction"
    ? `/liquidita/correzione?conto=${m.accountId}&movimento=${m.id}`
    : `/liquidita/trasferimento?da=${m.accountId}&movimento=${m.id}`;
}

function MovementRow(props: { m: CashMovement; accountId: number; names: Map<number, string> }) {
  const { t } = useTranslation();
  const { m } = props;
  const remove = useDeleteCashMovement();
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="list-row cash-movement">
      <div style={{ flex: 1, minWidth: 0 }}>
        <div>{describe(m, props.accountId, props.names, t)}</div>
        <div className="faint" style={{ fontSize: "var(--fs-small)" }}>
          {formatDateShort(m.date)}
          {m.note ? ` · ${m.note}` : ""}
        </div>
      </div>
      <div style={{ textAlign: "right" }}>
        <div className={`num ${isGain(m.effect) ? "gain" : "loss"}`}>
          {formatSignedEuro(m.effect)}
        </div>
        <div className="faint num" style={{ fontSize: "var(--fs-small)" }}>
          {t("cash.balanceAfter", { amount: formatEuro(m.balanceAfter) })}
        </div>
      </div>
      <EditLink to={editLink(m)} className="icon-btn">
        <Icon name="edit" />
        <span className="visually-hidden">{t("common.edit")}</span>
      </EditLink>
      <Editing>
        <button
          type="button"
          className="icon-btn"
          aria-label={t("common.delete")}
          title={t("common.delete")}
          onClick={() => setConfirming(true)}
        >
          <Icon name="trash" />
        </button>
      </Editing>
      <ConfirmDialog
        open={confirming}
        title={t("cash.deleteMovementTitle")}
        confirmLabel={t("common.delete")}
        danger
        busy={remove.isPending}
        onCancel={() => {
          setConfirming(false);
          remove.reset();
        }}
        onConfirm={() => remove.mutate(m.id, { onSuccess: () => setConfirming(false) })}
      >
        {remove.error ? (
          <ErrorAlert error={remove.error} />
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            {m.type === "correction"
              ? t("cash.deleteCorrectionBody")
              : t("cash.deleteTransferBody")}
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}

/** What deleting the account takes away and what it leaves (domain.md). */
function DeleteBody(props: { cash: Cash; accountId: number; movements: CashMovement[] }) {
  const { t } = useTranslation();
  const corrections = props.movements.filter((m) => m.type === "correction").length;
  const transfers = props.movements.length - corrections;
  const goals = props.cash.goals.filter((g) =>
    g.locks.some((l) => l.accountId === props.accountId),
  );
  return (
    <div className="stack" style={{ gap: 8 }}>
      <p className="muted" style={{ margin: 0 }}>
        {t("cash.deleteAccountCorrections", { count: corrections })}
      </p>
      {transfers > 0 && (
        <p className="muted" style={{ margin: 0 }}>
          {t("cash.deleteAccountTransfers", { count: transfers })}
        </p>
      )}
      {goals.length > 0 && (
        <p className="muted" style={{ margin: 0 }}>
          {t("cash.deleteAccountLocks", { names: goals.map((g) => g.name).join(", ") })}
        </p>
      )}
    </div>
  );
}

export function CashAccountPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const id = Number(useParams().id);
  const cash = useCash();
  // Once it is being deleted, its movements and series are not asked for again.
  const [deleting, setDeleting] = useState(false);
  const movements = useCashMovements(Number.isInteger(id) ? id : null, !deleting);
  const rename = useRenameCashAccount();
  const remove = useDeleteCashAccount();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [confirming, setConfirming] = useState(false);
  const data = cash.data;
  const account = data?.accounts.find((a) => a.id === id);
  const names = new Map((data?.accounts ?? []).map((a) => [a.id, a.name]));
  const goals = (data?.goals ?? []).flatMap((g) => {
    const lock = g.locks.find((l) => l.accountId === id);
    return lock ? [{ goal: g, amount: lock.amount }] : [];
  });

  if (data && !account) {
    return (
      <>
        <TopBar title={t("cash.title")} hideNew />
        <section className="card">
          <p className="empty muted">{t("errors.cash_account_not_found")}</p>
          <Link to="/liquidita">{t("cash.backToCash")}</Link>
        </section>
      </>
    );
  }

  const save = (e: FormEvent) => {
    e.preventDefault();
    rename.mutate({ id, name: name.trim() }, { onSuccess: () => setEditing(false) });
  };

  return (
    <>
      <TopBar title={account?.name ?? t("cash.title")} hideNew>
        <Editing>
          <div className="row">
            <button
              type="button"
              className="btn btn-ghost"
              aria-label={t("cash.rename")}
              onClick={() => {
                setName(account?.name ?? "");
                setEditing(true);
              }}
            >
              <Icon name="edit" />
              <span className="btn-label">{t("cash.rename")}</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              aria-label={t("common.delete")}
              onClick={() => setConfirming(true)}
            >
              <Icon name="trash" />
              <span className="btn-label">{t("common.delete")}</span>
            </button>
          </div>
        </Editing>
      </TopBar>
      <ErrorAlert error={cash.error} shown={data !== undefined} />
      {editing && (
        <section className="card">
          <Editing>
            <form className="row" onSubmit={save}>
              <label className="visually-hidden" htmlFor="account-name">
                {t("cash.accountName")}
              </label>
              <input
                id="account-name"
                className="input-field"
                style={{ flex: 1, minWidth: 160 }}
                value={name}
                maxLength={80}
                onChange={(e) => setName(e.target.value)}
                // biome-ignore lint/a11y/noAutofocus: the field appears because the user asked to rename
                autoFocus
                required
              />
              <button type="submit" className="btn btn-primary" disabled={rename.isPending}>
                {t("common.save")}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setEditing(false);
                  rename.reset();
                }}
              >
                {t("common.cancel")}
              </button>
            </form>
          </Editing>
          <ErrorAlert error={rename.error} />
        </section>
      )}
      {account && data && (
        <div className="grid">
          <div className="col">
            <section className="card" aria-label={t("cash.balance")}>
              <div className="muted" style={{ marginBottom: 8 }}>
                {t("cash.balance")}
              </div>
              <BigValue value={account.balance} />
              <LockedBar locked={account.locked} available={account.available} big />
              <div className="kpis">
                <div>
                  <div className="kpi-label">
                    <Swatch part="locked" />
                    {t("cash.locked")}
                  </div>
                  <div className="kpi-value num">{formatEuro(account.locked)}</div>
                </div>
                <div>
                  <div className="kpi-label">
                    <Swatch part="free" />
                    {t("cash.available")}
                  </div>
                  <div className={`kpi-value num ${Number(account.available) < 0 ? "loss" : ""}`}>
                    {formatEuro(account.available)}
                  </div>
                  {account.short && (
                    <div className="kpi-sub">
                      <ShortNote amount={account.short} />
                    </div>
                  )}
                </div>
              </div>
              <div className="row" style={{ marginTop: 16 }}>
                <EditLink
                  to={`/liquidita/correzione?conto=${account.id}`}
                  className="btn btn-primary"
                >
                  <Icon name="edit" />
                  {t("cash.correct")}
                </EditLink>
                {data.accounts.length > 1 && (
                  <EditLink to={`/liquidita/trasferimento?da=${account.id}`} className="btn">
                    <Icon name="move" />
                    {t("cash.transfer")}
                  </EditLink>
                )}
              </div>
            </section>
            <section className="card" aria-label={t("cash.movements")}>
              <div className="card-head">
                <h2>{t("cash.movements")}</h2>
                {movements.data && <span className="chip">{movements.data.length}</span>}
              </div>
              <ErrorAlert error={movements.error} shown={movements.data !== undefined} />
              {movements.data?.length === 0 && (
                <p className="muted" style={{ margin: 0 }}>
                  {t("cash.noMovements")}
                </p>
              )}
              <div className="list">
                {movements.data?.map((m) => (
                  <MovementRow key={m.id} m={m} accountId={account.id} names={names} />
                ))}
              </div>
            </section>
          </div>
          <div className="col side-cards">
            <section className="card" id="vincoli" aria-label={t("cash.lockedFor")}>
              <div className="card-head">
                <h2>{t("cash.lockedFor")}</h2>
              </div>
              {goals.length === 0 && (
                <p className="muted" style={{ margin: 0 }}>
                  {t("cash.noLocks")}
                </p>
              )}
              <div className="list">
                {goals.map(({ goal, amount }) => (
                  <div key={goal.id} className="list-row">
                    <Link to={`/liquidita/obiettivi/${goal.id}`} style={{ flex: 1 }}>
                      {goal.name}
                    </Link>
                    <span className="num">{formatEuro(amount)}</span>
                  </div>
                ))}
              </div>
              {account.short && <p className="hint">{t("cash.shortHint")}</p>}
            </section>
            <CashChartCard accountId={account.id} disabled={deleting} />
          </div>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        title={t("cash.deleteAccountTitle", { name: account?.name ?? "" })}
        confirmLabel={t("common.delete")}
        danger
        busy={remove.isPending || !movements.data}
        onCancel={() => {
          setConfirming(false);
          remove.reset();
        }}
        onConfirm={() => {
          setDeleting(true);
          remove.mutate(id, {
            onSuccess: () => {
              setConfirming(false);
              navigate("/liquidita", { replace: true });
            },
            onError: () => setDeleting(false),
          });
        }}
      >
        {remove.error ? (
          <ErrorAlert error={remove.error} />
        ) : (
          data &&
          movements.data && <DeleteBody cash={data} accountId={id} movements={movements.data} />
        )}
      </ConfirmDialog>
    </>
  );
}

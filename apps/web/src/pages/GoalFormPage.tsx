import { checkLock, dec, toDecimalString } from "@broke/domain";
import { type FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";
import {
  type CashAccount,
  useCash,
  useDeleteGoal,
  useSaveGoal,
  useSetGoalLocks,
} from "../cashQueries.ts";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { Editing } from "../components/Editing.tsx";
import { ErrorAlert } from "../components/ErrorText.tsx";
import { useGoBack } from "../components/useGoBack.ts";
import { formatEuro, formatPercent, parseMoney, toInputText } from "../format.ts";
import { Icon } from "../icons.tsx";
import { useOffline } from "../offline/connection.ts";
import { TopBar } from "../Shell.tsx";

/** The most this goal may lock on the account (domain.md "Goals and locks"). */
function lockCheck(account: CashAccount, current: string, amount: string) {
  return checkLock({ amount, current, balance: account.balance, locked: account.locked });
}

/**
 * Goal form (design.md): name, optional target, then the amount locked on each account with what
 * is available there; an amount above what is allowed is refused in its field.
 */
export function GoalFormPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const goBack = useGoBack();
  const offline = useOffline();
  const param = useParams().id ?? "nuovo";
  const editId = /^[1-9]\d*$/.test(param) ? Number(param) : null;
  const cash = useCash();
  const saveGoal = useSaveGoal();
  const setLocks = useSetGoalLocks();
  const remove = useDeleteGoal();
  const goal = editId === null ? undefined : cash.data?.goals.find((g) => g.id === editId);
  const accounts = cash.data?.accounts ?? [];

  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [loaded, setLoaded] = useState(editId === null);
  const [tried, setTried] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (loaded || !goal) return;
    setName(goal.name);
    setTarget(toInputText(goal.target));
    setAmounts(Object.fromEntries(goal.locks.map((l) => [l.accountId, toInputText(l.amount)])));
    setLoaded(true);
  }, [loaded, goal]);

  const currentOn = (accountId: number) =>
    goal?.locks.find((l) => l.accountId === accountId)?.amount ?? "0";

  const parsedTarget = target.trim() === "" ? null : parseMoney(target);
  const locks = accounts.map((a) => {
    const text = amounts[a.id] ?? "";
    const value = text.trim() === "" ? "0" : parseMoney(text);
    const current = currentOn(a.id);
    const check = value === null || dec(value).isNegative() ? null : lockCheck(a, current, value);
    return { account: a, value, current, check };
  });
  const errors = {
    name: name.trim() === "" ? t("cash.errors.name") : null,
    target:
      target.trim() !== "" && (parsedTarget === null || !dec(parsedTarget).gt(0))
        ? t("cash.errors.positive")
        : null,
  };
  const lockError = (l: (typeof locks)[number]) => {
    if (l.value === null || dec(l.value).isNegative()) return t("cash.errors.amount");
    if (l.check && !l.check.ok) return t("cash.goals.atMost", { amount: formatEuro(l.check.max) });
    return null;
  };
  const valid =
    errors.name === null && errors.target === null && locks.every((l) => lockError(l) === null);
  // An amount over the limit is said at once: the user is typing it against the hint.
  const showLock = (l: (typeof locks)[number]) =>
    l.check && !l.check.ok ? lockError(l) : tried ? lockError(l) : null;
  const show = (e: string | null) => (tried ? e : null);

  const total = locks.reduce((s, l) => (l.value === null ? s : s.plus(dec(l.value))), dec("0"));
  const progress =
    parsedTarget !== null && dec(parsedTarget).gt(0)
      ? toDecimalString(total.div(dec(parsedTarget)).clampedTo(0, 1))
      : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!valid) return;
    try {
      const saved = await saveGoal.mutateAsync({
        id: editId,
        body: { name: name.trim(), target: parsedTarget },
      });
      // From here on it exists: a retry after a refused lock changes it rather than adding one.
      if (editId === null) navigate(`/liquidita/obiettivi/${saved.id}`, { replace: true });
      await setLocks.mutateAsync({
        id: saved.id,
        locks: locks.flatMap((l) =>
          l.value === null || dec(l.value).isZero()
            ? []
            : [{ accountId: l.account.id, amount: l.value }],
        ),
      });
      navigate("/liquidita", { replace: editId === null });
    } catch {
      // Shown by the mutation's error below.
    }
  };

  const missing = editId !== null && cash.data !== undefined && goal === undefined;
  const busy = saveGoal.isPending || setLocks.isPending;

  return (
    <>
      <TopBar title={editId === null ? t("cash.goals.new") : t("cash.goals.edit")} hideNew />
      <form className="card form" onSubmit={submit} noValidate>
        {missing && (
          <div className="alert" role="alert">
            {t("errors.goal_not_found")}
          </div>
        )}
        <Editing disabled={!loaded || missing}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="goal-name">{t("cash.goals.name")}</label>
              <input
                id="goal-name"
                className="input-field"
                value={name}
                maxLength={80}
                aria-invalid={show(errors.name) ? true : undefined}
                onChange={(e) => setName(e.target.value)}
              />
              {show(errors.name) && <span className="field-error">{errors.name}</span>}
            </div>
            <div className="field">
              <label htmlFor="goal-target">{t("cash.goals.target")}</label>
              <div className="input-unit">
                <input
                  id="goal-target"
                  className="input-field num"
                  inputMode="decimal"
                  value={target}
                  aria-invalid={show(errors.target) ? true : undefined}
                  onChange={(e) => setTarget(e.target.value)}
                />
                <span className="unit">€</span>
              </div>
              <span className="hint">{t("cash.goals.targetHint")}</span>
              {show(errors.target) && <span className="field-error">{errors.target}</span>}
            </div>
          </div>
          <h2 style={{ fontSize: "var(--fs-heading)", margin: "24px 0 4px" }}>
            {t("cash.goals.locks")}
          </h2>
          <p className="hint" style={{ marginTop: 0 }}>
            {t("cash.goals.locksHint")}
          </p>
          {accounts.length === 0 && <p className="muted">{t("cash.goals.noAccounts")}</p>}
          <div className="form-grid">
            {locks.map((l) => {
              const error = showLock(l);
              const id = `lock-${l.account.id}`;
              return (
                <div key={l.account.id} className="field">
                  <label htmlFor={id}>{l.account.name}</label>
                  <div className="input-unit">
                    <input
                      id={id}
                      className="input-field num"
                      inputMode="decimal"
                      placeholder="0"
                      value={amounts[l.account.id] ?? ""}
                      aria-invalid={error ? true : undefined}
                      onChange={(e) =>
                        setAmounts((s) => ({ ...s, [l.account.id]: e.target.value }))
                      }
                    />
                    <span className="unit">€</span>
                  </div>
                  <span className="hint">
                    {l.account.short
                      ? t("cash.short", { amount: formatEuro(l.account.short) })
                      : t("cash.availableAmount", { amount: formatEuro(l.account.available) })}
                  </span>
                  {error && <span className="field-error">{error}</span>}
                </div>
              );
            })}
          </div>
          <div className="summary" aria-live="polite">
            <div className="summary-row total">
              <span>{t("cash.goals.lockedTotal")}</span>
              <span className="num">{formatEuro(toDecimalString(total))}</span>
            </div>
            {progress !== null && (
              <div className="summary-row">
                <span>{t("cash.goals.progressLabel")}</span>
                <span className="num">{formatPercent(progress)}</span>
              </div>
            )}
          </div>
        </Editing>
        <ErrorAlert error={saveGoal.error ?? setLocks.error} />
        <div className="form-actions">
          {editId !== null && (
            <button
              type="button"
              className="btn btn-ghost"
              style={{ marginRight: "auto" }}
              disabled={offline || missing}
              onClick={() => setConfirming(true)}
            >
              <Icon name="trash" />
              {t("common.delete")}
            </button>
          )}
          <button type="button" className="btn" onClick={goBack}>
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={offline || !loaded || missing || busy}
            title={offline ? t("connection.readOnly") : undefined}
          >
            {t("common.save")}
          </button>
        </div>
      </form>
      <ConfirmDialog
        open={confirming}
        title={t("cash.goals.deleteTitle", { name: goal?.name ?? "" })}
        confirmLabel={t("common.delete")}
        danger
        busy={remove.isPending}
        onCancel={() => {
          setConfirming(false);
          remove.reset();
        }}
        onConfirm={() =>
          editId !== null &&
          remove.mutate(editId, {
            onSuccess: () => {
              setConfirming(false);
              navigate("/liquidita", { replace: true });
            },
          })
        }
      >
        {remove.error ? (
          <ErrorAlert error={remove.error} />
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            {goal && goal.locks.length > 0
              ? t("cash.goals.deleteBody", {
                  locks: goal.locks
                    .map(
                      (l) =>
                        `${formatEuro(l.amount)} (${accounts.find((a) => a.id === l.accountId)?.name ?? ""})`,
                    )
                    .join(", "),
                })
              : t("cash.goals.deleteBodyEmpty")}
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}

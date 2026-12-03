import { dec, toDecimalString } from "@broke/domain";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import {
  type Cash,
  type CashMovement,
  useCash,
  useCashMovements,
  useCreateCashAccount,
  useSaveCorrection,
  useSaveTransfer,
} from "../cashQueries.ts";
import { Editing } from "../components/Editing.tsx";
import { ErrorAlert } from "../components/ErrorText.tsx";
import { useGoBack } from "../components/useGoBack.ts";
import {
  formatDate,
  formatEuro,
  formatSignedEuro,
  parseMoney,
  todayRome,
  toInputText,
} from "../format.ts";
import { useOffline } from "../offline/connection.ts";
import { TopBar } from "../Shell.tsx";

export type CashFormKind = "account" | "correction" | "transfer";

const idParam = (raw: string | null) =>
  raw !== null && /^[1-9]\d*$/.test(raw) ? Number(raw) : null;

/** The sum of the effects on the account of the movements up to `date` (all when null). */
function balanceOf(
  movements: readonly CashMovement[],
  date: string | null,
  without: number | null,
) {
  return toDecimalString(
    movements
      .filter((m) => m.id !== without && (date === null || m.date <= date))
      .reduce((total, m) => total.plus(dec(m.effect)), dec("0")),
  );
}

/** A form field with its label, an optional unit inside the field, a hint and an error. */
function Field(props: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  unit?: string;
  hint?: ReactNode;
  error?: string | null;
  decimal?: boolean;
  type?: string;
  max?: string;
  full?: boolean;
}) {
  return (
    <div className={props.full ? "field full" : "field"}>
      <label htmlFor={props.id}>{props.label}</label>
      <div className={props.unit ? "input-unit" : undefined}>
        <input
          id={props.id}
          className={props.decimal ? "input-field num" : "input-field"}
          type={props.type ?? "text"}
          inputMode={props.decimal ? "decimal" : undefined}
          max={props.max}
          value={props.value}
          aria-invalid={props.error ? true : undefined}
          onChange={(e) => props.onChange(e.target.value)}
        />
        {props.unit && <span className="unit">{props.unit}</span>}
      </div>
      {props.hint && <span className="hint">{props.hint}</span>}
      {props.error && <span className="field-error">{props.error}</span>}
    </div>
  );
}

function AccountSelect(props: {
  id: string;
  label: string;
  cash: Cash | undefined;
  value: number | null;
  onChange: (id: number) => void;
  error?: string | null;
  disabled?: boolean;
}) {
  return (
    <div className="field">
      <label htmlFor={props.id}>{props.label}</label>
      <select
        id={props.id}
        className="input-field"
        disabled={props.disabled}
        value={props.value ?? ""}
        aria-invalid={props.error ? true : undefined}
        onChange={(e) => props.onChange(Number(e.target.value))}
      >
        <option value="" disabled />
        {props.cash?.accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
      {props.error && <span className="field-error">{props.error}</span>}
    </div>
  );
}

/** "Saldo di oggi" of an account after the change, with the shortfall it would leave. */
function TodayRow(props: { cash: Cash; accountId: number; balance: string; label: string }) {
  const { t } = useTranslation();
  const account = props.cash.accounts.find((a) => a.id === props.accountId);
  if (!account) return null;
  const uncovered = dec(account.locked).minus(dec(props.balance));
  const short = uncovered.gt(0) && dec(account.locked).gt(0);
  return (
    <>
      <div className="summary-row total">
        <span>{props.label}</span>
        <span className="num">{formatEuro(props.balance)}</span>
      </div>
      {short && (
        <div className="hint loss">
          {t("cash.willBeShort", {
            amount: formatEuro(
              toDecimalString(uncovered.gt(dec(account.locked)) ? dec(account.locked) : uncovered),
            ),
          })}
        </div>
      )}
    </>
  );
}

/** New account, correction or transfer (design.md "Cash forms"), each with a live summary. */
export function CashFormPage({ kind }: { kind: CashFormKind }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const goBack = useGoBack();
  const [params] = useSearchParams();
  const cash = useCash();
  const today = todayRome();
  const editId = idParam(params.get("movimento"));
  const [tried, setTried] = useState(false);
  const offline = useOffline();

  const [name, setName] = useState("");
  const [account, setAccount] = useState<number | null>(
    idParam(params.get(kind === "transfer" ? "da" : "conto")),
  );
  const [to, setTo] = useState<number | null>(null);
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  const createAccount = useCreateCashAccount();
  const saveCorrection = useSaveCorrection();
  const saveTransfer = useSaveTransfer();
  const save =
    kind === "account" ? createAccount : kind === "correction" ? saveCorrection : saveTransfer;

  // The movements of the account the form is about: the balance at a date, and the one edited.
  const movements = useCashMovements(kind === "account" ? null : account);
  // The movement edited is found on the account of the address, whatever account is picked now.
  const fromUrl = idParam(params.get(kind === "transfer" ? "da" : "conto"));
  const original = useCashMovements(editId === null ? null : fromUrl);
  const editing = editId !== null ? original.data?.find((m) => m.id === editId) : undefined;
  const [loaded, setLoaded] = useState(editId === null);
  useEffect(() => {
    if (loaded || !editing || !original.data) return;
    setDate(editing.date);
    setNote(editing.note ?? "");
    if (editing.type === "correction") {
      // The balance entered is the one at the end of its date.
      setAmount(toInputText(balanceOf(original.data, editing.date, null)));
    } else {
      setAccount(editing.accountId);
      setTo(editing.toAccountId);
      setAmount(toInputText(editing.amount));
    }
    setLoaded(true);
  }, [loaded, editing, original.data]);

  const value = parseMoney(amount);
  const accounts = cash.data?.accounts ?? [];
  // A transfer to another account: the first other one, until the user picks.
  const destination = to ?? accounts.find((a) => a.id !== account)?.id ?? null;

  const errors = {
    name: kind === "account" && name.trim() === "" ? t("cash.errors.name") : null,
    account: kind !== "account" && account === null ? t("cash.errors.account") : null,
    to:
      kind === "transfer" && (destination === null || destination === account)
        ? t("cash.errors.sameAccount")
        : null,
    date: date === "" || date > today ? t("movement.errors.date") : null,
    amount:
      kind === "account"
        ? amount.trim() !== "" && value === null
          ? t("cash.errors.amount")
          : null
        : kind === "correction"
          ? value === null
            ? t("cash.errors.amount")
            : null
          : value === null || !dec(value).gt(0)
            ? t("cash.errors.positive")
            : null,
  };
  const valid = Object.values(errors).every((e) => e === null);
  const show = (e: string | null) => (tried ? e : null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!valid) return;
    const trimmed = note.trim() === "" ? null : note.trim();
    if (kind === "account") {
      createAccount.mutate(
        { name: name.trim(), ...(value === null ? {} : { balance: value, date }) },
        { onSuccess: (a) => navigate(`/liquidita/conti/${a.id}`, { replace: true }) },
      );
    } else if (kind === "correction" && account !== null && value !== null) {
      saveCorrection.mutate(
        { id: editId, body: { accountId: account, date, balance: value, note: trimmed } },
        { onSuccess: goBack },
      );
    } else if (kind === "transfer" && account !== null && destination !== null && value !== null) {
      saveTransfer.mutate(
        {
          id: editId,
          body: { fromId: account, toId: destination, date, amount: value, note: trimmed },
        },
        { onSuccess: goBack },
      );
    }
  };

  let summary: ReactNode = null;
  if (kind === "correction" && cash.data && movements.data && account !== null && value !== null) {
    const before = balanceOf(movements.data, date, editId);
    const delta = toDecimalString(dec(value).minus(dec(before)));
    const todayBalance = toDecimalString(
      dec(balanceOf(movements.data, null, editId)).plus(dec(delta)),
    );
    summary = (
      <>
        <div className="summary-row">
          <span>{t("cash.balanceBefore", { date: formatDate(date) })}</span>
          <span className="num">{formatEuro(before)}</span>
        </div>
        <div className="summary-row">
          <span>{t("cash.difference")}</span>
          <span className="num">{formatSignedEuro(delta)}</span>
        </div>
        {dec(delta).isZero() ? (
          <div className="hint">
            {editId === null ? t("cash.nothingToRecord") : t("cash.correctionRemoved")}
          </div>
        ) : (
          <TodayRow
            cash={cash.data}
            accountId={account}
            balance={todayBalance}
            label={t("cash.todayBalance")}
          />
        )}
        {date < today && !dec(delta).isZero() && <div className="hint">{t("cash.pastHint")}</div>}
      </>
    );
  }
  if (kind === "transfer" && cash.data && account !== null && destination !== null && value) {
    const old = editing?.type === "transfer" ? editing : undefined;
    const after = (id: number, sign: 1 | -1) => {
      const a = cash.data?.accounts.find((x) => x.id === id);
      let b = dec(a?.balance ?? "0");
      if (old?.accountId === id) b = b.plus(dec(old.amount));
      if (old?.toAccountId === id) b = b.minus(dec(old.amount));
      return toDecimalString(sign === 1 ? b.plus(dec(value)) : b.minus(dec(value)));
    };
    const nameOf = (id: number) => accounts.find((a) => a.id === id)?.name ?? "";
    summary = (
      <>
        <TodayRow
          cash={cash.data}
          accountId={account}
          balance={after(account, -1)}
          label={t("cash.todayOf", { name: nameOf(account) })}
        />
        <TodayRow
          cash={cash.data}
          accountId={destination}
          balance={after(destination, 1)}
          label={t("cash.todayOf", { name: nameOf(destination) })}
        />
      </>
    );
  }
  if (kind === "account" && value !== null && !dec(value).isZero()) {
    summary = <div className="hint">{t("cash.openingHint")}</div>;
  }

  const title =
    kind === "account"
      ? t("cash.newAccount")
      : kind === "correction"
        ? editId === null
          ? t("cash.correct")
          : t("cash.editCorrection")
        : editId === null
          ? t("cash.transfer")
          : t("cash.editTransfer");
  const missing = editId !== null && original.data !== undefined && editing === undefined;

  return (
    <>
      <TopBar title={title} hideNew />
      <form className="card form" onSubmit={submit} noValidate>
        {missing && (
          <div className="alert" role="alert">
            {t("errors.cash_movement_not_found")}
          </div>
        )}
        <Editing disabled={!loaded || missing}>
          <div className="form-grid">
            {kind === "account" && (
              <Field
                id="name"
                label={t("cash.accountName")}
                value={name}
                onChange={setName}
                error={show(errors.name)}
                full
              />
            )}
            {kind === "correction" && (
              <AccountSelect
                id="account"
                label={t("cash.account")}
                cash={cash.data}
                value={account}
                onChange={setAccount}
                // A correction stays on its account: delete it and add one on the other instead.
                disabled={editId !== null}
                error={show(errors.account)}
              />
            )}
            {kind === "transfer" && (
              <>
                <AccountSelect
                  id="from"
                  label={t("cash.from")}
                  cash={cash.data}
                  value={account}
                  onChange={setAccount}
                  error={show(errors.account)}
                />
                <AccountSelect
                  id="to"
                  label={t("cash.to")}
                  cash={cash.data}
                  value={destination}
                  onChange={setTo}
                  error={show(errors.to)}
                />
              </>
            )}
            <Field
              id="amount"
              label={
                kind === "account"
                  ? t("cash.openingBalance")
                  : kind === "correction"
                    ? t("cash.newBalance")
                    : t("cash.amount")
              }
              value={amount}
              onChange={setAmount}
              unit="€"
              decimal
              hint={
                kind === "account"
                  ? t("cash.openingBalanceHint")
                  : kind === "correction"
                    ? t("cash.newBalanceHint")
                    : undefined
              }
              error={show(errors.amount)}
            />
            <Field
              id="date"
              label={t("movement.date")}
              type="date"
              max={today}
              value={date}
              onChange={setDate}
              error={show(errors.date)}
            />
            {kind !== "account" && (
              <Field id="note" label={t("cash.note")} value={note} onChange={setNote} full />
            )}
          </div>
          {summary && (
            <div className="summary" aria-live="polite">
              {summary}
            </div>
          )}
        </Editing>
        <ErrorAlert error={save.error} />
        <div className="form-actions">
          <button type="button" className="btn" onClick={goBack}>
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={offline || !loaded || missing || save.isPending}
            title={offline ? t("connection.readOnly") : undefined}
          >
            {t("common.save")}
          </button>
        </div>
      </form>
    </>
  );
}

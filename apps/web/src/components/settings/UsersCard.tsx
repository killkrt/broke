import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMe } from "../../auth.ts";
import { formatDayTime } from "../../format.ts";
import { Icon } from "../../icons.tsx";
import {
  type Account,
  useAccounts,
  useCreateAccount,
  useDeleteAccount,
  useResetPassword,
  useUpdateAccount,
} from "../../queries.ts";
import { ConfirmDialog } from "../ConfirmDialog.tsx";
import { ErrorAlert } from "../ErrorText.tsx";

const EMPTY = { username: "", displayName: "", password: "", isAdmin: false };

/** The accounts of the server, for administrators. */
export function UsersCard() {
  const { t } = useTranslation();
  const me = useMe();
  const accounts = useAccounts();
  const create = useCreateAccount();
  const update = useUpdateAccount();
  const reset = useResetPassword();
  const remove = useDeleteAccount();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [resetting, setResetting] = useState<Account | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [deleting, setDeleting] = useState<Account | null>(null);
  const [typed, setTyped] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(form, {
      onSuccess: () => {
        setForm(EMPTY);
        setAdding(false);
      },
    });
  };

  return (
    <section className="card stack" id="utenti">
      <div className="card-head" style={{ margin: 0 }}>
        <h2>{t("users.title")}</h2>
        <div className="spacer" />
        {!adding && (
          <button type="button" className="btn" onClick={() => setAdding(true)}>
            <Icon name="plus" />
            {t("users.add")}
          </button>
        )}
      </div>
      <p className="muted">{t("users.hint")}</p>
      {adding && (
        <form className="stack" onSubmit={submit}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="user-name">{t("users.displayName")}</label>
              <input
                id="user-name"
                className="input-field"
                required
                maxLength={80}
                value={form.displayName}
                onChange={(e) => setForm({ ...form, displayName: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="user-username">{t("users.username")}</label>
              <input
                id="user-username"
                className="input-field"
                autoCapitalize="none"
                autoComplete="off"
                required
                maxLength={64}
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="user-password">{t("users.password")}</label>
              <input
                id="user-password"
                type="password"
                className="input-field"
                autoComplete="new-password"
                required
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
              <span className="hint">{t("users.passwordHint")}</span>
            </div>
            <label className="row">
              <input
                type="checkbox"
                className="row-check"
                checked={form.isAdmin}
                onChange={(e) => setForm({ ...form, isAdmin: e.target.checked })}
              />
              {t("users.adminLabel")}
            </label>
          </div>
          <ErrorAlert error={create.error} />
          <div className="row">
            <button type="submit" className="btn btn-primary" disabled={create.isPending}>
              {t("users.create")}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setAdding(false);
                create.reset();
              }}
            >
              {t("common.cancel")}
            </button>
          </div>
        </form>
      )}
      <ErrorAlert error={accounts.error ?? update.error} />
      <div className="list">
        {accounts.data?.map((a) => {
          const own = a.id === me.data?.id;
          return (
            <div className="list-row import-security" key={a.id}>
              <div className="import-security-name">
                <div>
                  {a.displayName} {a.isAdmin && <span className="chip">{t("users.admin")}</span>}
                </div>
                <div className="faint">
                  {a.username} ·{" "}
                  {a.lastSeenAt
                    ? t("users.lastSeen", { when: formatDayTime(a.lastSeenAt) })
                    : t("users.neverSeen")}
                </div>
              </div>
              <div className="row">
                <button
                  type="button"
                  className="link"
                  disabled={update.isPending}
                  onClick={() => update.mutate({ id: a.id, body: { isAdmin: !a.isAdmin } })}
                >
                  {a.isAdmin ? t("users.removeAdmin") : t("users.makeAdmin")}
                </button>
                {!own && (
                  <>
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        setNewPassword("");
                        setResetting(a);
                      }}
                    >
                      {t("users.reset")}
                    </button>
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        setTyped("");
                        setDeleting(a);
                      }}
                    >
                      {t("common.delete")}
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <ConfirmDialog
        open={resetting !== null}
        title={t("users.resetTitle", { name: resetting?.displayName ?? "" })}
        confirmLabel={t("users.reset")}
        busy={reset.isPending || newPassword === ""}
        onCancel={() => {
          setResetting(null);
          reset.reset();
        }}
        onConfirm={() =>
          resetting &&
          reset.mutate(
            { id: resetting.id, password: newPassword },
            { onSuccess: () => setResetting(null) },
          )
        }
      >
        <div className="field">
          <label htmlFor="reset-password">{t("users.password")}</label>
          <input
            id="reset-password"
            type="password"
            className="input-field"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <span className="hint">{t("users.resetHint")}</span>
        </div>
        <ErrorAlert error={reset.error} />
      </ConfirmDialog>
      <ConfirmDialog
        open={deleting !== null}
        title={t("users.deleteTitle", { name: deleting?.displayName ?? "" })}
        confirmLabel={t("common.delete")}
        danger
        busy={remove.isPending || typed.trim() !== deleting?.username}
        onCancel={() => {
          setDeleting(null);
          remove.reset();
        }}
        onConfirm={() =>
          deleting && remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) })
        }
      >
        <p className="muted" style={{ margin: 0 }}>
          {t("users.deleteBody", { count: deleting?.movementCount ?? 0 })}
        </p>
        <div className="field">
          <label htmlFor="delete-confirm">
            {t("users.deleteConfirm", { username: deleting?.username ?? "" })}
          </label>
          <input
            id="delete-confirm"
            className="input-field"
            autoComplete="off"
            autoCapitalize="none"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>
        <ErrorAlert error={remove.error} />
      </ConfirmDialog>
    </section>
  );
}

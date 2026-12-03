import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { useChangePassword, useLogout, useLogoutOthers, useMe, useUpdateMe } from "../../auth.ts";
import { Icon } from "../../icons.tsx";
import { Editing } from "../Editing.tsx";
import { ErrorAlert } from "../ErrorText.tsx";
import { Segmented } from "../Segmented.tsx";

const LANGUAGES = ["device", "it", "en"] as const;

/** One's own name, language, password and devices. */
export function AccountCard() {
  const { t } = useTranslation();
  const me = useMe();
  const logout = useLogout();
  const others = useLogoutOthers();
  const rename = useUpdateMe();
  const password = useChangePassword();
  const [name, setName] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [form, setForm] = useState({ current: "", next: "", again: "" });
  const [mismatch, setMismatch] = useState(false);

  const saveName = (e: FormEvent) => {
    e.preventDefault();
    if (name !== null)
      rename.mutate({ displayName: name.trim() }, { onSuccess: () => setName(null) });
  };
  const savePassword = (e: FormEvent) => {
    e.preventDefault();
    setMismatch(form.next !== form.again);
    if (form.next !== form.again) return;
    password.mutate(
      { current: form.current, password: form.next },
      {
        onSuccess: () => {
          setForm({ current: "", next: "", again: "" });
          setChanging(false);
        },
      },
    );
  };
  const field = (key: keyof typeof form, autoComplete: string) => (
    <div className="field">
      <label htmlFor={`pw-${key}`}>{t(`settings.password.${key}`)}</label>
      <input
        id={`pw-${key}`}
        type="password"
        className="input-field"
        autoComplete={autoComplete}
        required
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </div>
  );

  return (
    <section className="card stack">
      <div className="card-head" style={{ margin: 0 }}>
        <h2>{t("settings.account")}</h2>
      </div>
      <Editing>
        {name === null ? (
          <div className="row">
            <div>
              <div>{me.data?.displayName}</div>
              <div className="muted">
                {me.data?.username}
                {me.data?.isAdmin && ` · ${t("users.admin")}`}
              </div>
            </div>
            <div className="spacer" />
            <button
              type="button"
              className="link"
              onClick={() => setName(me.data?.displayName ?? "")}
            >
              {t("settings.rename")}
            </button>
          </div>
        ) : (
          <form className="row" onSubmit={saveName}>
            <input
              className="input-field import-kind"
              aria-label={t("users.displayName")}
              value={name}
              maxLength={80}
              required
              onChange={(e) => setName(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" disabled={rename.isPending}>
              {t("common.save")}
            </button>
            <button type="button" className="btn" onClick={() => setName(null)}>
              {t("common.cancel")}
            </button>
          </form>
        )}
        <div className="row">
          <div>{t("settings.language.label")}</div>
          <div className="spacer" />
          <Segmented
            label={t("settings.language.label")}
            options={LANGUAGES}
            value={me.data?.language ?? "device"}
            text={(o) => t(`settings.language.${o}`)}
            onChange={(o) => {
              if (!rename.isPending) rename.mutate({ language: o === "device" ? null : o });
            }}
          />
        </div>
        <ErrorAlert error={rename.error} />
        {changing && (
          <form className="stack" onSubmit={savePassword}>
            <input
              type="text"
              autoComplete="username"
              className="visually-hidden"
              readOnly
              tabIndex={-1}
              aria-hidden
              value={me.data?.username ?? ""}
            />
            <div className="form-grid">
              {field("current", "current-password")}
              {field("next", "new-password")}
              {field("again", "new-password")}
            </div>
            {mismatch && (
              <div className="alert" role="alert">
                {t("settings.password.mismatch")}
              </div>
            )}
            <ErrorAlert error={password.error} />
            <div className="row">
              <button type="submit" className="btn btn-primary" disabled={password.isPending}>
                {t("settings.password.save")}
              </button>
              <button type="button" className="btn" onClick={() => setChanging(false)}>
                {t("common.cancel")}
              </button>
            </div>
          </form>
        )}
        {(password.isSuccess || others.isSuccess) && (
          <div className="notice" role="status">
            {others.isSuccess
              ? t("settings.othersDone", { count: others.data.count })
              : t("settings.password.done")}
          </div>
        )}
        <ErrorAlert error={others.error} />
      </Editing>
      <div className="row">
        <Editing>
          {!changing && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                password.reset();
                setChanging(true);
              }}
            >
              {t("settings.password.change")}
            </button>
          )}
          <button type="button" className="btn" onClick={() => others.mutate()}>
            {t("settings.logoutOthers")}
          </button>
        </Editing>
        <button type="button" className="btn" onClick={() => logout.mutate()}>
          <Icon name="logout" />
          {t("settings.logout")}
        </button>
      </div>
    </section>
  );
}

import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLogin } from "../auth.ts";
import { ErrorAlert } from "../components/ErrorText.tsx";

export function LoginPage() {
  const { t } = useTranslation();
  const login = useLogin();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    login.mutate({ username, password });
  };

  return (
    <main className="login">
      <form className="card" onSubmit={submit} aria-labelledby="login-title">
        <div className="logo">{t("app.name")}</div>
        <h1 id="login-title" className="visually-hidden">
          {t("login.title")}
        </h1>
        <p className="muted" style={{ margin: 0 }}>
          {t("login.intro")}
        </p>
        <div className="field">
          <label htmlFor="username">{t("login.username")}</label>
          <input
            id="username"
            className="input-field"
            autoComplete="username"
            autoCapitalize="none"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="password">{t("login.password")}</label>
          <input
            id="password"
            type="password"
            className="input-field"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>
        <ErrorAlert error={login.error} />
        <button type="submit" className="btn btn-primary" disabled={login.isPending}>
          {login.isPending ? t("login.submitting") : t("login.submit")}
        </button>
      </form>
    </main>
  );
}

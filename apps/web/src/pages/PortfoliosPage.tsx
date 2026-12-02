import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { Editing } from "../components/Editing.tsx";
import { ErrorAlert } from "../components/ErrorText.tsx";
import { Icon } from "../icons.tsx";
import {
  type Portfolio,
  useCreatePortfolio,
  useDeletePortfolio,
  usePortfolios,
  useRenamePortfolio,
} from "../queries.ts";
import { TopBar } from "../Shell.tsx";

function PortfolioRow({ portfolio }: { portfolio: Portfolio }) {
  const { t } = useTranslation();
  const rename = useRenamePortfolio();
  const remove = useDeletePortfolio();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(portfolio.name);
  const [confirming, setConfirming] = useState(false);

  const save = (e: FormEvent) => {
    e.preventDefault();
    rename.mutate({ id: portfolio.id, name }, { onSuccess: () => setEditing(false) });
  };

  return (
    <div className="list-row" style={{ flexWrap: "wrap" }}>
      {editing ? (
        <form className="row" style={{ flex: 1 }} onSubmit={save}>
          <label className="visually-hidden" htmlFor={`pf-${portfolio.id}`}>
            {t("portfolios.name")}
          </label>
          <input
            id={`pf-${portfolio.id}`}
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
              setName(portfolio.name);
              rename.reset();
            }}
          >
            {t("common.cancel")}
          </button>
        </form>
      ) : (
        <>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Link
              to={`/portafogli/${portfolio.id}`}
              className="asset-name"
              style={{ textDecoration: "none" }}
            >
              {portfolio.name}
            </Link>
            <div className="muted" style={{ fontSize: "var(--fs-small)" }}>
              {t("portfolios.movementCount", { count: portfolio.movementCount })}
            </div>
          </div>
          <button type="button" className="btn btn-ghost" onClick={() => setEditing(true)}>
            <Icon name="edit" />
            {t("portfolios.rename")}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setConfirming(true)}>
            <Icon name="trash" />
            {t("common.delete")}
          </button>
        </>
      )}
      <div style={{ flexBasis: "100%" }}>
        <ErrorAlert error={rename.error} />
      </div>
      <ConfirmDialog
        open={confirming}
        title={t("portfolios.deleteTitle", { name: portfolio.name })}
        confirmLabel={t("common.delete")}
        danger
        // A portfolio with movements cannot be deleted: say so before, not after confirming.
        busy={remove.isPending || portfolio.movementCount > 0}
        onCancel={() => {
          setConfirming(false);
          remove.reset();
        }}
        onConfirm={() => remove.mutate(portfolio.id, { onSuccess: () => setConfirming(false) })}
      >
        {remove.error ? (
          <ErrorAlert error={remove.error} />
        ) : portfolio.movementCount > 0 ? (
          <div className="alert" role="alert">
            {t("errors.portfolio_has_movements", { count: portfolio.movementCount })}
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            {t("portfolios.deleteBody")}
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}

export function PortfoliosPage() {
  const { t } = useTranslation();
  const portfolios = usePortfolios();
  const create = useCreatePortfolio();
  const [name, setName] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(name.trim(), { onSuccess: () => setName("") });
  };

  return (
    <>
      <TopBar title={t("portfolios.title")} />
      <Editing>
        <div className="stack" style={{ maxWidth: 720 }}>
          <section className="card">
            <div className="card-head">
              <h2>{t("portfolios.yours")}</h2>
            </div>
            <ErrorAlert error={portfolios.error} shown={portfolios.data !== undefined} />
            {portfolios.data?.length === 0 && <p className="muted">{t("portfolios.empty")}</p>}
            <div className="list">
              {portfolios.data?.map((p) => (
                <PortfolioRow key={p.id} portfolio={p} />
              ))}
            </div>
          </section>
          <section className="card">
            <form className="stack" onSubmit={submit}>
              <div className="field">
                <label htmlFor="new-portfolio">{t("portfolios.newName")}</label>
                <input
                  id="new-portfolio"
                  className="input-field"
                  value={name}
                  maxLength={80}
                  placeholder={t("portfolios.namePlaceholder")}
                  onChange={(e) => {
                    setName(e.target.value);
                    create.reset();
                  }}
                  required
                />
              </div>
              <ErrorAlert error={create.error} />
              <div>
                <button type="submit" className="btn btn-primary" disabled={create.isPending}>
                  <Icon name="plus" />
                  {t("portfolios.create")}
                </button>
              </div>
            </form>
          </section>
        </div>
      </Editing>
    </>
  );
}

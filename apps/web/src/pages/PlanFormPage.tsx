import { type CSSProperties, type FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";
import { ApiFailure } from "../api/client.ts";
import { AssetPicker } from "../components/AssetPicker.tsx";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { Editing } from "../components/Editing.tsx";
import { ErrorAlert, useErrorMessage } from "../components/ErrorText.tsx";
import { PlanSum } from "../components/plan/PlanSum.tsx";
import {
  activeClasses,
  canRemoveClass,
  canRemoveSecurity,
  classesSum,
  type Draft,
  type DraftClass,
  type DraftSecurity,
  draftErrors,
  draftFromPlan,
  hasErrors,
  isClassRetired,
  isRetired,
  moveClass,
  moveSecurity,
  newDraft,
  newKey,
  placeServerError,
  removalLists,
  removeClass,
  removeSecurity,
  type ServerFieldError,
  securityFromAsset,
  sharesSum,
  sumsOk,
  takesSomethingOut,
  targetWeights,
  toBody,
} from "../components/plan/planDraft.ts";
import { RemovalSummary } from "../components/plan/RemovalSummary.tsx";
import { type GripHandle, useGripReorder } from "../components/plan/useGripReorder.ts";
import { useGoBack } from "../components/useGoBack.ts";
import { formatPercent, todayRome } from "../format.ts";
import { Icon } from "../icons.tsx";
import { useOffline } from "../offline/connection.ts";
import { type PlanBody, useCreatePlan, usePlan, useUpdatePlan } from "../planMutations.ts";
import { usePortfolios } from "../queries.ts";
import { TopBar } from "../Shell.tsx";
import "../components/plan/plan.css";

type Lists = ReturnType<typeof removalLists>;

/**
 * Plan form (design.md "Plan form"): target, date and optional budget; classes with their weight,
 * reordered by the grip; their securities with share, "In frazioni", "Sposta in…". The sums are
 * checked as the user types and Save waits for them. A save that takes something saved out asks
 * the server first (dry run) and confirms which securities are retired and which removed.
 */
export function PlanFormPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const goBack = useGoBack();
  const offline = useOffline();
  const errorMessage = useErrorMessage();
  const params = useParams();
  const editId = params.planId && /^[1-9]\d*$/.test(params.planId) ? Number(params.planId) : null;
  const newFor = params.id && /^[1-9]\d*$/.test(params.id) ? Number(params.id) : null;
  const planQuery = usePlan(editId);
  const plan = planQuery.data;
  const portfolios = usePortfolios();
  const create = useCreatePlan();
  const update = useUpdatePlan();
  const today = todayRome();

  const [draft, setDraft] = useState<Draft | null>(() =>
    editId === null
      ? newDraft([
          t("planForm.defaultClasses.equity"),
          t("planForm.defaultClasses.commodities"),
          t("planForm.defaultClasses.bonds"),
        ])
      : null,
  );
  const [tried, setTried] = useState(false);
  const [failure, setFailure] = useState<{ error: unknown; at: ServerFieldError | null } | null>(
    null,
  );
  const [confirm, setConfirm] = useState<{ lists: Lists; body: PlanBody } | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [pickError, setPickError] = useState<{ classKey: string; message: string } | null>(null);
  const [announce, setAnnounce] = useState("");

  useEffect(() => {
    if (draft === null && plan) setDraft(draftFromPlan(plan));
  }, [draft, plan]);

  const change = (f: (d: Draft) => Draft) => {
    setDraft((d) => (d ? f(d) : d));
    setFailure(null);
  };
  const setClass = (key: string, patch: Partial<DraftClass>) =>
    change((d) => ({
      ...d,
      classes: d.classes.map((c) => (c.key === key ? { ...c, ...patch } : c)),
    }));
  const setSecurity = (classKey: string, key: string, patch: Partial<DraftSecurity>) =>
    change((d) => ({
      ...d,
      classes: d.classes.map((c) =>
        c.key !== classKey
          ? c
          : {
              ...c,
              securities: c.securities.map((x) => (x.key === key ? { ...x, ...patch } : x)),
            },
      ),
    }));

  const classKeys = draft?.classes.map((c) => c.key) ?? [];
  const grip = useGripReorder(classKeys, (from, to) => {
    const moved = draft?.classes[from];
    change((d) => moveClass(d, from, to));
    if (moved) {
      setAnnounce(
        t("planForm.classMoved", {
          name: moved.name,
          position: to + 1,
          count: classKeys.length,
        }),
      );
    }
  });

  const closed = plan?.state === "closed";
  const missingPortfolio =
    newFor !== null &&
    portfolios.data !== undefined &&
    !portfolios.data.some((p) => p.id === newFor);
  const portfolioName =
    plan?.portfolioName ?? portfolios.data?.find((p) => p.id === newFor)?.name ?? "";
  const originalDate = plan?.targetDate ?? null;
  const errors = draft ? draftErrors(draft, today, originalDate) : null;
  const ready =
    draft !== null && !closed && !missingPortfolio && (editId !== null || newFor !== null);
  const sums = draft ? sumsOk(draft) : false;
  const busy = create.isPending || update.isPending;

  /** Field errors: "required" ones once the user tried to save, wrong values at once. */
  const show = (key: string | null | undefined) =>
    key && (tried || !/Required$|^classEmpty$/.test(key)) ? t(`planForm.errors.${key}`) : null;
  const serverAt = (field: ServerFieldError["field"], classKey?: string, securityKey?: string) => {
    const at = failure?.at;
    if (!at || at.field !== field) return null;
    if (classKey !== undefined && at.classKey !== classKey) return null;
    if (securityKey !== undefined && at.securityKey !== securityKey) return null;
    return errorMessage(failure.error);
  };
  const generalFailure = failure && failure.at?.field == null ? failure.error : null;

  const fail = (error: unknown, d: Draft) => {
    setFailure({
      error,
      at: error instanceof ApiFailure ? placeServerError(d, error.code, error.details) : null,
    });
  };

  const done = (id: number) => {
    if (editId === null) {
      navigate(`/piani/${id}`, { replace: true });
      return;
    }
    // Opened from the plan page's menu: back to it.
    const index = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (index > 0) navigate(-1);
    else navigate(`/piani/${id}`, { replace: true });
  };

  // Back where the form was opened from; opened here directly, to the plan or its portfolio.
  const cancel = () => {
    const index = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (index > 0) navigate(-1);
    else if (editId !== null) navigate(`/piani/${editId}`, { replace: true });
    else if (newFor !== null) navigate(`/portafogli/${newFor}`, { replace: true });
    else goBack();
  };

  const save = async (body: PlanBody, d: Draft) => {
    try {
      if (editId === null) {
        if (newFor === null) return;
        const created = await create.mutateAsync({ portfolioId: newFor, body });
        done(created.id);
      } else {
        await update.mutateAsync({ planId: editId, body });
        setConfirm(null);
        done(editId);
      }
    } catch (e) {
      setConfirm(null);
      fail(e, d);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!draft || !errors || hasErrors(errors) || !sums) return;
    const body = toBody(draft);
    if (editId !== null && plan && takesSomethingOut(plan, draft)) {
      try {
        const dry = await update.mutateAsync({ planId: editId, body, dryRun: true });
        const lists = removalLists(plan, dry);
        if (Object.values(lists).some((l) => l.length > 0)) {
          setConfirm({ lists, body });
          return;
        }
      } catch (err) {
        fail(err, draft);
        return;
      }
    }
    await save(body, draft);
  };

  const pick = (classKey: string, asset: Parameters<typeof securityFromAsset>[0] | null) => {
    if (!asset || !draft) return;
    if (asset.type === "bond") {
      setPickError({ classKey, message: t("errors.plan_bond_not_allowed") });
      return;
    }
    const holder = draft.classes.find((c) => c.securities.some((x) => x.assetId === asset.id));
    if (holder) {
      setPickError({ classKey, message: t("planForm.errors.duplicate", { name: holder.name }) });
      return;
    }
    setPickError(null);
    setAdding(null);
    change((d) => ({
      ...d,
      classes: d.classes.map((c) =>
        c.key === classKey ? { ...c, securities: [...c.securities, securityFromAsset(asset)] } : c,
      ),
    }));
  };

  const title = editId === null ? t("planForm.titleNew") : t("planForm.titleEdit");
  const loadError = editId !== null && planQuery.error;

  return (
    <>
      <TopBar title={title} hideNew />
      <form className="card form plan-form" onSubmit={submit} noValidate>
        {portfolioName && <p className="muted plan-form-portfolio">{portfolioName}</p>}
        {loadError && <ErrorAlert error={planQuery.error} />}
        {missingPortfolio && (
          <div className="alert" role="alert">
            {t("errors.portfolio_not_found")}
          </div>
        )}
        {closed && (
          <div className="alert" role="alert">
            {t("errors.plan_closed")}
          </div>
        )}
        {draft && errors && (
          <Editing disabled={!ready}>
            <h2 className="plan-form-heading">{t("planForm.goal")}</h2>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="plan-target">{t("planForm.target")}</label>
                <div className="input-unit">
                  <input
                    id="plan-target"
                    className="input-field num"
                    inputMode="decimal"
                    value={draft.target}
                    aria-invalid={show(errors.target) ? true : undefined}
                    onChange={(e) => change((d) => ({ ...d, target: e.target.value }))}
                  />
                  <span className="unit">€</span>
                </div>
                <span className="hint">{t("planForm.targetHint")}</span>
                {show(errors.target) && <span className="field-error">{show(errors.target)}</span>}
              </div>
              <div className="field">
                <label htmlFor="plan-date">{t("planForm.targetDate")}</label>
                <input
                  id="plan-date"
                  type="date"
                  className="input-field"
                  value={draft.targetDate}
                  min={originalDate !== null && originalDate < today ? originalDate : today}
                  aria-invalid={
                    show(errors.targetDate) || serverAt("targetDate") ? true : undefined
                  }
                  onChange={(e) => change((d) => ({ ...d, targetDate: e.target.value }))}
                />
                <span className="hint">{t("planForm.targetDateHint")}</span>
                {(show(errors.targetDate) || serverAt("targetDate")) && (
                  <span className="field-error">
                    {show(errors.targetDate) ?? serverAt("targetDate")}
                  </span>
                )}
              </div>
              <div className="field">
                <label htmlFor="plan-budget">{t("planForm.budget")}</label>
                <div className="input-unit">
                  <input
                    id="plan-budget"
                    className="input-field num"
                    inputMode="decimal"
                    value={draft.budget}
                    aria-invalid={show(errors.budget) ? true : undefined}
                    onChange={(e) => change((d) => ({ ...d, budget: e.target.value }))}
                  />
                  <span className="unit">{t("planForm.perMonth")}</span>
                </div>
                <span className="hint">{t("planForm.budgetHint")}</span>
                {show(errors.budget) && <span className="field-error">{show(errors.budget)}</span>}
              </div>
            </div>

            <h2 className="plan-form-heading">{t("planForm.classes")}</h2>
            <p className="hint plan-form-hint">{t("planForm.classesHint")}</p>
            <div
              ref={grip.listRef}
              className={grip.dragging ? "plan-classes reordering" : "plan-classes"}
            >
              {draft.classes.map((c, i) => (
                <ClassCard
                  key={c.key}
                  draft={draft}
                  c={c}
                  handle={grip.handleFor(c.key, i)}
                  style={grip.styleFor(i)}
                  dragging={grip.dragging === c.key}
                  errors={errors.classes.get(c.key)}
                  shareErrors={errors.shares}
                  show={show}
                  serverClass={serverAt("class", c.key)}
                  serverSecurity={(key) => serverAt("security", c.key, key)}
                  adding={adding === c.key}
                  pickError={pickError?.classKey === c.key ? pickError.message : null}
                  onAdd={() => {
                    setPickError(null);
                    setAdding(c.key);
                  }}
                  onCancelAdd={() => {
                    setPickError(null);
                    setAdding(null);
                  }}
                  onPick={(a) => pick(c.key, a)}
                  onName={(name) => setClass(c.key, { name })}
                  onWeight={(weight) => setClass(c.key, { weight })}
                  onRemove={() => change((d) => removeClass(d, c.key))}
                  onShare={(key, share) => setSecurity(c.key, key, { share })}
                  onFractional={(key, fractional) => setSecurity(c.key, key, { fractional })}
                  onMoveTo={(key, to) => change((d) => moveSecurity(d, c.key, key, to))}
                  onRemoveSecurity={(key) => change((d) => removeSecurity(d, c.key, key))}
                />
              ))}
            </div>
            <div className="visually-hidden" aria-live="polite">
              {announce}
            </div>
            <div className="row plan-form-add-class">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() =>
                  change((d) => ({
                    ...d,
                    classes: [
                      ...d.classes,
                      { key: newKey(), id: null, name: "", weight: "", securities: [] },
                    ],
                  }))
                }
              >
                <Icon name="plus" />
                {t("planForm.addClass")}
              </button>
            </div>
            <PlanSum state={classesSum(draft)} label={t("planForm.classesSum")} />
            {serverAt("classes") && <div className="field-error">{serverAt("classes")}</div>}
            {activeClasses(draft).length === 0 && tried && (
              <div className="field-error">{t("planForm.errors.noClass")}</div>
            )}

            <TargetSummary draft={draft} />
          </Editing>
        )}
        {!draft && !loadError && <p className="muted">{t("planForm.loading")}</p>}
        <ErrorAlert error={generalFailure} />
        <div className="form-actions">
          <button type="button" className="btn" onClick={cancel}>
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={offline || !ready || !sums || busy}
            title={
              offline ? t("connection.readOnly") : !sums ? t("planForm.saveWaitsSums") : undefined
            }
          >
            {t("common.save")}
          </button>
        </div>
      </form>
      <ConfirmDialog
        open={confirm !== null}
        title={t("planForm.confirm.title")}
        confirmLabel={t("common.save")}
        busy={update.isPending}
        onCancel={() => setConfirm(null)}
        onConfirm={() => confirm && draft && void save(confirm.body, draft)}
      >
        {confirm && <RemovalSummary {...confirm.lists} />}
      </ConfirmDialog>
    </>
  );
}

function ClassCard(props: {
  draft: Draft;
  c: DraftClass;
  handle: GripHandle;
  style: CSSProperties | undefined;
  dragging: boolean;
  errors: { name: string | null; weight: string | null; empty: string | null } | undefined;
  shareErrors: Map<string, string | null>;
  show: (key: string | null | undefined) => string | null;
  serverClass: string | null;
  serverSecurity: (key: string) => string | null;
  adding: boolean;
  pickError: string | null;
  onAdd: () => void;
  onCancelAdd: () => void;
  onPick: (asset: Parameters<typeof securityFromAsset>[0] | null) => void;
  onName: (name: string) => void;
  onWeight: (weight: string) => void;
  onRemove: () => void;
  onShare: (key: string, share: string) => void;
  onFractional: (key: string, fractional: boolean) => void;
  onMoveTo: (key: string, to: string) => void;
  onRemoveSecurity: (key: string) => void;
}) {
  const { t } = useTranslation();
  const { c, show } = props;
  const retired = isClassRetired(c);
  const label = c.name.trim() || t("planForm.unnamedClass");
  const sum = sharesSum(c);
  const others = props.draft.classes.filter((o) => o.key !== c.key);
  const nameError = show(props.errors?.name);
  const weightError = show(props.errors?.weight);
  const emptyError = show(props.errors?.empty);
  const classes = ["plan-edit-class"];
  if (retired) classes.push("retired");
  if (props.dragging) classes.push("dragging");

  return (
    <section className={classes.join(" ")} style={props.style} aria-label={label}>
      <div className="plan-class-head">
        <button
          type="button"
          className="drag-handle"
          aria-label={t("planForm.moveClass", { name: label })}
          title={t("planForm.moveClass", { name: label })}
          {...props.handle}
        >
          <Icon name="grip" />
        </button>
        <div className="field plan-class-name">
          <label htmlFor={`cn-${c.key}`} className="visually-hidden">
            {t("planForm.className")}
          </label>
          <input
            id={`cn-${c.key}`}
            className="input-field"
            value={c.name}
            maxLength={80}
            placeholder={t("planForm.className")}
            aria-invalid={nameError ? true : undefined}
            onChange={(e) => props.onName(e.target.value)}
          />
        </div>
        <div className="field plan-class-weight">
          <label htmlFor={`cw-${c.key}`} className="visually-hidden">
            {t("planForm.weightOf", { name: label })}
          </label>
          <div className="input-unit">
            <input
              id={`cw-${c.key}`}
              className="input-field num"
              inputMode="decimal"
              value={c.weight}
              placeholder={retired ? "" : t("planForm.weight")}
              aria-invalid={weightError ? true : undefined}
              onChange={(e) => props.onWeight(e.target.value)}
            />
            <span className="unit">%</span>
          </div>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label={t("planForm.removeClass", { name: label })}
          title={
            canRemoveClass(c)
              ? t("planForm.removeClass", { name: label })
              : t("planForm.retiredStays")
          }
          disabled={!canRemoveClass(c)}
          onClick={props.onRemove}
        >
          <Icon name="trash" />
        </button>
      </div>
      {retired && (
        <p className="plan-retired-note">
          <span className="chip">{t("planForm.retired")}</span>
          <span className="hint">{t("planForm.retiredClassHint")}</span>
        </p>
      )}
      {nameError && <span className="field-error">{nameError}</span>}
      {weightError && <span className="field-error">{weightError}</span>}
      {props.serverClass && <span className="field-error">{props.serverClass}</span>}

      <div className="plan-edit-securities">
        {c.securities.map((x) => (
          <SecurityRow
            key={x.key}
            x={x}
            others={others}
            error={show(props.shareErrors.get(x.key)) ?? props.serverSecurity(x.key)}
            onShare={(v) => props.onShare(x.key, v)}
            onFractional={(v) => props.onFractional(x.key, v)}
            onMoveTo={(to) => props.onMoveTo(x.key, to)}
            onRemove={() => props.onRemoveSecurity(x.key)}
          />
        ))}
      </div>
      {emptyError && <span className="field-error">{emptyError}</span>}
      {props.adding ? (
        <div className="plan-add-security">
          <AssetPicker
            id={`pick-${c.key}`}
            value={null}
            excludeTypes={["bond"]}
            onChange={props.onPick}
          />
          {props.pickError && <span className="field-error">{props.pickError}</span>}
          <div>
            <button type="button" className="btn btn-ghost" onClick={props.onCancelAdd}>
              {t("common.cancel")}
            </button>
          </div>
        </div>
      ) : (
        <div>
          <button type="button" className="btn btn-ghost" onClick={props.onAdd}>
            <Icon name="plus" />
            {t("planForm.addSecurity")}
          </button>
        </div>
      )}
      {sum && c.securities.length > 0 && (
        <PlanSum state={sum} label={t("planForm.sharesSum", { name: label })} />
      )}
    </section>
  );
}

function SecurityRow(props: {
  x: DraftSecurity;
  others: readonly DraftClass[];
  error: string | null;
  onShare: (v: string) => void;
  onFractional: (v: boolean) => void;
  onMoveTo: (to: string) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const { x } = props;
  const retired = isRetired(x);
  const removable = canRemoveSecurity(x);
  return (
    <div className={retired ? "plan-edit-security retired" : "plan-edit-security"}>
      <div className="plan-security-name">
        <span className="asset-name">{x.name}</span>
        <span className="faint">
          {[x.ticker, x.isin].filter(Boolean).join(" · ")}
          {x.linked > 0 && ` · ${t("planForm.linked", { count: x.linked })}`}
        </span>
        {retired && (
          <span className="plan-retired-note">
            <span className="chip">{t("planForm.retired")}</span>
            <span className="hint">{t("planForm.retiredHint")}</span>
          </span>
        )}
      </div>
      <div className="plan-security-controls">
        <div className="input-unit plan-share">
          <label htmlFor={`sh-${x.key}`} className="visually-hidden">
            {t("planForm.shareOf", { name: x.name })}
          </label>
          <input
            id={`sh-${x.key}`}
            className="input-field num"
            inputMode="decimal"
            value={x.share}
            placeholder={retired ? "" : t("planForm.share")}
            aria-invalid={props.error ? true : undefined}
            onChange={(e) => props.onShare(e.target.value)}
          />
          <span className="unit">%</span>
        </div>
        <label className="toggle-switch plan-switch">
          <input
            type="checkbox"
            role="switch"
            aria-checked={x.fractional}
            checked={x.fractional}
            onChange={(e) => props.onFractional(e.target.checked)}
          />
          <span>{t("planForm.fractional")}</span>
        </label>
        {props.others.length > 0 && (
          <select
            className="input-field plan-move"
            aria-label={t("planForm.moveTo", { name: x.name })}
            value=""
            onChange={(e) => e.target.value && props.onMoveTo(e.target.value)}
          >
            <option value="">{t("planForm.moveToShort")}</option>
            {props.others.map((o) => (
              <option key={o.key} value={o.key}>
                {o.name.trim() || t("planForm.unnamedClass")}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label={t("planForm.removeSecurity", { name: x.name })}
          title={
            removable ? t("planForm.removeSecurity", { name: x.name }) : t("planForm.retiredStays")
          }
          disabled={!removable}
          onClick={props.onRemove}
        >
          <Icon name="trash" />
        </button>
      </div>
      {props.error && <span className="field-error">{props.error}</span>}
    </div>
  );
}

/** The live summary: each security's target weight (design.md "Plan form"). */
function TargetSummary({ draft }: { draft: Draft }) {
  const { t } = useTranslation();
  const rows = targetWeights(draft);
  if (rows.length === 0) return null;
  return (
    <div className="summary" aria-live="polite">
      <div className="summary-row total">
        <span>{t("planForm.targetWeights")}</span>
      </div>
      {rows.map((r) => (
        <div key={r.key} className="summary-row">
          <span className="plan-summary-name">
            {r.name} <span className="faint">· {r.className}</span>
          </span>
          <span className="num">{formatPercent(r.weight)}</span>
        </div>
      ))}
    </div>
  );
}

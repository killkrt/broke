import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { formatDate } from "../../format.ts";
import { useOffline } from "../../offline/connection.ts";
import { type Plan, useClosePlan, useDeletePlan } from "../../planMutations.ts";
import { ConfirmDialog } from "../ConfirmDialog.tsx";
import { ErrorAlert } from "../ErrorText.tsx";
import "./plan.css";

/**
 * The "⋯" menu after the plan page's title (design.md "Close and delete a plan"): "Modifica",
 * "Chiudi piano", "Elimina piano", each confirmation saying what happens. A closed plan is
 * read-only: it can only be deleted.
 */
export function PlanMenu({ plan }: { plan: Plan }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const offline = useOffline();
  const close = useClosePlan();
  const remove = useDeletePlan();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<"close" | "delete" | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const active = plan.state === "active";

  // Closed by a press outside or by Escape, like any menu.
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const pick = (action: () => void) => {
    setOpen(false);
    action();
  };

  const cancel = () => {
    setConfirming(null);
    close.reset();
    remove.reset();
  };

  return (
    <div className="plan-menu" ref={ref}>
      <button
        type="button"
        className="icon-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("planForm.menu.label")}
        title={t("planForm.menu.label")}
        onClick={() => setOpen(!open)}
      >
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          stroke="none"
          aria-hidden="true"
          width="20"
          height="20"
        >
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {open && (
        <div className="plan-menu-list" role="menu">
          {active && (
            <button
              type="button"
              role="menuitem"
              disabled={offline}
              title={offline ? t("connection.readOnly") : undefined}
              onClick={() => pick(() => navigate(`/piani/${plan.id}/modifica`))}
            >
              {t("planForm.menu.edit")}
            </button>
          )}
          {active && (
            <button
              type="button"
              role="menuitem"
              disabled={offline}
              title={offline ? t("connection.readOnly") : undefined}
              onClick={() => pick(() => setConfirming("close"))}
            >
              {t("planForm.menu.close")}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className="danger"
            disabled={offline}
            title={offline ? t("connection.readOnly") : undefined}
            onClick={() => pick(() => setConfirming("delete"))}
          >
            {t("planForm.menu.delete")}
          </button>
        </div>
      )}
      <ConfirmDialog
        open={confirming === "close"}
        title={t("planForm.closeConfirm.title")}
        confirmLabel={t("planForm.closeConfirm.action")}
        busy={close.isPending}
        onCancel={cancel}
        onConfirm={() => close.mutate(plan.id, { onSuccess: () => setConfirming(null) })}
      >
        {close.error ? (
          <ErrorAlert error={close.error} />
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            {t("planForm.closeConfirm.body", { portfolio: plan.portfolioName })}
          </p>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={confirming === "delete"}
        title={t("planForm.deleteConfirm.title")}
        confirmLabel={t("planForm.deleteConfirm.action")}
        danger
        busy={remove.isPending}
        onCancel={cancel}
        onConfirm={() =>
          remove.mutate(plan.id, {
            onSuccess: () => {
              setConfirming(null);
              navigate(`/portafogli/${plan.portfolioId}`, { replace: true });
            },
          })
        }
      >
        {remove.error ? (
          <ErrorAlert error={remove.error} />
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            {active
              ? t("planForm.deleteConfirm.body")
              : t("planForm.deleteConfirm.bodyClosed", {
                  date: plan.closedOn ? formatDate(plan.closedOn) : "",
                })}
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}

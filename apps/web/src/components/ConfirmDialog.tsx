import { type ReactNode, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useOffline } from "../offline/connection.ts";

/**
 * Modal confirmation of a change. Outside the page, so that a connection lost while it is open
 * disables the action (Editing) but not the way out.
 */
export function ConfirmDialog(props: {
  open: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const offline = useOffline();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) d.showModal();
    if (!props.open && d.open) d.close();
  }, [props.open]);
  return createPortal(
    <dialog ref={ref} className="modal" onCancel={props.onCancel} aria-labelledby="confirm-title">
      <div className="card">
        <h2 id="confirm-title" style={{ margin: 0, fontSize: "var(--fs-heading)" }}>
          {props.title}
        </h2>
        {props.children}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={props.onCancel}>
            {t("common.cancel")}
          </button>
          <button
            type="button"
            className={`btn ${props.danger ? "btn-danger" : "btn-primary"}`}
            disabled={offline || props.busy}
            onClick={props.onConfirm}
          >
            {props.confirmLabel}
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}

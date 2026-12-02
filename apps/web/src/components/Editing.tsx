import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useOffline } from "../offline/connection.ts";

/** Everything that changes data: disabled without a connection; the notice at the top says why. */
export function Editing(props: { disabled?: boolean; children: ReactNode }) {
  const offline = useOffline();
  return (
    <fieldset className="editing" disabled={offline || (props.disabled ?? false)}>
      {props.children}
    </fieldset>
  );
}

/** A link to a page that only changes data. */
export function EditLink(props: { to: string; className: string; children: ReactNode }) {
  const { t } = useTranslation();
  if (useOffline()) {
    return (
      <button type="button" className={props.className} title={t("connection.readOnly")} disabled>
        {props.children}
      </button>
    );
  }
  return (
    <Link to={props.to} className={props.className}>
      {props.children}
    </Link>
  );
}

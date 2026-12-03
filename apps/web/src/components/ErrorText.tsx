import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiFailure } from "../api/client.ts";
import { formatDate, formatEuro, formatQuantity } from "../format.ts";
import { installed } from "../installed.ts";
import { useOffline } from "../offline/connection.ts";

/** Formats the values an error message carries (dates and quantities in Italian). */
function present(details: Record<string, string | number>, fieldName: (field: string) => string) {
  const out: Record<string, string | number> = { ...details };
  if (typeof details.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(details.date)) {
    out.date = formatDate(details.date);
  }
  if (typeof details.held === "string") out.held = formatQuantity(details.held);
  if (typeof details.max === "string") out.max = formatEuro(details.max);
  if (typeof details.seconds === "number") {
    out.minutes = Math.max(1, Math.ceil(details.seconds / 60));
    out.count = out.minutes;
  }
  if (typeof details.field === "string") {
    out.field = fieldName(details.field.split(".")[0] ?? details.field);
  }
  return out;
}

/** Translates an API error code into the user's language; unknown codes get a generic message. */
export function useErrorMessage() {
  const { t, i18n } = useTranslation();
  return (error: unknown): string => {
    if (error instanceof ApiFailure) {
      // Selling something not held at all reads better as its own sentence.
      const code =
        error.code === "negative_quantity" && error.details.held === "0"
          ? "negative_quantity_none"
          : error.code;
      const key = `errors.${code}`;
      const values = present(error.details, (field) =>
        t(`fields.${field}`, { defaultValue: field }),
      );
      if (i18n.exists(key, values)) return t(key, values);
      return t("errors.generic", { status: error.status });
    }
    return t("errors.unexpected");
  };
}

/** Longer than the server is given to answer, and than a refresh takes when it is back. */
const SETTLE = 7_000;

/**
 * `shown`: the last data are on screen. In the installed app the notice at the top tells when the
 * server is not reachable (ConnectionNotice), and since when the data are.
 */
export function ErrorAlert({ error, shown = false }: { error: unknown; shown?: boolean }) {
  const { t } = useTranslation();
  const message = useErrorMessage();
  const offline = useOffline();
  const unanswered = installed && error instanceof ApiFailure && error.status === 0;
  // Until the server has been asked whether it is there (connection.ts).
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (!unanswered || offline) return;
    const timer = setTimeout(() => setLate(true), SETTLE);
    return () => clearTimeout(timer);
  }, [unanswered, offline]);
  if (!error) return null;
  if (unanswered && offline) {
    return shown ? null : <div className="notice">{t("connection.notStored")}</div>;
  }
  if (unanswered && shown && !late) return null;
  return (
    <div className="alert" role="alert">
      {message(error)}
    </div>
  );
}

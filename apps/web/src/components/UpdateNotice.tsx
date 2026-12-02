import { useTranslation } from "react-i18next";
import { applyUpdate, useUpdateReady } from "../worker.ts";

/** A newer version of the installed app is on the device (M6). */
export function UpdateNotice() {
  const { t } = useTranslation();
  if (!useUpdateReady()) return null;
  return (
    <div className="notice notice-bar" role="status">
      <span>{t("app.updateReady")}</span>
      <button type="button" className="link" onClick={applyUpdate}>
        {t("app.update")}
      </button>
    </div>
  );
}

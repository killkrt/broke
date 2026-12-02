import { useQueryClient } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { formatDayTime } from "../format.ts";
import { probe, useOffline } from "../offline/connection.ts";
import { shownAt } from "../offline/keep.ts";

/** Without a connection: what is on screen and from when (concept.md "Offline on iPhone and iPad"). */
export function ConnectionNotice() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const offline = useOffline();
  const [asking, setAsking] = useState(false);
  const at = useSyncExternalStore(
    (changed) => client.getQueryCache().subscribe(changed),
    () => shownAt(client),
  );
  if (!offline) return null;
  return (
    <div className="notice notice-bar" role="status">
      <span>
        {at === null
          ? t("connection.offlineNoData")
          : t("connection.offline", { when: formatDayTime(new Date(at).toISOString()) })}
      </span>
      <button
        type="button"
        className="link"
        disabled={asking}
        onClick={() => {
          setAsking(true);
          void probe().finally(() => setAsking(false));
        }}
      >
        {t("connection.retry")}
      </button>
    </div>
  );
}

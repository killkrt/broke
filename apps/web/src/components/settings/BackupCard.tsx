import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDateTime, formatSize } from "../../format.ts";
import { Icon } from "../../icons.tsx";
import { installed } from "../../installed.ts";
import {
  type Backup,
  backupUrl,
  useBackups,
  useCreateBackup,
  useDeleteBackup,
  useRestoreBackup,
  useSaveBackup,
  useUploadBackup,
} from "../../queries.ts";
import { ConfirmDialog } from "../ConfirmDialog.tsx";
import { ErrorAlert } from "../ErrorText.tsx";

/** Copies of the whole server, for administrators (concept.md "Export and backup"). */
export function BackupCard() {
  const { t } = useTranslation();
  const list = useBackups();
  const create = useCreateBackup();
  const upload = useUploadBackup();
  const remove = useDeleteBackup();
  const restore = useRestoreBackup();
  const save = useSaveBackup();
  const [restoring, setRestoring] = useState<Backup | null>(null);
  const [deleting, setDeleting] = useState<Backup | null>(null);

  if (restore.isSuccess) {
    return (
      <div className="splash overlay" role="status">
        {t("backup.restarting")}
      </div>
    );
  }
  return (
    <section className="card stack" id="backup">
      <div className="card-head" style={{ margin: 0 }}>
        <h2>{t("backup.title")}</h2>
      </div>
      <p className="muted">{t("backup.hint")}</p>
      <div className="row">
        <button
          type="button"
          className="btn"
          disabled={create.isPending}
          onClick={() => create.mutate(undefined)}
        >
          <Icon name="plus" />
          {t("backup.create")}
        </button>
        <label className="btn">
          <Icon name="upload" />
          {upload.isPending ? t("backup.uploading") : t("backup.upload")}
          <input
            type="file"
            accept=".sqlite"
            className="visually-hidden"
            disabled={upload.isPending}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) upload.mutate(file);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {upload.isSuccess && (
        <div className="notice" role="status">
          {t("backup.uploaded")}
        </div>
      )}
      <ErrorAlert error={list.error ?? create.error ?? upload.error ?? save.error} />
      {list.data?.length === 0 && <p className="muted">{t("backup.empty")}</p>}
      <div className="list">
        {list.data?.map((b) => (
          <div className="list-row import-security" key={b.name}>
            <div className="import-security-name">
              <div>{formatDateTime(b.createdAt)}</div>
              <div className="faint">
                {t(`backup.kinds.${b.kind}`)} · {formatSize(b.size)}
              </div>
            </div>
            <div className="row">
              {installed ? (
                <button
                  type="button"
                  className="link"
                  disabled={save.isPending}
                  onClick={() => save.mutate(b.name)}
                >
                  {t("backup.download")}
                </button>
              ) : (
                <a className="link" href={backupUrl(b.name)} download={b.name}>
                  {t("backup.download")}
                </a>
              )}
              <button type="button" className="link" onClick={() => setRestoring(b)}>
                {t("backup.restore")}
              </button>
              <button type="button" className="link" onClick={() => setDeleting(b)}>
                {t("common.delete")}
              </button>
            </div>
          </div>
        ))}
      </div>
      <ConfirmDialog
        open={restoring !== null}
        title={t("backup.restoreTitle", {
          when: restoring ? formatDateTime(restoring.createdAt) : "",
        })}
        confirmLabel={t("backup.restore")}
        danger
        busy={restore.isPending}
        onCancel={() => {
          setRestoring(null);
          restore.reset();
        }}
        onConfirm={() => restoring && restore.mutate(restoring.name)}
      >
        <p className="muted" style={{ margin: 0 }}>
          {t("backup.restoreBody")}
        </p>
        <ErrorAlert error={restore.error} />
      </ConfirmDialog>
      <ConfirmDialog
        open={deleting !== null}
        title={t("backup.deleteTitle", {
          when: deleting ? formatDateTime(deleting.createdAt) : "",
        })}
        confirmLabel={t("common.delete")}
        danger
        busy={remove.isPending}
        onCancel={() => {
          setDeleting(null);
          remove.reset();
        }}
        onConfirm={() =>
          deleting && remove.mutate(deleting.name, { onSuccess: () => setDeleting(null) })
        }
      >
        <p className="muted" style={{ margin: 0 }}>
          {t("movement.deleteBody")}
        </p>
        <ErrorAlert error={remove.error} />
      </ConfirmDialog>
    </section>
  );
}

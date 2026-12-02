// Not part of the app: input for the i18n test's self-check.
declare const t: (key: string) => string;

export function Untranslated() {
  return (
    <div>
      Ciao mondo
      <button type="button" aria-label="Chiudi">
        ×
      </button>
      {t("does.not.exist")}
    </div>
  );
}

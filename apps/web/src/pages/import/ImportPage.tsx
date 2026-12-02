import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Editing } from "../../components/Editing.tsx";
import { ErrorAlert } from "../../components/ErrorText.tsx";
import { Icon } from "../../icons.tsx";
import {
  type ImportAnalysis,
  type ImportMapping,
  type ImportRequest,
  useAnalyzeImport,
  useImportPreview,
  usePortfolios,
} from "../../queries.ts";
import { TopBar } from "../../Shell.tsx";
import { ColumnsStep } from "./ColumnsStep.tsx";
import { decodeFile } from "./decode.ts";
import { isPdf, type NoteError, readNotes } from "./pdf.ts";
import { ReviewStep } from "./ReviewStep.tsx";
import { SecuritiesStep } from "./SecuritiesStep.tsx";

const STEPS = ["file", "columns", "securities", "review"] as const;
type Step = (typeof STEPS)[number];

const MAX_BYTES = 4_000_000;

/** Notes opened together; a year of orders fits. */
const MAX_NOTES = 200;

/** Import from a broker's CSV, or from Directa's notes in PDF, in four steps (concept.md "CSV import"); nothing is saved before the last. */
export function ImportPage() {
  const { t } = useTranslation();
  const portfolios = usePortfolios();
  const [step, setStep] = useState<Step>("file");
  const [file, setFile] = useState<{ id: number; name: string; content: string } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [noteErrors, setNoteErrors] = useState<readonly NoteError[]>([]);
  const [reading, setReading] = useState(false);
  const [analysis, setAnalysis] = useState<ImportAnalysis | null>(null);
  const [portfolio, setPortfolio] = useState<number | null>(null);
  const [broker, setBroker] = useState("");
  const [securities, setSecurities] = useState<NonNullable<ImportRequest["securities"]>>({});
  const [include, setInclude] = useState<string[] | null>(null);
  const [created, setCreated] = useState<number | null>(null);
  const analyze = useAnalyzeImport();

  const portfolioId = portfolio ?? portfolios.data?.[0]?.id ?? null;
  const request: ImportRequest | null =
    file && analysis && portfolioId !== null
      ? {
          content: file.content,
          mapping: analysis.mapping,
          portfolioId,
          broker: broker.trim() || null,
          securities,
          include,
        }
      : null;
  const preview = useImportPreview(
    file?.id ?? 0,
    request ?? ({} as ImportRequest),
    request !== null && (step === "securities" || step === "review") && created === null,
  );

  const open = async (files: readonly File[]) => {
    if (files.length === 0) return;
    setFileError(null);
    setNoteErrors([]);
    if (files.length > MAX_NOTES) {
      setFileError(t("import.tooManyNotes", { count: MAX_NOTES }));
      return;
    }
    if (files.some((f) => f.size > MAX_BYTES)) {
      setFileError(t("import.tooBig"));
      return;
    }
    setReading(true);
    try {
      const read = await Promise.all(
        files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
      );
      const [first] = read;
      const pdfs = read.filter((f) => isPdf(f.bytes));
      if (pdfs.length > 0 && pdfs.length < read.length) {
        setFileError(t("import.mixedFiles"));
      } else if (pdfs.length > 0) {
        const notes = await readNotes(pdfs);
        setNoteErrors(notes.errors);
        if (notes.content !== null) {
          load(t("import.notesRead", { count: notes.count }), notes.content);
        } else restart();
      } else if (read.length > 1) {
        setFileError(t("import.oneCsv"));
      } else if (first) {
        const content = decodeFile(first.bytes);
        if (content === null) setFileError(t("import.unreadable"));
        else load(first.name, content);
      }
    } catch {
      setFileError(t("import.unreadable"));
    } finally {
      setReading(false);
    }
  };

  const load = (name: string, content: string) => {
    setFile({ id: Date.now(), name, content });
    setAnalysis(null);
    setSecurities({});
    setInclude(null);
    analyze.mutate(
      { content, mapping: null },
      {
        onSuccess: (a) => {
          setAnalysis(a);
          setBroker(a.preset?.broker ?? "");
        },
      },
    );
  };

  const remap = (mapping: ImportMapping) => {
    if (!file) return;
    // Shown at once; what it gives arrives with the answer.
    setAnalysis((a) => (a ? { ...a, mapping } : a));
    setInclude(null);
    analyze.mutate({ content: file.content, mapping }, { onSuccess: setAnalysis });
  };

  const restart = () => {
    setStep("file");
    setFile(null);
    setAnalysis(null);
    setSecurities({});
    setInclude(null);
    setCreated(null);
    analyze.reset();
  };

  const ready = request !== null && analysis !== null && analysis.movementCount > 0;
  const enabled = (s: Step) => s === "file" || (analysis !== null && (s === "columns" || ready));

  if (created !== null) {
    return (
      <>
        <TopBar title={t("import.title")} hideNew />
        <section className="card stack import-card">
          <h2 className="card-title">{t("import.doneTitle", { count: created })}</h2>
          <p className="muted">{t("import.doneBody")}</p>
          <div className="row">
            <Link to="/movimenti" className="btn btn-primary">
              {t("import.doneGo")}
            </Link>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setNoteErrors([]);
                restart();
              }}
            >
              {t("import.again")}
            </button>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      <TopBar title={t("import.title")} hideNew />
      <Editing>
        <nav className="steps" aria-label={t("import.stepsLabel")}>
          {STEPS.map((s, i) => (
            <button
              type="button"
              key={s}
              aria-current={s === step ? "step" : undefined}
              disabled={!enabled(s)}
              onClick={() => setStep(s)}
            >
              <span className="num">{i + 1}</span>
              {t(`import.steps.${s}`)}
            </button>
          ))}
        </nav>
        {step === "file" && (
          <section className="card stack import-card">
            <h2 className="card-title">{t("import.fileTitle")}</h2>
            <p className="muted">{t("import.fileHint")}</p>
            <div className="row">
              <label className={`btn${file ? "" : " btn-primary"}`}>
                <Icon name="upload" />
                {file ? t("import.chooseOther") : t("import.choose")}
                <input
                  type="file"
                  accept=".csv,.txt,.tsv,.pdf,text/csv,text/plain,application/pdf"
                  multiple
                  disabled={reading}
                  className="visually-hidden"
                  onChange={(e) => {
                    // Copied: clearing the field empties its list.
                    void open([...(e.target.files ?? [])]);
                    e.target.value = "";
                  }}
                />
              </label>
              {file && <span>{file.name}</span>}
            </div>
            {fileError && (
              <div className="alert" role="alert">
                {fileError}
              </div>
            )}
            {noteErrors.length > 0 && (
              <div className="alert" role="alert">
                <p>{t("import.notesLeftOut", { count: noteErrors.length })}</p>
                <ul>
                  {noteErrors.map((e) => (
                    <li key={e.file}>
                      {e.file}: {t(`import.noteProblems.${e.code}`, { text: e.text })}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <ErrorAlert error={analyze.error} />
            {analysis && (
              <>
                <div className="notice" role="status">
                  {analysis.preset
                    ? t("import.recognised", { name: analysis.preset.name })
                    : t("import.notRecognised")}
                  {" · "}
                  {t("import.rows", { count: analysis.rowCount })}
                  {" · "}
                  {t("import.movementsFound", { count: analysis.movementCount })}
                </div>
                {portfolios.data?.length === 0 ? (
                  <div className="empty">
                    <p>{t("movement.needPortfolio")}</p>
                    <Link to="/portafogli" className="btn btn-primary">
                      {t("portfolios.create")}
                    </Link>
                  </div>
                ) : (
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="import-portfolio">{t("import.portfolio")}</label>
                      <select
                        id="import-portfolio"
                        className="input-field"
                        value={portfolioId ?? ""}
                        onChange={(e) => {
                          setPortfolio(Number(e.target.value));
                          setInclude(null);
                        }}
                      >
                        {portfolios.data?.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <span className="hint">{t("import.portfolioHint")}</span>
                    </div>
                    <div className="field">
                      <label htmlFor="import-broker">{t("import.broker")}</label>
                      <input
                        id="import-broker"
                        className="input-field"
                        value={broker}
                        maxLength={60}
                        onChange={(e) => setBroker(e.target.value)}
                      />
                      <span className="hint">{t("import.brokerHint")}</span>
                    </div>
                  </div>
                )}
                <div className="row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={portfolioId === null}
                    onClick={() =>
                      // A known file with nothing to fix goes straight to its securities.
                      setStep(
                        analysis.preset && analysis.issueCount === 0 && ready
                          ? "securities"
                          : "columns",
                      )
                    }
                  >
                    {t("import.next")}
                  </button>
                  {analysis.preset && analysis.issueCount === 0 && (
                    <button type="button" className="btn" onClick={() => setStep("columns")}>
                      {t("import.reviewColumns")}
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        )}
        {step === "columns" && analysis && (
          <ColumnsStep
            analysis={analysis}
            broker={broker.trim() || null}
            busy={analyze.isPending}
            error={analyze.error}
            onChange={remap}
            onNext={ready ? () => setStep("securities") : null}
          />
        )}
        {step === "securities" && request && (
          <SecuritiesStep
            preview={preview.data ?? null}
            error={preview.error}
            choices={securities}
            onChange={(next) => {
              setSecurities(next);
              setInclude(null);
            }}
            onCreated={() => setInclude(null)}
            onNext={() => setStep("review")}
          />
        )}
        {step === "review" && request && (
          <ReviewStep
            preview={preview.data ?? null}
            stale={preview.isPlaceholderData}
            error={preview.error}
            request={request}
            onInclude={setInclude}
            onDone={setCreated}
            onBack={() => setStep("securities")}
          />
        )}
      </Editing>
    </>
  );
}

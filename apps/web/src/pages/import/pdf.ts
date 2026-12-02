import { type DirectaNote, directaNotesCsv, NoteProblem, readDirectaNote } from "@broke/domain";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

export const isPdf = (bytes: Uint8Array): boolean =>
  new TextDecoder("latin1").decode(bytes.subarray(0, 5)) === "%PDF-";

/** Broker notes have one page; a long document is something else. */
const MAX_PAGES = 5;

/** The text of a PDF, line by line. The library is loaded only when a PDF is opened. */
async function pdfText(bytes: Uint8Array): Promise<string> {
  const { getDocument, GlobalWorkerOptions, VerbosityLevel } = await import(
    "pdfjs-dist/legacy/build/pdf.mjs"
  );
  GlobalWorkerOptions.workerSrc = workerUrl;
  // A copy: the buffer goes to the worker.
  const task = getDocument({ data: bytes.slice(), verbosity: VerbosityLevel.ERRORS });
  try {
    const doc = await task.promise;
    let text = "";
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
      const { items } = await (await doc.getPage(n)).getTextContent();
      for (const i of items) if ("str" in i) text += i.str + (i.hasEOL ? "\n" : "");
      text += "\n";
    }
    return text;
  } finally {
    await task.destroy();
  }
}

export interface NoteError {
  readonly file: string;
  readonly code: string;
  readonly text: string;
}

/** Directa's order notes as one CSV, with the files that could not be read; null when none could. */
export async function readNotes(
  files: readonly { name: string; bytes: Uint8Array }[],
): Promise<{ content: string | null; count: number; errors: NoteError[] }> {
  const notes = new Map<string, DirectaNote>();
  const errors: NoteError[] = [];
  for (const f of files) {
    try {
      const note = readDirectaNote(await pdfText(f.bytes));
      notes.set(note.order, note);
    } catch (error) {
      errors.push(
        error instanceof NoteProblem
          ? { file: f.name, code: error.code, text: error.text }
          : { file: f.name, code: "unreadable", text: "" },
      );
    }
  }
  const list = [...notes.values()];
  return { content: list.length ? directaNotesCsv(list) : null, count: list.length, errors };
}

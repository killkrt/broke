import { describe, expect, it } from "vitest";
import {
  DIRECTA,
  type DirectaNote,
  directaNotesCsv,
  importMovements,
  mappingFits,
  NoteProblem,
  readCsv,
  readDirectaNote,
} from "../src/index.ts";

// Invented data in the layout of a real note.
const NOTE = `Signor
MARIO ROSSI
VIA ROMA 1
Italia
Conto X0000
Nota Informativa per l'ordine 10000000000001
Vi Confermiamo il Vs. ordine sopra riportato del 7.10.2026
per l'acquisto di: 6  XTRACKERS II EUR OVNI RATE SWA ISIN LU0290358497
% white list e assimilati 78,08
Scadenza 00/00/0000
eseguito per: 6
tramite l'intermediario DIRECTA SIM
Tipo di Operazione: Acquisto     Mercato di esecuzione: Borsa - Euronext Milan
Ordine aggregato da Directa Sim
Modalità di liquidazione:  Per consegna e pagamento in contanti
                         Quantita'                 Euro               Prezzo      Valuta
 7.10.2026  10:12:05  Richiesta Immissione                6                      148,2300
 7.10.2026  10:15:42  In negoziazione
 7.10.2026  10:15:42  Eseguito           6          889,29   148,2150  09.10.2026
                      Controvalore:                 889,29   148,2150
                      Commissioni:
                      Ritenuta:
                      Totale a Vs. Debito           889,29
Gli effetti fiscali sono calcolati per data valuta e consultabili nello  Zainetto Fiscale
Torino, 7.10.2026
DIRECTA SIM
`;

const SALE = NOTE.replace("per l'acquisto di: 6 ", "per la vendita di: 6 ")
  .replace("Operazione: Acquisto", "Operazione: Vendita")
  .replace("Commissioni:", "Commissioni:   5,00")
  .replace("Ritenuta:", "Ritenuta:   10,13")
  .replace("Totale a Vs. Debito           889,29", "Totale a Vs. Credito   874,16");

const problem = (text: string) => {
  try {
    readDirectaNote(text);
  } catch (error) {
    if (error instanceof NoteProblem) return error.code;
    throw error;
  }
  return null;
};

const drafts = (...notes: DirectaNote[]) => {
  const table = readCsv(directaNotesCsv(notes));
  if (!table) throw new Error("not a table");
  expect(mappingFits(table, DIRECTA)).toBe(true);
  const result = importMovements(table, DIRECTA);
  expect(result.issues).toEqual([]);
  return result.drafts;
};

describe("Directa order notes", () => {
  it("becomes the movement and the import key of Directa's own CSV", () => {
    const [draft, ...rest] = drafts(readDirectaNote(NOTE));
    expect(rest).toEqual([]);
    const csv = `Data operazione;Data valuta;Tipo operazione;Ticker;Isin;Protocollo;Descrizione;Quantità;Importo euro;Importo Divisa;Divisa;Riferimento ordine
07-10-2026;09-10-2026;Acquisto;XEON;LU0290358497;;XTRACKERS II EUR OVNI RATE SWA;6;-889,29;0;EUR;10000000000001
`;
    const table = readCsv(csv);
    if (!table) throw new Error("not a table");
    const [same] = importMovements(table, DIRECTA).drafts;
    expect({ ...draft, lines: [] }).toEqual({ ...same, lines: [] });
    expect(draft).toMatchObject({
      kind: "buy",
      date: "2026-10-07",
      security: "LU0290358497",
      quantity: "6",
      amount: "889.29",
      fees: "0",
      currency: "EUR",
    });
  });

  it("adds the fees of a purchase", () => {
    const note = NOTE.replace("Commissioni:", "Commissioni:  5,00").replace(
      "Debito           889,29",
      "Debito  894,29",
    );
    expect(drafts(readDirectaNote(note))).toMatchObject([{ amount: "889.29", fees: "5" }]);
  });

  it("reads a sale with its fees and the tax on the gain", () => {
    expect(drafts(readDirectaNote(SALE))).toMatchObject([
      { kind: "sell", quantity: "6", amount: "889.29", fees: "5" },
      { kind: "tax", taxKind: "capital_gain", taxAmount: "10.13" },
    ]);
  });

  it("counts a note given twice once, and adds up partial fills", () => {
    const fills = NOTE.replace(
      / 7\.10\.2026 {2}10:15:42 {2}Eseguito.*\n/,
      ` 7.10.2026  10:15:42  Eseguito   2   296,43   148,2150  09.10.2026
 7.10.2026  10:15:43  Eseguito   4   592,86   148,2150  09.10.2026
`,
    );
    const note = readDirectaNote(fills);
    expect(drafts(note, readDirectaNote(NOTE))).toMatchObject([{ quantity: "6" }]);
  });

  it("reads thousands and names with quotes and separators", () => {
    const note = NOTE.replace("acquisto di: 6  XTRACKERS II", 'acquisto di: 1.200  A;B "C"')
      .replace("eseguito per: 6", "eseguito per: 1.200")
      .replace("Eseguito           6          889,29", "Eseguito  1.200  177.858,00")
      .replace("Controvalore:                 889,29", "Controvalore:  177.858,00")
      .replace("Debito           889,29", "Debito  177.858,00");
    const table = readCsv(directaNotesCsv([readDirectaNote(note)]));
    expect(table?.rows[0]?.cells[6]).toBe('A;B "C" EUR OVNI RATE SWA');
    expect(drafts(readDirectaNote(note))).toMatchObject([{ quantity: "1200", amount: "177858" }]);
  });

  it("refuses what it does not know rather than guessing", () => {
    expect(problem("Una lettera qualunque")).toBe("not_a_note");
    expect(problem(`${NOTE}\n${NOTE}`)).toBe("unsupported");
    expect(problem(NOTE.replace("eseguito per: 6", "eseguito per: 0"))).toBe("not_executed");
    expect(problem(NOTE.replace("eseguito per: 6", "eseguito per: 5"))).toBe("does_not_add_up");
    expect(problem(NOTE.replace("Debito           889,29", "Debito  890,29"))).toBe(
      "does_not_add_up",
    );
    expect(problem(NOTE.replace("Ritenuta:", "Rateo:  12,00\nRitenuta:"))).toBe("unknown_line");
    expect(problem(NOTE.replace("  Euro  ", "  Usd  "))).toBe("unsupported");
    expect(problem(NOTE.replace("Vs. Debito", "Vs. Credito"))).toBe("unsupported");
    // A bond: price per 100.
    expect(
      problem(
        NOTE.replaceAll(/889,29/g, "5.000,00")
          .replaceAll(/148,215\d/g, "100,0000")
          .replace("di: 6 ", "di: 5.000 ")
          .replace("per: 6", "per: 5.000")
          .replace("Eseguito           6 ", "Eseguito  5.000 "),
      ),
    ).toBe("unsupported");
  });
});

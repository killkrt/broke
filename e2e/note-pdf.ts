// A PDF laid out like Directa's order notes, with invented data: one page, Courier, one string per line.

export interface Note {
  order: string;
  isin: string;
  name: string;
  quantity: number;
  amount: string;
  price: string;
}

export function notePdf(n: Note): Buffer {
  const lines = [
    "Signor",
    "MARIO ROSSI",
    "Conto X0000",
    `Nota Informativa per l'ordine ${n.order}`,
    "Vi Confermiamo il Vs. ordine sopra riportato del 7.10.2026",
    `per l'acquisto di: ${n.quantity}  ${n.name} ISIN ${n.isin}`,
    "Scadenza 00/00/0000",
    `eseguito per: ${n.quantity}`,
    "Tipo di Operazione: Acquisto     Mercato di esecuzione: Borsa - Euronext Milan",
    "Modalità di liquidazione:  Per consegna e pagamento in contanti",
    "                                 Quantita'                 Euro               Prezzo      Valuta",
    `07.10.2026  10:12:05  Richiesta Immissione                ${n.quantity}                  ${n.price}`,
    "07.10.2026  10:15:42  In negoziazione",
    `07.10.2026  10:15:42  Eseguito        ${n.quantity}         ${n.amount}       ${n.price}  09.10.2026`,
    `                      Controvalore:                 ${n.amount}       ${n.price}`,
    "                      Commissioni:",
    "                      Ritenuta:",
    `                      Totale a Vs. Debito           ${n.amount}`,
    "Torino, 7.10.2026",
  ];
  const text = lines
    .map((l, i) => {
      const escaped = l.replace(/[\\()]/g, "\\$&");
      return `BT /F0 8 Tf 1 0 0 1 19.2 ${750 - i * 12} Tm (${escaped}) Tj ET`;
    })
    .join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 634 792] /Contents 4 0 R /Resources << /Font << /F0 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>",
  ];
  let out = "%PDF-1.3\n";
  const offsets = objects.map((o, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

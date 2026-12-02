import { round } from "@broke/domain";
import type { TFunction } from "i18next";
import { todayRome } from "./format.ts";
import { installed } from "./installed.ts";
import type { Asset, Movement } from "./queries.ts";

/** An amount as Italian spreadsheets read it: decimal comma, every digit, no grouping. */
const number = (v: string | null) => (v === null ? "" : v.replace(".", ","));

/** Quoted when needed; text a spreadsheet would run as a formula is made plain. */
function cell(value: string, text: boolean): string {
  const safe = text && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[;"\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** The movements as a CSV file for an Italian spreadsheet, oldest first. */
export function movementsCsv(
  movements: readonly Movement[],
  assets: readonly Asset[],
  t: TFunction,
): string {
  const byId = new Map(assets.map((a) => [a.id, a]));
  const columns: [header: string, text: boolean, value: (m: Movement) => string][] = [
    ["date", false, (m) => m.date.split("-").reverse().join("/")],
    ["type", true, (m) => t(`movement.types.${m.type}`)],
    ["portfolio", true, (m) => m.portfolioName],
    ["asset", true, (m) => m.assetName ?? ""],
    ["isin", true, (m) => byId.get(m.assetId ?? 0)?.isins[0] ?? ""],
    ["ticker", true, (m) => byId.get(m.assetId ?? 0)?.ticker ?? ""],
    ["quantity", false, (m) => number(m.quantity)],
    ["price", false, (m) => number(m.price)],
    ["currency", true, (m) => m.currency],
    ["fxRate", false, (m) => number(m.fxRate)],
    ["fees", false, (m) => number(m.fees)],
    ["accrued", false, (m) => number(m.accruedInterest)],
    ["gross", false, (m) => number(m.grossAmount)],
    ["withheld", false, (m) => number(m.taxWithheld)],
    ["splitNew", false, (m) => number(m.splitNew)],
    ["splitOld", false, (m) => number(m.splitOld)],
    ["taxKind", true, (m) => (m.taxKind ? t(`movement.taxKinds.${m.taxKind}`) : "")],
    ["tax", false, (m) => number(m.amount)],
    ["total", false, (m) => number(m.cashEur === null ? null : round(m.cashEur, 2))],
    ["broker", true, (m) => m.broker ?? ""],
    ["note", true, (m) => m.note ?? ""],
  ];
  const lines = [
    columns.map(([header]) => cell(t(`export.columns.${header}`), false)),
    ...[...movements]
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id))
      .map((m) => columns.map(([, text, value]) => cell(value(m), text))),
  ];
  // The mark tells Excel the text is UTF-8.
  return `﻿${lines.map((l) => l.join(";")).join("\r\n")}\r\n`;
}

/**
 * Hands a file to the user. The installed app on iOS opens a download as a page of its own, over
 * the app: there the file goes through the share sheet ("Save to Files" included).
 */
export async function saveFile(name: string, blob: Blob): Promise<void> {
  const file = new File([blob], name, { type: blob.type });
  if (installed && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      // The sheet closed without choosing. Anything else is refused sharing: download.
      if (e instanceof DOMException && e.name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function saveMovements(
  movements: readonly Movement[],
  assets: readonly Asset[],
  t: TFunction,
): void {
  const csv = new Blob([movementsCsv(movements, assets, t)], { type: "text/csv;charset=utf-8" });
  void saveFile(`${t("export.fileName")}-${todayRome()}.csv`, csv);
}

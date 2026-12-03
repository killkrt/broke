import { round } from "@broke/domain";
import type { TFunction } from "i18next";
import { formatLanguage, todayRome } from "./format.ts";
import { installed } from "./installed.ts";
import type { Asset, Movement } from "./queries.ts";

/**
 * How a spreadsheet in the interface's language reads a CSV (D34). Italian: ";" between cells,
 * decimal comma, day first. English: "," between cells, decimal point, ISO dates (no day/month
 * order to guess). Every digit, no grouping.
 */
const STYLES = {
  it: {
    separator: ";",
    number: (v: string) => v.replace(".", ","),
    date: (d: string) => d.split("-").reverse().join("/"),
  },
  en: { separator: ",", number: (v: string) => v, date: (d: string) => d },
};

/** Quoted when needed; text a spreadsheet would run as a formula is made plain. */
function cell(value: string, text: boolean, separator: string): string {
  const safe = text && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return safe.includes(separator) || /["\r\n]/.test(safe)
    ? `"${safe.replaceAll('"', '""')}"`
    : safe;
}

/** Creation date of each savings plan, by id: the export names a plan by it ("PAC dal 05/10/2026"). */
export type PlanDates = ReadonlyMap<number, string>;

/**
 * The movements as a CSV file for a spreadsheet in the interface's language, oldest first. The last
 * column names the plans a movement is linked to (empty when none); the import ignores it.
 */
export function movementsCsv(
  movements: readonly Movement[],
  assets: readonly Asset[],
  t: TFunction,
  plans: PlanDates = new Map(),
): string {
  const style = STYLES[formatLanguage()];
  const plan = (id: number) => {
    const created = plans.get(id);
    return created ? t("export.planLabel", { date: style.date(created) }) : t("planLink.chip");
  };
  const number = (v: string | null) => (v === null ? "" : style.number(v));
  const byId = new Map(assets.map((a) => [a.id, a]));
  const columns: [header: string, text: boolean, value: (m: Movement) => string][] = [
    ["date", false, (m) => style.date(m.date)],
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
    ["plan", true, (m) => m.planIds.map(plan).join(", ")],
  ];
  const lines = [
    columns.map(([header]) => cell(t(`export.columns.${header}`), false, style.separator)),
    ...[...movements]
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id))
      .map((m) => columns.map(([, text, value]) => cell(value(m), text, style.separator))),
  ];
  // The mark tells Excel the text is UTF-8.
  return `﻿${lines.map((l) => l.join(style.separator)).join("\r\n")}\r\n`;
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
  plans?: PlanDates,
): void {
  const csv = new Blob([movementsCsv(movements, assets, t, plans)], {
    type: "text/csv;charset=utf-8",
  });
  void saveFile(`${t("export.fileName")}-${todayRome()}.csv`, csv);
}

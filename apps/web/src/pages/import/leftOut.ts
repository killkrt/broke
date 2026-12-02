import type { ImportPreview } from "../../queries.ts";

export interface LeftOut {
  readonly securities: readonly {
    key: string;
    name: string;
    count: number;
    /** The user left it out; otherwise nobody chose which security it is. */
    byChoice: boolean;
  }[];
  /** Movements whose figures are not valid. */
  readonly invalid: number;
  /** Rows of the file that cannot be read. */
  readonly unreadable: number;
  /** Something stays out that the user did not decide to leave out. */
  readonly unintended: boolean;
}

/** What of the file will not be imported, repeated movements and unticked ones aside. */
export function leftOut(
  preview: Pick<ImportPreview, "movements" | "securities" | "issueCount">,
): LeftOut {
  const counts = new Map<string, number>();
  let invalid = 0;
  for (const m of preview.movements) {
    if (m.state === "invalid") invalid++;
    if (m.state === "unresolved" && m.securityKey !== null) {
      counts.set(m.securityKey, (counts.get(m.securityKey) ?? 0) + 1);
    }
  }
  const securities = preview.securities
    .filter((s) => counts.has(s.key))
    .map((s) => ({
      key: s.key,
      name: s.assetName ?? s.name ?? s.ticker ?? s.key,
      count: counts.get(s.key) ?? 0,
      byChoice: s.skipped,
    }))
    // Those nobody decided about come first.
    .sort((a, b) => Number(a.byChoice) - Number(b.byChoice));
  return {
    securities,
    invalid,
    unreadable: preview.issueCount,
    unintended: invalid > 0 || preview.issueCount > 0 || securities.some((s) => !s.byChoice),
  };
}

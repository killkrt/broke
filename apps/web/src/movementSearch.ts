import type { Asset, Movement } from "./queries.ts";

/** Lower case without accents, so "Società" is found by "societa". */
export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/**
 * Movements whose text contains every word of `query`: the security's name, ticker and ISINs,
 * the note and the tax kind (`taxLabel`, translated). An empty query keeps every movement.
 */
export function searchMovements<M extends Movement>(
  list: readonly M[],
  query: string,
  assets: readonly Asset[],
  taxLabel: (kind: NonNullable<Movement["taxKind"]>) => string,
): M[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...list];
  const byId = new Map(assets.map((a) => [a.id, a]));
  return list.filter((m) => {
    const a = m.assetId === null ? undefined : byId.get(m.assetId);
    const text = fold(
      [
        m.assetName,
        a?.ticker,
        ...(a?.isins ?? []),
        m.note,
        m.type === "tax" ? taxLabel(m.taxKind ?? "other") : null,
      ]
        .filter(Boolean)
        .join("\n"),
    );
    return words.every((w) => text.includes(w));
  });
}

/** How many words two security names share from the start. */
function commonWords(a: string, b: string): number {
  const words = (s: string) => s.toUpperCase().match(/[A-Z0-9]+/g) ?? [];
  const [x, y] = [words(a), words(b)];
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n++;
  return n;
}

/**
 * The security a name most likely is another listing of: a BTP Valore is subscribed under a
 * provisional ISIN with almost the same name ("BTP VALORE SC MG30 CUM" / "… EUR").
 */
export function sameByName<T extends { name: string | null }>(
  name: string | null,
  list: readonly T[],
): T | null {
  let best: T | null = null;
  let most = 2;
  for (const s of list) {
    const n = commonWords(name ?? "", s.name ?? "");
    if (n > most) {
      most = n;
      best = s;
    }
  }
  return best;
}

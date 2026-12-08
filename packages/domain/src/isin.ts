/** An ISIN: country code, nine-character national number, check digit (ISO 6166). */
export const ISIN_PATTERN = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;

/**
 * Check digit of the first eleven characters of an ISIN: letters become two digits (A = 10 …
 * Z = 35), then the Luhn algorithm runs on the digits, doubling from the rightmost one.
 */
export function isinCheckDigit(body: string): number {
  if (!/^[A-Z]{2}[A-Z0-9]{9}$/.test(body)) throw new Error(`Not the body of an ISIN: ${body}`);
  const digits = [...body].map((ch) => Number.parseInt(ch, 36).toString()).join("");
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return (10 - (sum % 10)) % 10;
}

/** Whether the text is an ISIN with the right check digit. */
export function isValidIsin(isin: string): boolean {
  return ISIN_PATTERN.test(isin) && isinCheckDigit(isin.slice(0, 11)) === Number(isin[11]);
}

/**
 * The ISINs whose national number is one less and one more, with their check digits: where the
 * trading ISIN of an Italian government bond bought at issue lies (docs/decisions.md D39). Empty
 * when the national number has letters or the ISIN is not valid.
 */
export function isinNeighbours(isin: string): string[] {
  if (!isValidIsin(isin)) return [];
  const nsin = isin.slice(2, 11);
  if (!/^[0-9]{9}$/.test(nsin)) return [];
  const n = Number(nsin);
  return [n - 1, n + 1]
    .filter((m) => m >= 0 && m <= 999_999_999)
    .map((m) => {
      const body = `${isin.slice(0, 2)}${m.toString().padStart(9, "0")}`;
      return `${body}${isinCheckDigit(body)}`;
    });
}

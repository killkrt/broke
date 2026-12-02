/** Areas of the world for the allocation (docs/domain.md, "Area"). ISO 3166-1 alpha-2 codes. */

export type Area =
  | "north_america"
  | "latin_america"
  | "europe"
  | "asia_pacific"
  | "middle_east_africa"
  | "other"
  | "unassigned";

const COUNTRIES: Readonly<Record<Exclude<Area, "other" | "unassigned">, string>> = {
  north_america: "US CA BM GL PM",
  latin_america:
    "AG AI AR AW BB BL BO BQ BR BS BZ CL CO CR CU CW DM DO EC FK GD GF GP GT GY HN HT JM KN KY LC MF MQ MS MX NI PA PE PR PY SR SV SX TC TT UY VC VE VG VI",
  europe:
    "AD AL AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM TR UA VA XK",
  asia_pacific:
    "AF AM AS AU AZ BD BN BT CC CK CN CX FJ FM GE GU HK ID IN JP KG KH KI KP KR KZ LA LK MH MM MN MO MP MV MY NC NF NP NR NU NZ PF PG PH PK PN PW SB SG TH TJ TK TL TM TO TV TW UZ VN VU WF WS",
  middle_east_africa:
    "AE AO BF BH BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW IL IQ IR JO KE KM KW LB LR LS LY MA MG ML MR MU MW MZ NA NE NG OM PS QA RE RW SA SC SD SH SL SN SO SS ST SY SZ TD TG TN TZ UG YE YT ZA ZM ZW",
};

const AREA_OF = new Map<string, Area>(
  Object.entries(COUNTRIES).flatMap(([area, codes]) =>
    codes.split(" ").map((c): [string, Area] => [c, area as Area]),
  ),
);

export function areaOf(country: string): Area {
  return AREA_OF.get(country) ?? "other";
}

export function isCountry(code: string): boolean {
  return AREA_OF.has(code);
}

/** Every country code the areas know. */
export const COUNTRY_CODES: readonly string[] = [...AREA_OF.keys()];

/** The country an ISIN says by itself; null for international ones (`XS`, `EU`). */
export function countryOfIsin(isin: string): string | null {
  const code = isin.slice(0, 2);
  return isCountry(code) ? code : null;
}

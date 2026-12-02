// Prints the user's data as the API returns it (portfolios, movements, headline numbers), to compare
// a database before and after an upgrade. Fields every version has; newer fields are ignored.
//   BASE_URL=http://localhost:18080 node e2e/snapshot.ts
const BASE = process.env.BASE_URL ?? "http://localhost:18080";
const login = await fetch(`${BASE}/api/auth/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    username: process.env.USERNAME_E2E ?? "anna",
    password: process.env.PASSWORD_E2E ?? "password-di-prova",
    client: "ios",
  }),
});
const { token } = (await login.json()) as { token: string };
const get = async (path: string) =>
  (await fetch(`${BASE}/api${path}`, { headers: { authorization: `Bearer ${token}` } })).json();
const pick = <T extends object>(o: T, keys: string[]) =>
  Object.fromEntries(keys.map((k) => [k, (o as Record<string, unknown>)[k]]));
const portfolios = (await get("/portfolios")) as object[];
const movements = (await get("/movements")) as object[];
const overview = (await get("/overview")) as object;
console.log(
  JSON.stringify({
    portfolios: portfolios.map((p) => pick(p, ["id", "name"])),
    movements: movements.map((m) =>
      pick(m, [
        "id",
        "portfolioId",
        "assetId",
        "type",
        "date",
        "quantity",
        "price",
        "fees",
        "fxRate",
        "accruedInterest",
        "broker",
      ]),
    ),
    overview: pick(overview, ["investedCapital", "netDeposits", "realisedGain"]),
  }),
);

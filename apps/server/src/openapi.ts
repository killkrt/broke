import { buildApp } from "./app.ts";
import { openDatabase } from "./db/database.ts";
import { offlineHttp } from "./prices/http.ts";
import { createPrices } from "./prices/index.ts";

/** The OpenAPI document as the server describes itself; independent of any real data. */
export async function openApiDocument(): Promise<unknown> {
  const db = openDatabase(":memory:");
  const app = await buildApp({ db, version: "contract", prices: createPrices(db, offlineHttp) });
  await app.ready();
  const doc = app.swagger();
  await app.close();
  await db.destroy();
  return doc;
}

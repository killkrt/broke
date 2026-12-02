// Writes the API contract to api/openapi.json. Run by `npm run contract`.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { openApiDocument } from "../src/openapi.ts";

const target = path.resolve(import.meta.dirname, "..", "..", "..", "api", "openapi.json");
writeFileSync(target, `${JSON.stringify(await openApiDocument(), null, 2)}\n`);
console.log(`Wrote ${target}`);

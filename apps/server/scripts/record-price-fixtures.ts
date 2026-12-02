// Records real provider answers as test fixtures (guardrail 3: tests never hit the network).
// Run by hand when a provider changes: node scripts/record-price-fixtures.ts
// With scenario names as arguments, records only those and keeps the other fixtures.
// Note: tests freeze the clock at RECORDED_AT; update it to the recording time if requests depend on it.
import { rmSync } from "node:fs";
import path from "node:path";
import { realHttp, recordingHttp } from "../src/prices/http.ts";
import { clients, scenarios } from "../test/price-scenarios.ts";

const dir = path.resolve(import.meta.dirname, "..", "test", "fixtures", "prices");
const only = process.argv.slice(2);
if (only.length === 0) rmSync(dir, { recursive: true, force: true });
const c = clients(recordingHttp(realHttp(), dir));
for (const [name, run] of Object.entries(scenarios)) {
  if (only.length > 0 && !only.includes(name)) continue;
  try {
    const result = await run(c);
    console.log(name, JSON.stringify(result).slice(0, 160));
  } catch (error) {
    console.log(name, "FAILED", error);
  }
}

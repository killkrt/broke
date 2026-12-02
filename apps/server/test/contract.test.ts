import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openApiDocument } from "../src/openapi.ts";

describe("API contract", () => {
  it("api/openapi.json matches the server (run `npm run contract` if this fails)", async () => {
    const committed = JSON.parse(
      readFileSync(
        path.resolve(import.meta.dirname, "..", "..", "..", "api", "openapi.json"),
        "utf8",
      ),
    );
    expect(await openApiDocument()).toEqual(committed);
  });
});

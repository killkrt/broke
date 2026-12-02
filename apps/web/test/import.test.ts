import { describe, expect, it } from "vitest";
import { decodeFile } from "../src/pages/import/decode.ts";
import { leftOut } from "../src/pages/import/leftOut.ts";
import { sameByName } from "../src/pages/import/names.ts";

describe("import helpers", () => {
  it("decodes UTF-8, Windows-1252 and UTF-16, and refuses binary files", () => {
    const utf8 = new TextEncoder().encode("Quantità");
    expect(decodeFile(utf8)).toBe("Quantità");
    expect(decodeFile(new Uint8Array([0x51, 0xe0]))).toBe("Qà");
    expect(decodeFile(new Uint8Array([0xff, 0xfe, 0x51, 0]))).toBe("Q");
    expect(decodeFile(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]))).toBeNull();
  });

  it("finds the other listing of a BTP Valore by its name", () => {
    const list = [{ name: "BTP VALORE GN27 EUR" }, { name: "BTP VALORE SC MG30 EUR" }];
    expect(sameByName("BTP VALORE SC MG30 CUM", list)).toBe(list[1]);
    expect(sameByName("BTP 01,07.24 1,75pc", list)).toBeNull();
    expect(sameByName(null, list)).toBeNull();
  });

  it("says what stays out, and what of it nobody decided", () => {
    type Args = Parameters<typeof leftOut>[0];
    const make = (skipped: boolean, states: string[], issueCount = 0) =>
      leftOut({
        securities: [
          { key: "A", name: "Titolo A", assetName: null, ticker: null, skipped: true },
          { key: "B", name: "BTP", assetName: null, ticker: null, skipped },
        ],
        movements: [
          { state: "unresolved", securityKey: "A" },
          ...states.map((state) => ({ state, securityKey: "B" })),
        ],
        issueCount,
      } as unknown as Args);
    expect(make(false, ["unresolved", "unresolved", "new"])).toMatchObject({
      securities: [
        { key: "B", count: 2, byChoice: false },
        { key: "A", count: 1, byChoice: true },
      ],
      unintended: true,
    });
    expect(make(true, ["unresolved"]).unintended).toBe(false);
    expect(make(true, ["invalid"])).toMatchObject({ invalid: 1, unintended: true });
    expect(make(true, ["new"], 2)).toMatchObject({ unreadable: 2, unintended: true });
    expect(make(true, ["imported", "likely"]).unintended).toBe(false);
  });
});
